// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import { githubStars, starsStatus, syncStars, removeStars, watchRelease } from '../lib/github-stars';

const credential = randomBytes(32).toString('hex');
const make = (id: number) => ({
  starred_at: '2026-01-01T00:00:00Z',
  repo: {
    id,
    full_name: 'sample/project-' + id,
    language: 'TypeScript',
    topics: ['research', 'notes'],
    description: 'Offline field guide',
    private: false,
  },
});
let starred = [make(123)];
let version = 'v1';
const requests: string[] = [];
beforeEach(async () => {
  await removeStars(true);
  await db.annotations.clear();
  requests.length = 0;
  starred = [make(123)];
  version = 'v1';
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://api.github.com');
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    const headers = new Headers(init.headers);
    requests.push(url.pathname);
    if (headers.get('Authorization') !== 'Bearer ' + credential) return Response.json({}, { status: 401 });
    if (url.pathname === '/user/starred') {
      expect(url.searchParams.get('per_page')).toBe('100');
      expect(headers.get('Accept')).toBe('application/vnd.github.star+json');
      return Response.json(starred);
    }
    if (url.pathname.endsWith('/releases/latest')) return Response.json({ tag_name: version });
    if (url.pathname.endsWith('/readme'))
      return new Response(
        '# Project\n\n![Badge](https://tracker.invalid/badge)\n\nA compact **local** guide with [references](https://example.test).\n\n## Install',
      );
    return Response.json({}, { status: 404 });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it('L-28 stars are off until enabled, import useful metadata daily, preserve edits and respect both removal choices', async () => {
  await syncStars();
  expect(requests).toEqual([]);
  await expect(githubStars.connect('bad')).rejects.toThrow(/token/i);
  expect((await starsStatus()).enabled).toBe(false);
  await githubStars.connect(credential);
  let rows = await db.annotations.toArray();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    source: 'GitHub',
    url: 'https://github.com/sample/project-123',
    title: 'sample/project-123',
    tags: ['github', 'TypeScript', 'research', 'notes'],
  });
  expect(rows[0]!.note).toContain('Offline field guide');
  expect(rows[0]!.note).toContain('A compact local guide with references.');
  expect(JSON.stringify([rows, await starsStatus()])).not.toContain(credential);
  expect(rows[0]!.note).not.toContain('tracker.invalid');
  await db.annotations.update(rows[0]!.id, { note: 'My annotation' });
  starred.unshift(make(124));
  const before = requests.length;
  await syncStars();
  expect(requests).toHaveLength(before);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.advanceTimersByTime(86400001);
  await syncStars();
  rows = await db.annotations.toArray();
  expect(rows).toHaveLength(2);
  expect(rows.find((r) => r.title === 'sample/project-123')?.note).toBe('My annotation');
  await removeStars(false);
  expect(await db.annotations.count()).toBe(2);
  expect((await starsStatus()).enabled).toBe(false);
  await githubStars.connect(credential);
  expect(await db.annotations.count()).toBe(2);
  await db.annotations.put({ ...rows[0]!, id: 'independent', source: 'Web', note: 'Keep this' });
  await removeStars(true);
  expect((await db.annotations.toArray()).map((r) => r.id)).toEqual(['independent']);
  const count = requests.length;
  await syncStars(true);
  expect(requests).toHaveLength(count);
});
it('skips invalid repository paths and blocks release probes outside watched public source items', async () => {
  starred = [
    make(50),
    { ...make(30), repo: { ...make(30).repo, full_name: '../../secrets' } },
    { ...make(9), repo: { ...make(9).repo, private: true } },
  ];
  await githubStars.connect(credential);
  const rows = await db.annotations.toArray();
  expect(rows).toHaveLength(1);
  const watched = { ...rows[0]!, watch: true };
  expect(await watchRelease(rows[0]!)).toBeUndefined();
  expect(
    await watchRelease({ ...watched, url: 'https://attacker.invalid/sample/project-50' }),
  ).toBeUndefined();
  expect(await watchRelease({ ...watched, private: true })).toBeUndefined();
  expect(await watchRelease(watched)).toBe('v1');
  version = 'v2';
  expect(await watchRelease(watched)).toBe('v2');
  await removeStars(false);
  expect(await watchRelease(watched)).toBeUndefined();
  expect(requests.filter((path) => path.endsWith('/releases/latest'))).toHaveLength(2);
});

it('records only changes after a watched release baseline, removes hidden rows and clears the digest', async () => {
  const { checkStarReleases, releaseDigest, clearReleaseDigest } = await import('../lib/github-stars');
  await githubStars.connect(credential);
  const row = (await db.annotations.toArray())[0]!;
  await db.annotations.update(row.id, { watch: true });
  await checkStarReleases(true);
  expect(await releaseDigest()).toEqual([]);
  version = 'v2';
  await checkStarReleases();
  expect(requests.filter((path) => path.endsWith('/releases/latest'))).toHaveLength(1);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.advanceTimersByTime(7 * 86400000 + 1);
  await checkStarReleases();
  expect(await releaseDigest()).toEqual([
    expect.objectContaining({ id: row.id, name: row.title, previous: 'v1', current: 'v2' }),
  ]);
  await db.annotations.update(row.id, { private: true });
  expect(await releaseDigest()).toEqual([]);
  await checkStarReleases(true);
  expect(requests.filter((path) => path.endsWith('/releases/latest'))).toHaveLength(2);
  await db.annotations.update(row.id, { private: false });
  await clearReleaseDigest();
  expect(await releaseDigest()).toEqual([]);
  await removeStars(false);
  await checkStarReleases(true);
  expect(requests.filter((path) => path.endsWith('/releases/latest'))).toHaveLength(2);
});
