// SPDX-License-Identifier: AGPL-3.0-or-later
import { db, deleteSetting, getSetting, setSetting } from './db';
import { pageUrl, type Annotation } from './model';
import { PRODUCT_ID, PRODUCT_NAME } from './brand';
import {
  hash,
  locations,
  matchKey,
  mergePage,
  parsePage,
  type ImportedState,
  type Location,
} from './readwise-import';

const KEY = 'readwise:account';
const AUTH_RETRY = 'readwise:auth-retry';
const defaultPrefs = {
  sendHighlights: false,
  importHighlights: false,
  saveReader: false,
  autoLater: false,
  importReader: false,
  locations: ['new', 'later', 'shortlist', 'archive'] as Location[],
  collection: '',
  tag: '',
};
export type ReadwiseOptions = typeof defaultPrefs;
type Send = { type: 'highlight' | 'reader'; id: string; automatic?: boolean };
type Pull = { type: 'export' | 'list'; location?: Location; started: string; cursor?: string };
type Job = Send | Pull;
type Link = {
  hash?: string;
  remote?: number;
  tags?: string[];
  tagIds?: { name: string; id: number }[];
  readerId?: string;
  // Distinguish an acknowledged delivery from the local opt-in baseline.
  delivered?: string;
  key?: string;
};
type State = ImportedState & {
  token: string;
  prefs: ReadwiseOptions;
  queue: Job[];
  links: Record<string, Link>;
  fetched: Record<string, string>;
  next: Record<string, number>;
  retryAt: number;
  failures: number;
  error: string;
  sent: number;
  received: number;
  last: string;
  paused: boolean;
};
const load = () => getSetting<State>(KEY);
const save = (state: State) => setSetting(KEY, state);
let waitForLast: Promise<unknown> = Promise.resolve();
async function locked<T>(action: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return await navigator.locks.request('gari:readwise', action);
  const task = waitForLast.then(action, action);
  waitForLast = task.catch(() => {});
  return task;
}
const options = (token: string): RequestInit => ({
  headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
  credentials: 'omit',
  referrerPolicy: 'no-referrer',
  redirect: 'error',
  cache: 'no-store',
  signal: AbortSignal.timeout(20000),
});
const API = 'https://readwise.io/api/';
function retryTime(response: Response) {
  const delay = response.headers.get('Retry-After')?.trim() ?? '';
  const until = /^\d+$/.test(delay) ? Date.now() + Number(delay) * 1000 : Date.parse(delay);
  return Number.isFinite(until) && until > Date.now() ? until : Date.now() + 60000;
}
export async function validateReadwise(token: string) {
  if (!token || !/^[!-~]+$/.test(token)) throw Error('Enter a valid Readwise token.');
  let response;
  try {
    response = await fetch(API + 'v2/auth/', options(token));
  } catch {
    throw Error('Cannot reach Readwise. Check your connection and retry.');
  }
  if (response.status === 429) throw new Failure('Readwise is busy. Wait and retry.', retryTime(response));
  if (response.status !== 204) throw Error('Readwise rejected the token. Check it and try again.');
}
export function connectReadwise(input: string) {
  return locked(async () => {
    const token = input.trim();
    const old = await load();
    if (old?.queue.length && old.token !== token)
      throw Error('Readwise has queued work. Finish syncing or disconnect before changing accounts.');
    const cooldown = await getSetting<number>(AUTH_RETRY);
    if (cooldown && cooldown > Date.now()) throw Error('Readwise is busy. Wait and retry.');
    if (cooldown) await deleteSetting(AUTH_RETRY);
    try {
      await validateReadwise(token);
    } catch (error) {
      if (error instanceof Failure && error.after) await setSetting(AUTH_RETRY, error.after);
      throw error;
    }
    if (old?.token === token) {
      await save({ ...old, paused: false, error: '' });
      return;
    }
    await save({
      token,
      prefs: structuredClone(defaultPrefs),
      queue: [],
      links: {},
      fetched: {},
      next: {},
      retryAt: 0,
      failures: 0,
      error: '',
      sent: 0,
      received: 0,
      last: '',
      paused: false,
      imported: {},
      fingerprints: {},
      readerParents: {},
      waiting: {},
    });
  });
}
export const disconnectReadwise = () => locked(() => deleteSetting(KEY));
export async function readwiseStatus() {
  const state = await load();
  return {
    connected: !!state,
    prefs: state?.prefs ?? structuredClone(defaultPrefs),
    pending: state?.queue.length ?? 0,
    received: state?.received ?? 0,
    sent: state?.sent ?? 0,
    last: state?.last ?? '',
    retryAt: state?.retryAt ?? 0,
    error: state?.error ?? '',
  };
}
const imported = (row: Annotation) =>
  /^(readwise|reader)(\b|$)/i.test(row.source ?? '') || /^(readwise|reader)-/.test(row.id);
