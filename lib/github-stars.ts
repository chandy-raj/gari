// SPDX-License-Identifier: AGPL-3.0-or-later
import { db, getSetting, setSetting, deleteSetting } from './db';
import type { Annotation } from './model';

const key = 'sources:github';
const day = 86400000;
type ReleaseChange = { id: string; name: string; previous: string; current: string };
type ReleaseState = {
  checked: number;
  versions: Record<string, string>;
  changes: ReleaseChange[];
  remaining: string[];
};
type Repository = { id: string; name: string; description: string; tags: string[]; created: string };
type State = {
  releases?: ReleaseState;
  token: string;
  nextPage: number;
  queue: Repository[];
  last: number;
  added: number;
  retryAt: number;
  error: string;
};
export type Source = {
  name: string;
  connect: (token: string) => Promise<void>;
  sync: (force?: boolean) => Promise<void>;
  remove: (deleteImported: boolean) => Promise<void>;
  status: () => Promise<{ enabled: boolean; last: number; pending: number; added: number; error: string }>;
};
const load = () => getSetting<State>(key);
const save = (value: State) => setSetting(key, value);
const starId = /^github-star-\d+$/;
const namePattern = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100}$/i;
function validName(name: string) {
  return namePattern.test(name) && !['.', '..'].includes(name.split('/')[1] ?? '');
}
function imported(row: Annotation) {
  return row.source === 'GitHub' && starId.test(row.id);
}
let previous: Promise<unknown> = Promise.resolve();
async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return await navigator.locks.request('gari:github-stars', fn);
  const task = previous.then(fn, fn);
  previous = task.catch(() => {});
  return task;
}
class SourceError extends Error {
  constructor(
    message: string,
    readonly retryAt = Date.now() + 15 * 60000,
  ) {
    super(message);
  }
}
async function github(token: string, path: string, accept = 'application/vnd.github+json') {
  let response;
  try {
    response = await fetch('https://api.github.com' + path, {
      headers: { Accept: accept, Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2026-03-10' },
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new SourceError('GitHub is unavailable. Check the connection and retry.');
  }
  if (response.status === 401)
    throw new SourceError('GitHub rejected this token. Check its permissions.', Date.now() + day);
  if (response.status === 429 || response.status === 403) {
    const retry = Number(response.headers.get('Retry-After')) * 1000;
    const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000;
    throw new SourceError(
      'GitHub limited access. Wait before retrying.',
      Math.max(Date.now() + (retry || 60000), reset || 0),
    );
  }
  if (response.status === 404) return undefined;
  if (!response.ok) throw new SourceError('GitHub could not process the request. Try again later.');
  return response;
}
type ObjectValue = Record<string, unknown>;
function record(value: unknown): ObjectValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as ObjectValue) : {};
}
function repository(value: unknown): Repository | undefined {
  const star = record(value);
  const repo = record(star.repo);
  const name = repo.full_name;
  if (
    typeof name !== 'string' ||
    !validName(name) ||
    !Number.isSafeInteger(repo.id) ||
    repo.private !== false
  )
    return;
  const topics = Array.isArray(repo.topics) ? repo.topics : [];
  const tags = [
    ...new Set(
      ['github', repo.language, ...topics].filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      ),
    ),
  ];
  return {
    id: 'github-star-' + repo.id,
    name,
    tags,
    description: typeof repo.description === 'string' ? repo.description : '',
    created:
      typeof star.starred_at === 'string' && Number.isFinite(Date.parse(star.starred_at))
        ? new Date(star.starred_at).toISOString()
        : new Date().toISOString(),
  };
}
async function readme(state: State, name: string) {
  const response = await github(
    state.token,
    '/repos/' + name + '/readme',
    'application/vnd.github.raw+json',
  );
  if (!response?.body) return '';
  const stream = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  try {
    while (text.length < 32768) {
      const chunk = await stream.read();
      if (chunk.done) break;
      text += decoder.decode(chunk.value.subarray(0, 32768), { stream: true });
    }
  } finally {
    await stream.cancel();
  }
  // Extract plain text locally. Never render README HTML or request linked assets.
  const paragraphs = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]\n]*\]\([^\n)]*\)/g, '')
    .replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, '$1')
    .replace(/<[^>\n]+>/g, '')
    .replace(/^[ \t]*#{1,6} .+$/gm, '')
    .replace(/[*_`]/g, '')
    .split(/\n\s*\n/);
  return (
    paragraphs
      .map((p) => p.trim().replace(/\s+/g, ' '))
      .find((p) => p.length > 12 && !p.startsWith('http'))
      ?.slice(0, 420) ?? ''
  );
}
async function page(state: State) {
  const path = '/user/starred?per_page=100&page=' + state.nextPage + '&sort=created&direction=desc';
  const response = await github(state.token, path, 'application/vnd.github.star+json');
  if (!response) throw new SourceError('GitHub stars are unavailable. Check the token.');
  const items: unknown = await response.json();
  if (!Array.isArray(items)) throw new SourceError('GitHub returned an unexpected response.');
  // Never follow a Link URL with credentials. Rebuild the next page on the fixed API origin.
  state.nextPage = /rel="next"/.test(response.headers.get('Link') ?? '') ? state.nextPage + 1 : 0;
  const values = items.map(repository).filter((repo): repo is Repository => !!repo);
  const known = await db.annotations.bulkGet(values.map((repo) => repo.id));
  state.queue.push(...values.filter((_, index) => !known[index]));
}
async function batch(state: State) {
  const started = Date.now();
  try {
    for (let i = 0; i < 12 && Date.now() - started < 12000; i++) {
      if (state.queue.length) {
        const repo = state.queue[0]!;
        const url = 'https://github.com/' + repo.name;
        if (
          !(await db.annotations.get(repo.id)) &&
          !(await db.annotations.where('url').equals(url).toArray()).some((row) => !row.anchor)
        ) {
          const summary = await readme(state, repo.name);
          await db.annotations.add({
            id: repo.id,
            title: repo.name,
            url,
            note: [repo.description, summary].filter(Boolean).join('\n\n'),
            source: 'GitHub',
            color: 'ochre',
            tags: repo.tags,
            created: repo.created,
          });
          state.added++;
        }
        state.queue.shift();
      } else if (state.nextPage) await page(state);
      if (!state.nextPage && !state.queue.length) state.last = Date.now();
      state.error = '';
      state.retryAt = 0;
      await save(state);
      if (!state.nextPage && !state.queue.length) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } catch (error) {
    state.error = error instanceof SourceError ? error.message : 'GitHub sync stopped. Retry to continue.';
    state.retryAt = error instanceof SourceError ? error.retryAt : Date.now() + 5 * 60000;
    await save(state);
  }
}
export function syncStars(force = false) {
  return exclusive(async () => {
    const state = await load();
    if (!state || state.retryAt > Date.now()) return;
    if (!state.queue.length && !state.nextPage) {
      if (!force && Date.now() - state.last < day) return;
      state.nextPage = 1;
      state.added = 0;
    }
    await batch(state);
  });
}
export function removeStars(deleteImported = false) {
  return exclusive(async () => {
    // Disable future network access even when deleting local records later fails.
    await deleteSetting(key);
    if (deleteImported)
      await db.annotations.atomic(async () => {
        const ids = (await db.annotations.toArray()).filter(imported).map((row) => row.id);
        await db.annotations.bulkDelete(ids);
      });
  });
}
export async function starsStatus() {
  const state = await load();
  return {
    enabled: !!state,
    last: state?.last ?? 0,
    pending: (state?.queue.length ?? 0) + (state?.nextPage ? 1 : 0),
    added: state?.added ?? 0,
    error: state?.error ?? '',
  };
}
function watchedName(row: Annotation) {
  if (!row.watch || row.private || !imported(row) || !row.url.startsWith('https://github.com/')) return;
  const name = row.url.slice('https://github.com/'.length);
  return validName(name) ? name : undefined;
}
async function latest(state: State, name: string) {
  const result = await github(state.token, '/repos/' + name + '/releases/latest');
  if (!result) return '';
  const tag = record(await result.json()).tag_name;
  if (typeof tag !== 'string' || !tag.length || tag.length > 200)
    throw new SourceError('GitHub returned an invalid release.');
  return tag;
}
export async function watchRelease(row: Annotation) {
  const name = watchedName(row);
  if (!name) return;
  return exclusive(async () => {
    const state = await load();
    if (!state || state.retryAt > Date.now()) return;
    return (await latest(state, name)) || undefined;
  });
}

export async function checkStarReleases(force = false) {
  return exclusive(async () => {
    const state = await load();
    if (!state || state.retryAt > Date.now()) return;
    const releases: ReleaseState = (state.releases ??= {
      checked: 0,
      versions: {},
      changes: [],
      remaining: [],
    });
    if (!releases.remaining.length) {
      if (!force && Date.now() - releases.checked < 7 * day) return;
      const rows = await db.annotations.toArray();
      releases.remaining = rows.filter(watchedName).map((row) => row.id);
      const active = new Set(releases.remaining);
      for (const id of Object.keys(releases.versions)) if (!active.has(id)) delete releases.versions[id];
      releases.changes = releases.changes.filter((change) => active.has(change.id));
    }
    try {
      for (let i = 0; i < 10 && releases.remaining.length; i++) {
        const id = releases.remaining[0]!;
        const row = await db.annotations.get(id);
        const name = row && watchedName(row);
        if (name) {
          const current = await latest(state, name);
          const previous = releases.versions[id];
          if (current && previous !== undefined && current !== previous) {
            releases.changes = [
              { id, name, previous, current },
              ...releases.changes.filter((change) => change.id !== id),
            ];
          }
          releases.versions[id] = current;
        }
        releases.remaining.shift();
        if (releases.remaining.length) await new Promise((resolve) => setTimeout(resolve, 150));
      }
      if (!releases.remaining.length) releases.checked = Date.now();
    } catch (error) {
      state.error = 'Could not check watched GitHub releases. The digest will retry.';
      state.retryAt = error instanceof SourceError ? error.retryAt : Date.now() + 5 * 60000;
    }
    await save(state);
  });
}
export async function releaseDigest() {
  const changes = (await load())?.releases?.changes ?? [];
  const rows = await db.annotations.bulkGet(changes.map((change) => change.id));
  return changes.filter((change, index) => rows[index] && watchedName(rows[index]!) === change.name);
}
export function clearReleaseDigest() {
  return exclusive(async () => {
    const state = await load();
    if (!state?.releases) return;
    state.releases.changes = [];
    await save(state);
  });
}
export const githubStars: Source = {
  name: 'GitHub stars',
  connect(input: string) {
    return exclusive(async () => {
      const token = input.trim();
      if (!token || /\s/.test(token)) throw new SourceError('Enter a GitHub token.');
      const state: State = { token, nextPage: 1, queue: [], last: 0, added: 0, retryAt: 0, error: '' };
      await page(state);
      await save(state);
      await batch(state);
    });
  },
  sync: syncStars,
  remove: removeStars,
  status: starsStatus,
};
