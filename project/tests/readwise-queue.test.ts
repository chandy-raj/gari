// SPDX-License-Identifier: AGPL-3.0-or-later
// Response shapes from https://readwise.io/api_deets and https://readwise.io/reader_api.
// Replace the transport entirely. Each restart loads the persisted, encrypted account afresh.
import 'fake-indexeddb/auto';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db, getSetting } from '../lib/db';
import type { Annotation } from '../lib/model';
import { locations } from '../lib/readwise-import';
import * as initial from '../lib/readwise';
const secret = randomBytes(32).toString('hex');
const row: Annotation = {
  id: 'local',
  title: 'Canopy',
  url: 'https://example.test/tree',
  created: '2026-01-01T00:00:00Z',
  tags: ['elm'],
  color: 'moss',
  note: 'Original',
  collection: 'Field',
  anchor: {
    quote: { type: 'TextQuoteSelector', exact: 'Grows slowly', prefix: '', suffix: '' },
    position: { type: 'TextPositionSelector', start: 7, end: 19 },
  },
};
type Call = { path: string; method: string; params: URLSearchParams; data: Record<string, unknown> };
let handle: (call: Call) => Response;
let client: typeof initial;
let history: Call[];
const restart = async () => {
  vi.resetModules();
  client = await import('../lib/readwise');
};
const page = (results: unknown[], nextPageCursor: string | null = null) =>
  Response.json({ count: results.length, results, nextPageCursor });