const key = (job: Job) => ('id' in job ? job.type + ':' + job.id : (job.location ?? 'export'));
function enabled(prefs: ReadwiseOptions, job: Job) {
  if ('id' in job)
    return job.type === 'highlight'
      ? prefs.sendHighlights
      : prefs.saveReader && (!job.automatic || prefs.autoLater);
  return job.type === 'export'
    ? prefs.importHighlights
    : prefs.importReader && !!job.location && prefs.locations.includes(job.location);
}
function allowed(state: State, row: Annotation, type: Send['type']) {
  if (row.private || imported(row)) return false;
  try {
    pageUrl(row.url);
  } catch {
    return false;
  }
  if (type === 'reader') return state.prefs.saveReader;
  const { collection, tag } = state.prefs;
  return (
    !!row.anchor?.quote.exact &&
    state.prefs.sendHighlights &&
    (!collection || row.collection === collection || row.collections?.includes(collection)) &&
    (!tag || row.tags.includes(tag))
  );
}
const fingerprint = (type: Send['type'], row: Annotation) =>
  hash(
    JSON.stringify([
      type,
      row.url,
      row.title,
      row.author ?? '',
      row.note,
      row.tags,
      row.color,
      row.anchor?.quote.exact ?? '',
      row.location ?? '',
      !!row.later,
    ]),
  );