const retry = (delay: string) => new Response(null, { status: 429, headers: { 'Retry-After': delay } });
const jump = (ms: number) => vi.setSystemTime(Date.now() + ms);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-17T06:00:00Z'));
  client = initial;
  await client.disconnectReadwise();
  await db.annotations.clear();
  history = [];
  vi.stubGlobal('fetch', (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (
      url.origin !== 'https://readwise.io' ||
      init.redirect !== 'error' ||
      init.credentials !== 'omit' ||
      init.referrerPolicy !== 'no-referrer' ||
      new Headers(init.headers).get('authorization') !== 'Token ' + secret
    )
      throw Error('Unexpected request');
    if (url.pathname === '/api/v2/auth/') return new Response(null, { status: 204 });
    const call = {
      path: url.pathname,
      params: url.searchParams,
      method: init.method ?? 'GET',
      data: JSON.parse(String(init.body ?? '{}')),
    };
    history.push(call);
    jump(3100); // Each simulated response includes enough elapsed time for the slowest lane.
    return handle(call);
  });
  await client.connectReadwise(secret);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it('L-23 saves one Reader identity per page, ignores unchanged retries, keeps edits and honours opt-out', async () => {
  await client.configureReadwise({ saveReader: true, autoLater: true });
  handle = () =>
    Response.json({ id: 'doc1', url: 'https://read.readwise.io/new/read/doc1' }, { status: 201 });
  const saved = { ...row, anchor: undefined, later: true };
  await db.annotations.put(saved);
  await client.readwiseTick();
  await restart();
  await client.saveToReader(saved.id);
  await db.annotations.put({ ...saved, id: 'second', url: saved.url + '#heading' });
  await client.readwiseTick();
  expect(history).toHaveLength(1);
  expect(history[0]?.data).toEqual({
    url: row.url,
    title: row.title,
    notes: row.note,
    tags: row.tags,
    saved_using: 'Gari',
  });
  const stored = await getSetting<{ links: Record<string, { readerId: string }> }>('readwise:account');
  expect(stored?.links['reader:local']?.readerId).toBe('doc1');
  await db.annotations.update(saved.id, { note: 'Edited' });
  await client.readwiseTick();
  expect(history.map((c) => c.data.notes)).toEqual(['Original', 'Edited']);
  await client.configureReadwise({ autoLater: false });
  await db.annotations.put({ ...saved, id: 'disabled', url: 'https://example.test/stop' });
  await client.readwiseTick();
  expect(history).toHaveLength(2);
});
it('L-24 resumes paginated children before parents in every Reader location and excludes Feed until selected', async () => {
  await client.configureReadwise({ importReader: true });
  handle = ({ params }) => {
    const location = params.get('location')!;
    const doc = {
      id: 'doc-' + location,
      category: 'article',
      title: location,
      source_url: 'https://example.test/' + location,
      location,
      notes: 'Document note',
      tags: { fern: { name: 'fern' } },
    };
    const child = {
      id: 'clip-' + location,
      category: 'highlight',
      parent_id: doc.id,
      content: 'A ' + location + ' passage',
      highlight_offset: 10,
      notes: 'Saved note',
    };
    return params.get('pageCursor') === location + '-page2'
      ? page([doc, doc])
      : page([child, child], location + '-page2');
  };
  await client.readwiseTick();
  await restart();
  await client.readwiseTick();
  expect(history.some((c) => c.params.get('location') === 'feed')).toBe(false);
  expect(await db.annotations.count()).toBe(8);
  await client.configureReadwise({ locations: [...locations] });
  await client.readwiseTick();
  expect(history.map((c) => c.params.get('location'))).toEqual(locations.flatMap((l) => [l, l]));
  for (const location of locations) {
    const parent = 'reader-doc-' + location;
    expect(await db.annotations.get(parent)).toMatchObject({
      location,
      note: 'Document note',
      tags: ['fern'],
    });
    expect(await db.annotations.get('reader-clip-' + location)).toMatchObject({
      parentId: parent,
      note: 'Saved note',
      anchor: { quote: { exact: 'A ' + location + ' passage' }, position: { start: 10 } },
    });
  }
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, received: 10, sent: 0, error: '' });
});
it('L-22 L-25 keeps an interrupted cursor, waits for HTTP-date through restart and never echoes a changed Kindle import', async () => {
  const until = Date.now() + 90000;
  let attempt = 0;
  let changed = false;
  handle = ({ params }) => {
    const cursor = params.get('pageCursor');
    if (!cursor && !params.has('updatedAfter'))
      return page(
        [
          {
            user_book_id: 3,
            category: 'articles',
            source_url: 'https://example.test/story',
            title: 'A story',
            highlights: [{ id: 71, text: 'Article quote' }],
          },
        ],
        'book-page',
      );
    if (++attempt === 1) return retry(new Date(until).toUTCString());
    if (attempt === 2) throw Error('offline ' + secret);
    return page([
      {
        user_book_id: 4,
        category: 'books',
        source: 'kindle',
        title: 'Canopy',
        book_tags: [{ name: 'Trees' }],
        highlights: [
          {
            id: 72,
            text: 'Trees',
            location: 123,
            note: changed ? 'Revised' : 'First',
            tags: [{ name: 'Evergreen' }],
          },
        ],
      },
    ]);
  };
  await client.configureReadwise({ importHighlights: true, sendHighlights: true });
  await client.readwiseTick();
  expect(await client.readwiseStatus()).toMatchObject({ pending: 1, retryAt: until, received: 1 });
  await restart();
  vi.setSystemTime(until - 1);
  await client.readwiseTick(true);
  expect(history).toHaveLength(2);
  jump(1);
  await client.readwiseTick();
  const blocked = await client.readwiseStatus();
  expect(blocked.pending).toBe(1);
  expect(JSON.stringify(blocked)).not.toContain(secret);
  await restart();
  vi.setSystemTime(blocked.retryAt);
  await client.readwiseTick();
  expect(history.slice(1).map((c) => c.params.get('pageCursor'))).toEqual([
    'book-page',
    'book-page',
    'book-page',
  ]);
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, received: 2, error: '' });
  changed = true;
  await restart();
  await client.readwiseTick(true);
  await client.readwiseTick(true);
  expect(history.slice(-2).every((c) => c.params.has('updatedAfter') && !c.params.has('pageCursor'))).toBe(
    true,
  );
  expect(history.every((c) => c.method === 'GET')).toBe(true);
  expect(await db.annotations.count()).toBe(2);
  expect(await db.annotations.get('readwise-72')).toMatchObject({
    book: 'Canopy',
    tags: ['Trees', 'Evergreen'],
    location: '123',
    note: 'Revised',
  });
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, received: 3, sent: 0 });
});
it('L-21 L-25 checkpoints remote IDs before tag retries, survives offline edits and prevents a mutated remote echo', async () => {
  let tries = 0;
  handle = ({ path, method, data }) => {
    if (path === '/api/v2/highlights/') return Response.json([{ id: 10, modified_highlights: [88] }]);
    if (path === '/api/v2/highlights/88/tags/') {
      if (++tries === 1) return retry('60');
      if (tries === 2) throw Error('offline ' + secret);
      return Response.json({ id: tries, name: data.name });
    }
    if (method === 'PATCH') return Response.json({ id: 88, ...data });
    return page([
      {
        user_book_id: 10,
        category: 'articles',
        source_url: row.url,
        title: row.title,
        highlights: [{ id: 88, text: 'Changed on the server' }],
      },
    ]);
  };
  await client.configureReadwise({ sendHighlights: true, collection: 'Field', tag: 'elm' });
  await db.annotations.bulkPut([
    row,
    { ...row, id: 'filtered', tags: ['pine'] },
    { ...row, id: 'wrong', collection: 'Other' },
  ]);
  await client.readwiseTick();
  const first = await client.readwiseStatus();
  expect(first).toMatchObject({ pending: 1, sent: 0 });
  await db.annotations.update(row.id, { note: 'Revision' });
  await restart();
  vi.setSystemTime(first.retryAt - 1);
  await client.readwiseTick(true);
  expect(history).toHaveLength(2);
  jump(1);
  await client.readwiseTick();
  const second = await client.readwiseStatus();
  expect(second.pending).toBe(1);
  await restart();
  vi.setSystemTime(second.retryAt);
  await client.readwiseTick();
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, sent: 1, error: '' });
  expect(history.filter((c) => c.path === '/api/v2/highlights/')).toHaveLength(1);
  expect(history.filter((c) => c.method === 'PATCH').map((c) => [c.path, c.data.note])).toEqual([
    ['/api/v2/highlights/88/', 'Revision'],
  ]);
  expect(history.slice(-2).map((c) => c.data.name)).toEqual(['elm', 'moss']);
  await client.configureReadwise({ importHighlights: true });
  await client.readwiseTick(true);
  expect(await db.annotations.count()).toBe(3);
  expect((await db.annotations.get('local'))?.note).toBe('Revision');
});
it('L-25 cancelling a rejected queue head leaves other enabled work runnable after restart', async () => {
  await client.configureReadwise({ saveReader: true, importHighlights: true });
  await db.annotations.put(row);
  handle = ({ path }) =>
    path === '/api/v2/export/' ? new Response(null, { status: 400 }) : Response.json({ id: 'doc' });
  await client.readwiseTick();
  await client.saveToReader(row.id);
  expect((await client.readwiseStatus()).pending).toBe(2);
  await client.configureReadwise({ importHighlights: false });
  await restart();
  jump(60000);
  await client.readwiseTick();
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, error: '', sent: 1 });
  expect(history.map((c) => c.path)).toEqual(['/api/v2/export/', '/api/v3/save/']);
});
it('L-20 keeps the credential out of all four exports and backups, blocks silent account swaps with pending work', async () => {
  const { exportLibrary } = await import('../lib/migration-exports');
  const { backup } = await import('../lib/backup');
  await db.annotations.put(row);
  await client.configureReadwise({ saveReader: true });
  handle = () => {
    throw Error('provider echoed ' + secret);
  };
  await client.saveToReader(row.id);
  await backup();
  const snapshots = await db.backups.toArray();
  expect(snapshots).toHaveLength(1);
  expect(JSON.stringify([snapshots, await client.readwiseStatus()])).not.toContain(secret);
  for (const format of ['md', 'html', 'csv', 'json'] as const) {
    const text = exportLibrary(await db.annotations.toArray(), format);
    expect(text).toContain(row.title);
    expect(text).not.toContain(secret);
  }
  await expect(client.connectReadwise(randomBytes(32).toString('hex'))).rejects.toThrow(/queued/i);
  expect((await client.readwiseStatus()).pending).toBe(1);
  await client.disconnectReadwise();
  await restart();
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, connected: false });
  expect(await getSetting('readwise:account')).toBeUndefined();
});
it('L-21 syncs tag and color changes using acknowledged tag IDs and avoids duplicate writes after restart', async () => {
  await client.configureReadwise({ sendHighlights: true });
  await db.annotations.put(row);
  const tagIds = new Map([
    ['elm', 11],
    ['moss', 12],
    ['pine', 13],
    ['fjord', 14],
  ]);
  handle = ({ path, method, data }) => {
    if (path === '/api/v2/highlights/') return Response.json([{ id: 1, modified_highlights: [45] }]);
    if (method === 'DELETE') return new Response(null, { status: 204 });
    if (method === 'PATCH') return Response.json({ id: 45, ...data });
    return Response.json({ id: tagIds.get(String(data.name)), name: data.name });
  };
  await client.readwiseTick();
  await restart();
  await db.annotations.update(row.id, { tags: ['pine'], color: 'fjord' });
  await client.readwiseTick();
  await client.readwiseTick();
  await client.sendToReadwise(row.id);
  expect(history.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([
    '/api/v2/highlights/45/tags/11',
    '/api/v2/highlights/45/tags/12',
  ]);
  expect(
    history.filter((c) => c.method === 'POST' && c.path.endsWith('/tags/')).map((c) => c.data.name),
  ).toEqual(['elm', 'moss', 'pine', 'fjord']);
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, sent: 2, error: '' });
});
it('L-25 keeps the provider cooldown after cancelling a filtered item and changing the active direction', async () => {
  await client.configureReadwise({ sendHighlights: true });
  await db.annotations.put(row);
  handle = () => retry('120');
  await client.readwiseTick();
  const blocked = await client.readwiseStatus();
  expect(blocked.pending).toBe(1);
  await client.configureReadwise({ tag: 'other', saveReader: true });
  expect((await client.readwiseStatus()).pending).toBe(0);
  await client.saveToReader(row.id);
  await restart();
  vi.setSystemTime(blocked.retryAt - 1);
  await client.readwiseTick(true);
  expect(history).toHaveLength(1);
  jump(1);
  handle = () => Response.json({ id: 'confirmed' });
  await client.readwiseTick();
  expect(await client.readwiseStatus()).toMatchObject({ sent: 1, pending: 0, error: '' });
});
it('L-20 L-25 respects an authentication Retry-After across restart without storing the rejected credential', async () => {
  await client.disconnectReadwise();
  let attempts = 0;
  vi.stubGlobal('fetch', () => (++attempts === 1 ? retry('60') : new Response(null, { status: 204 })));
  await expect(client.connectReadwise(secret)).rejects.toThrow(/busy/);
  expect(await getSetting('readwise:account')).toBeUndefined();
  await restart();
  jump(59999);
  await expect(client.connectReadwise(secret)).rejects.toThrow(/busy/);
  expect(attempts).toBe(1);
  jump(1);
  await client.connectReadwise(secret);
  expect(attempts).toBe(2);
  expect((await client.readwiseStatus()).connected).toBe(true);
});