export function configureReadwise(changes: Partial<ReadwiseOptions>) {
  return locked(async () => {
    const state = await load();
    if (!state) throw Error('Connect Readwise first.');
    const before = state.prefs;
    const prefs = { ...before, ...changes };
    prefs.locations = [...new Set(prefs.locations.filter((location) => locations.includes(location)))];
    if (!prefs.saveReader) prefs.autoLater = false;
    state.prefs = prefs;
    // Enabling outbound sync starts at the current library, so old notes are never bulk-sent by surprise.
    const startHighlights =
      prefs.sendHighlights &&
      (!before.sendHighlights || before.collection !== prefs.collection || before.tag !== prefs.tag);
    const startLater = prefs.autoLater && !before.autoLater;
    const head = state.queue[0];
    state.queue = state.queue.filter((job) => enabled(prefs, job));
    if (startHighlights || startLater) {
      const pending = new Set(state.queue.map(key));
      const rows = await db.annotations.toArray();
      const eligible = new Set<string>();
      for (const row of rows) {
        for (const type of ['highlight', 'reader'] as const) {
          if (
            !(type === 'highlight' ? startHighlights : startLater && row.later) ||
            !allowed(state, row, type)
          )
            continue;
          const id = key({ type, id: row.id });
          eligible.add(id);
          if (!pending.has(id)) {
            const link = (state.links[id] ??= {});
            link.hash = await fingerprint(type, row);
          }
        }
      }
      if (startHighlights)
        state.queue = state.queue.filter((job) => job.type !== 'highlight' || eligible.has(key(job)));
    }
    // A rejected item should not keep unrelated directions paused once explicitly cancelled.
    // Keep the account-wide Retry-After deadline even if the user changes their filters.
    if (head !== state.queue[0] || !state.queue.length) {
      state.error = '';
      state.paused = false;
      state.failures = 0;
    }
    await save(state);
  });
}
function enqueue(state: State, job: Job) {
  const queued = state.queue.find((other) => key(other) === key(job));
  if (!queued) state.queue.push(job);
  else if ('id' in queued && 'id' in job && !job.automatic) queued.automatic = false;
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
class Failure extends Error {
  constructor(
    message: string,
    readonly after = 0,
    readonly stop = false,
  ) {
    super(message);
  }
}
async function api(state: State, path: string, method = 'GET', body?: unknown): Promise<unknown> {
  const lane = path.startsWith('v3/list/') ? 'list' : path.startsWith('v3/save/') ? 'save' : 'highlights';
  const gap = lane === 'list' ? 3050 : lane === 'save' ? 1250 : 275;
  const remaining = (state.next[lane] ?? 0) - Date.now();
  if (remaining > 0) await pause(Math.min(remaining, gap));
  state.next[lane] = Date.now() + gap;
  await save(state);
  const response = await fetch(API + path, {
    ...options(state.token),
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 429)
    throw new Failure('Readwise asked us to wait. The queue will retry.', retryTime(response));
  if (method === 'DELETE' && [204, 404].includes(response.status)) return;
  if ([401, 403].includes(response.status))
    throw new Failure('Reconnect with a valid Readwise token.', 0, true);
  if (!response.ok)
    throw new Failure(
      'Readwise could not process this item. Check its details and retry.',
      0,
      response.status >= 400 && response.status < 500,
    );
  return await response.json();
}
function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Failure('Unexpected Readwise response. Retry later.');
  return value as Record<string, unknown>;
}
// A retried POST can report an existing book with no modified IDs. Match our exact stable
// highlight URL within that book. Never patch an unrelated highlight on text similarity alone.
async function reconcile(state: State, book: unknown, highlightUrl: string) {
  if (!Number.isSafeInteger(book)) throw new Failure('Readwise did not return a book ID.');
  const params = new URLSearchParams({ ids: String(book) });
  const page = parsePage(await api(state, 'v2/export/?' + params));
  for (const item of page.results) {
    if (item.user_book_id !== book || !Array.isArray(item.highlights)) continue;
    for (const raw of item.highlights) {
      const highlight = asRecord(raw);
      if (
        !highlight.is_deleted &&
        highlight.url === highlightUrl &&
        typeof highlight.id === 'number' &&
        Number.isSafeInteger(highlight.id)
      )
        return highlight.id;
    }
  }
  throw new Failure('Readwise could not confirm this highlight. Check it before retrying.', 0, true);
}
async function send(state: State, job: Send) {
  const row = await db.annotations.get(job.id);
  if (!row || !allowed(state, row, job.type) || (job.automatic && job.type === 'reader' && !row.later))
    return true;
  const url = pageUrl(row.url);
  const fingerprintNow = await fingerprint(job.type, row);
  const link = (state.links[key(job)] ??= {});
  const currentKey = job.type === 'reader' ? await hash(url) : await matchKey(row);
  if (job.type === 'reader') {
    const body = { url, title: row.title, tags: row.tags, notes: row.note, saved_using: PRODUCT_NAME };
    const delivery = await hash(JSON.stringify(body));
    const duplicate = Object.values(state.links).find(
      (value) => value.readerId && value.key === currentKey && value.delivered === delivery,
    );
    if (duplicate) {
      link.readerId = duplicate.readerId;
      link.delivered = delivery;
      link.key = currentKey;
      link.hash = fingerprintNow;
      return true;
    }
    // Reader uses the canonical URL as its idempotency key and returns the same ID on HTTP 200.
    const saved = asRecord(await api(state, 'v3/save/', 'POST', body));
    if (typeof saved.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(saved.id))
      throw new Failure('Reader did not confirm this save. Retry later.');
    if (link.readerId && link.key === currentKey && link.readerId !== saved.id)
      throw new Failure('Reader returned a different document. Review it before retrying.', 0, true);
    for (const prior of Object.values(state.links))
      if (prior.key === currentKey && prior.readerId) prior.delivered = undefined;
    link.readerId = saved.id;
    link.delivered = delivery;
    if (!row.anchor) state.imported['reader-' + saved.id] = row.id;
  } else {
    if (link.remote && link.delivered === fingerprintNow && link.hash === fingerprintNow) return true;
    link.delivered = undefined;
    const text = row.anchor!.quote.exact;
    const location =
      row.pdfPage ??
      (row.location && /^\d+$/.test(row.location) ? Number(row.location) : row.anchor?.position?.start);
    const tags = [...new Set([...row.tags, row.color].filter(Boolean))];
    if (!link.remote && Object.values(state.imported).includes(row.id)) {
      link.hash = fingerprintNow;
      return true;
    }
    const other = Object.values(state.links).find(
      (value) => value !== link && value.key === currentKey && value.remote,
    );
    if (!link.remote && other) {
      link.hash = fingerprintNow;
      link.key = currentKey;
      return true;
    }
    if (!link.remote) {
      const highlight_url = url + '#' + PRODUCT_ID + '-' + (await hash(row.id));
      const result = await api(state, 'v2/highlights/', 'POST', {
        highlights: [
          {
            text,
            title: row.title,
            author: row.author,
            source_url: url,
            source_type: PRODUCT_ID,
            highlight_url,
            note: row.note,
            location,
            location_type: row.pdfPage ? 'page' : row.location ? 'location' : 'offset',
            highlighted_at: row.created,
          },
        ],
      });
      const book = asRecord(Array.isArray(result) ? result[0] : null);
      const ids = book.modified_highlights;
      if (Array.isArray(ids) && ids.length === 1 && Number.isSafeInteger(ids[0])) {
        link.remote = ids[0];
        link.hash = fingerprintNow;
      } else {
        link.remote = await reconcile(state, book.id, highlight_url);
        link.hash = undefined;
      }
      link.key = currentKey;
      link.tags = [];
      state.imported['readwise-' + link.remote] = row.id;
      await save(state);
    }
    if (link.hash !== fingerprintNow) {
      const result = asRecord(
        await api(state, 'v2/highlights/' + link.remote + '/', 'PATCH', { text, note: row.note, location }),
      );
      if (result.id !== link.remote)
        throw new Failure('Readwise returned a different highlight. Review it before retrying.', 0, true);
      link.hash = fingerprintNow;
      await save(state);
    }
    // Only remove a tag whose ID was acknowledged by this connector on this highlight.
    const removed = link.tagIds?.find((tag) => !tags.includes(tag.name));
    if (removed) {
      await api(state, 'v2/highlights/' + link.remote + '/tags/' + removed.id, 'DELETE');
      link.tagIds = link.tagIds!.filter((tag) => tag.id !== removed.id);
      link.tags = link.tags?.filter((name) => name !== removed.name);
      if (link.tagIds.some((tag) => !tags.includes(tag.name))) return false;
    }
    const next = tags.find((tag) => !link.tags?.includes(tag));
    if (next) {
      const result = asRecord(
        await api(state, 'v2/highlights/' + link.remote + '/tags/', 'POST', { name: next }),
      );
      if (typeof result.id !== 'number' || !Number.isSafeInteger(result.id) || result.id <= 0)
        throw new Failure('Readwise did not confirm the tag.');
      (link.tags ??= []).push(next);
      (link.tagIds ??= []).push({ name: next, id: result.id });
      if (tags.some((tag) => !link.tags!.includes(tag))) return false;
    }
    link.delivered = fingerprintNow;
  }
  link.hash = fingerprintNow;
  link.key = currentKey;
  state.sent++;
  return true;
}
async function pull(state: State, job: Pull) {
  const params = new URLSearchParams();
  const after = state.fetched[key(job)];
  if (after) params.set('updatedAfter', after);
  if (job.cursor) params.set('pageCursor', job.cursor);
  if (job.location) params.set('location', job.location);
  const path = job.type === 'export' ? 'v2/export/' : 'v3/list/';
  const page = parsePage(await api(state, path + (params.size ? '?' + params : '')));
  if (page.cursor && page.cursor === job.cursor)
    throw new Failure('Readwise repeated a page. Retry this import later.', 0, true);
  // Keep the previous cursor intact even if encryption or the transaction fails.
  const next = structuredClone(state);
  if (page.cursor) next.queue[0] = { ...job, cursor: page.cursor };
  else {
    next.fetched[key(job)] = job.started;
    next.queue.shift();
  }
  await mergePage(next, page.results, job.location, async (count) => {
    next.received += count;
    completed(next);
    await save(next);
  });
  Object.assign(state, next);
}
function completed(state: State) {
  state.error = '';
  state.last = new Date().toISOString();
  state.retryAt = state.failures = 0;
}
async function drain(state: State) {
  await save(state);
  if (state.paused || Date.now() < state.retryAt) return;
  const started = Date.now();
  for (let i = 0; i < 15 && state.queue.length && Date.now() - started < 12000; i++) {
    const job = state.queue[0]!;
    try {
      if (!enabled(state.prefs, job)) state.queue.shift();
      else if ('id' in job) {
        if (await send(state, job)) state.queue.shift();
      } else {
        await pull(state, job);
        continue;
      }
      completed(state);
    } catch (error) {
      state.failures++;
      state.error =
        error instanceof Failure ? error.message : 'Unable to sync. Your queue is saved and will retry.';
      state.paused = error instanceof Failure && error.stop;
      state.retryAt = Math.max(
        error instanceof Failure ? error.after : 0,
        Date.now() + Math.min(30 * 60000, 2000 * 2 ** Math.min(state.failures - 1, 10)),
      );
      await save(state);
      return;
    }
    await save(state);
  }
}
function sendOne(id: string, type: Send['type']) {
  return locked(async () => {
    const state = await load();
    if (!state) throw Error('Connect Readwise first.');
    const job = { id, type };
    if (!enabled(state.prefs, job)) throw Error('Enable this direction in Readwise settings.');
    const row = await db.annotations.get(id);
    if (!row || !allowed(state, row, type))
      throw Error('Private, imported or filtered items cannot be sent.');
    enqueue(state, job);
    await drain(state);
    return { pending: state.queue.length, error: state.error };
  });
}
export const sendToReadwise = (id: string) => sendOne(id, 'highlight');
export const saveToReader = (id: string) => sendOne(id, 'reader');
export function readwiseTick(manual = false) {
  return locked(async () => {
    const state = await load();
    if (!state) return;
    if (state.paused && !manual) return;
    if (manual) state.paused = false;
    if (state.retryAt > Date.now()) return;
    const prefs = state.prefs;
    const started = new Date().toISOString();
    const schedule = (job: Pull) => {
      const last = state.fetched[key(job)];
      if (manual || !last || Date.now() - Date.parse(last) > 15 * 60000) enqueue(state, job);
    };
    if (prefs.importHighlights) schedule({ type: 'export', started });
    if (prefs.importReader)
      for (const location of prefs.locations) schedule({ type: 'list', location, started });
    if (prefs.sendHighlights || prefs.autoLater) {
      const rows = await db.annotations.toArray();
      for (const row of rows) {
        for (const type of ['highlight', 'reader'] as const) {
          if (type === 'reader' && (!prefs.autoLater || !row.later)) continue;
          if (!allowed(state, row, type)) continue;
          const job = { type, id: row.id, automatic: true };
          if (state.links[key(job)]?.hash !== (await fingerprint(type, row))) enqueue(state, job);
        }
      }
    }
    if (state.queue.length) await drain(state);
  });
}