it('L-25 rolls back imported rows when the encrypted queue checkpoint cannot be committed', async () => {
  const vault = await import('../lib/db');
  await restart();
  const activeVault = await import('../lib/db');
  const realSave = activeVault.setSetting;
  const write = vi.spyOn(activeVault, 'setSetting').mockImplementation(async (key, value) => {
    if (key === 'readwise:account' && (value as { received: number }).received === 1)
      throw Error('Simulated storage failure');
    return realSave(key, value);
  });
  handle = () =>
    page([
      {
        user_book_id: 23,
        category: 'articles',
        source_url: row.url,
        title: row.title,
        highlights: [{ id: 91, text: 'Durable quote' }],
      },
    ]);
  try {
    await client.configureReadwise({ importHighlights: true });
    await client.readwiseTick();
    const failed = await client.readwiseStatus();
    expect(failed).toMatchObject({ pending: 1, received: 0 });
    expect(await vault.db.annotations.count()).toBe(0);
    vi.setSystemTime(failed.retryAt);
  } finally {
    write.mockRestore();
  }
  await restart();
  await client.readwiseTick();
  expect(await client.readwiseStatus()).toMatchObject({ pending: 0, received: 1, error: '' });
  expect(await db.annotations.count()).toBe(1);
  expect(history.map((c) => c.params.toString())).toEqual(['', '']);
});
