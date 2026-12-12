// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { db } from '../lib/db';
import type { Annotation } from '../lib/model';
import {
  connectReadwise,
  disconnectReadwise,
  readwiseStatus,
  configureReadwise,
  readwiseTick,
  saveToReader,
  sendToReadwise,
} from '../lib/readwise';

const token = randomBytes(32).toString('hex');
const article: Annotation = {
  id: 'item',
  title: 'Tree guide',
  url: 'https://example.test/trees?token=remove',
  author: 'Author',
  created: '2026-01-01T00:00:00Z',
  tags: ['fern'],
  color: 'fjord',
  collection: 'Field',
  note: 'Check leaves',
  anchor: {
    quote: { type: 'TextQuoteSelector', exact: 'Trees live here', prefix: '', suffix: '' },
    position: { type: 'TextPositionSelector', start: 21, end: 36 },
  },
};
const calls: { url: URL; method: string; body: Record<string, unknown> }[] = [];
let offline = false,
  rateLimit = 0,
  phase = 0,
  duplicate = false;
const mock = createServer(async (req, res) => {
  let data = '';
  for await (const chunk of req) data += chunk;
  const url = new URL(req.url!, 'https://readwise.io');
  const body = data ? JSON.parse(data) : {};
  calls.push({ url, method: req.method!, body });
  const reply = (data: unknown, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (req.headers.authorization !== 'Token ' + token) return reply({ detail: 'invalid' }, 401);
  if (url.pathname === '/api/v2/auth/') return reply(null, 204);
  if (rateLimit > 0) {
    rateLimit--;
    res.setHeader('Retry-After', '10');
    return reply({}, 429);
  }
  if (url.pathname === '/api/v2/highlights/')
    return reply([{ id: 22, modified_highlights: duplicate ? [] : [34] }]);
  if (url.pathname === '/api/v2/export/' && url.searchParams.get('ids') === '22')
    return reply({
      nextPageCursor: null,
      results: [
        {
          user_book_id: 22,
          source_url: 'https://example.test/trees',
          highlights: [
            {
              id: 34,
              text: 'Trees live here',
              note: 'Original',
              url: (
                calls.find((c) => c.url.pathname === '/api/v2/highlights/')?.body.highlights as Record<
                  string,
                  string
                >[]
              )?.[0]?.highlight_url,
            },
          ],
        },
      ],
    });
  if (url.pathname === '/api/v2/highlights/34/') return reply({ id: 34, text: body.text, note: body.note });
  if (url.pathname === '/api/v2/highlights/34/tags/')
    return reply({ id: body.name === 'fern' ? 15 : 16, name: body.name });
  if (url.pathname === '/api/v2/export/') {
    const page = url.searchParams.get('pageCursor');
    return reply({
      nextPageCursor: page || phase ? null : 'two',
      results: [
        {
          user_book_id: page ? 5 : 4,
          category: page ? 'books' : 'articles',
          source: page ? 'kindle' : 'web',
          source_url: page ? null : 'https://example.test/trees',
          readwise_url: 'https://readwise.io/bookreview/5',
          author: 'Author',
          title: page ? 'A Book' : 'Field',
          highlights: [
            {
              id: page ? 100 : 90,
              text: page ? 'A book quote' : 'Trees live here',
              note: phase ? 'Updated' : 'Original',
              tags: [{ id: 1, name: 'new' }],
              color: 'blue',
              location: 1,
              highlighted_at: '2026-01-01T00:00:00Z',
            },
          ],
        },
      ],
    });
  }
  if (url.pathname === '/api/v3/save/')
    return reply({ id: 'doc', url: 'https://read.readwise.io/new/read/doc' }, 201);
  if (url.pathname === '/api/v3/list/') {
    const location = url.searchParams.get('location');
    const feed = {
      id: 'feed',
      title: 'Newsletter',
      source_url: 'https://example.test/feed',
      category: 'article',
      location: 'feed',
    };
    const document = {
      id: 'doc',
      title: 'Tree guide',
      author: 'Author',
      source_url: 'https://example.test/trees',
      category: 'article',
      location: 'later',
      notes: 'Doc note',
      tags: { nature: { name: 'nature' } },
    };
    const highlight = {
      id: 'mark',
      category: 'highlight',
      content: 'Reader passage',
      parent_id: 'doc',
      highlight_offset: 10,
      notes: 'Reader note',
    };
    return reply({
      nextPageCursor: null,
      results: location === 'feed' ? [feed] : [highlight, document, feed],
    });
  }
  reply({ detail: 'unexpected' }, 404);
});
beforeAll(async () => {
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  const address = mock.address();
  if (!address || typeof address === 'string') throw Error('No mock API');
  const native = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://readwise.io');
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    if (offline) throw Error('offline ' + token);
    return native('http://127.0.0.1:' + address.port + url.pathname + url.search, init);
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  mock.close();
});
beforeEach(async () => {
  vi.useRealTimers();
  await disconnectReadwise();
  await db.annotations.clear();
  calls.length = 0;
  phase = 0;
  offline = false;
  rateLimit = 0;
  duplicate = false;
});
it('L-20 validates only on connect, stores no plaintext credential in exports or status and defaults every direction off', async () => {
  await readwiseTick();
  expect(calls).toHaveLength(0);
  await expect(connectReadwise('invalid')).rejects.toThrow(/token/i);
  expect((await readwiseStatus()).connected).toBe(false);
  await connectReadwise(token);
  await db.annotations.put(article);
  await readwiseTick(true);
  await expect(sendToReadwise(article.id)).rejects.toThrow(/enable/i);
  await expect(saveToReader(article.id)).rejects.toThrow(/enable/i);
  expect(calls.map((call) => call.url.pathname)).toEqual(['/api/v2/auth/', '/api/v2/auth/']);
  expect(JSON.stringify([await readwiseStatus(), await db.annotations.toArray()])).not.toContain(token);
  const raw = new Dexie('Gari vault');
  await raw.open();
  const settings = await raw.table('settings').toArray();
  expect(settings).toHaveLength(1);
  for (const entry of settings) {
    expect(Object.keys(entry).sort()).toEqual(['box', 'id', 'iv']);
    expect(new TextDecoder().decode(entry.box)).not.toContain(token);
  }
  raw.close();
  await disconnectReadwise();
  expect((await readwiseStatus()).connected).toBe(false);
});
it('L-21 sends filtered public highlights, attaches tags and color and patches the same remote ID on edit', async () => {
  await connectReadwise(token);
  await configureReadwise({ sendHighlights: true, collection: 'Field', tag: 'fern' });
  await db.annotations.bulkPut([
    article,
    { ...article, id: 'other', collection: 'Work' },
    { ...article, id: 'private', private: true },
  ]);
  await readwiseTick();
  const created = calls.find((c) => c.url.pathname === '/api/v2/highlights/');
  expect(created?.body).toMatchObject({
    highlights: [
      {
        text: 'Trees live here',
        title: article.title,
        author: 'Author',
        source_url: 'https://example.test/trees',
        location: 21,
        note: article.note,
      },
    ],
  });
  expect(
    calls
      .filter((c) => c.url.pathname.endsWith('/tags/'))
      .map((c) => c.body.name)
      .sort(),
  ).toEqual(['fern', 'fjord']);
  await db.annotations.update(article.id, { note: 'Revised' });
  await readwiseTick();
  await readwiseTick();
  expect(calls.filter((c) => c.method === 'PATCH').map((c) => [c.url.pathname, c.body.note])).toEqual([
    ['/api/v2/highlights/34/', 'Revised'],
  ]);
  expect(calls.filter((c) => c.url.pathname === '/api/v2/highlights/')).toHaveLength(1);
  await expect(sendToReadwise('private')).rejects.toThrow(/private/i);
}, 15000);
it('L-22 imports paginated Readwise and Kindle highlights incrementally and never echoes imported records', async () => {
  await connectReadwise(token);
  await configureReadwise({ importHighlights: true, sendHighlights: true });
  await readwiseTick(true);
  const rows = await db.annotations.toArray();
  expect(rows).toHaveLength(2);
  expect(rows.find((r) => r.book === 'A Book')).toMatchObject({
    source: 'Readwise',
    tags: ['new'],
    note: 'Original',
    location: '1',
  });
  expect(calls.some((c) => c.url.searchParams.get('pageCursor') === 'two')).toBe(true);
  phase = 1;
  await readwiseTick(true);
  expect(calls.at(-1)?.url.searchParams.has('updatedAfter')).toBe(true);
  expect((await db.annotations.toArray()).find((r) => r.title === 'Field')?.note).toBe('Updated');
  expect(await db.annotations.count()).toBe(2);
  expect(calls.every((c) => c.method === 'GET')).toBe(true);
}, 15000);
it('L-23 explicit Reader saves send only the chosen page fields and automatic Read later is opt-in', async () => {
  await connectReadwise(token);
  await configureReadwise({ saveReader: true });
  await db.annotations.put({ ...article, later: true, snapshot: 'never-send' });
  await readwiseTick();
  expect(calls).toHaveLength(1);
  await saveToReader(article.id);
  expect(calls[1]?.body).toEqual({
    title: article.title,
    url: 'https://example.test/trees',
    tags: ['fern'],
    notes: 'Check leaves',
    saved_using: 'Gari',
  });
  await configureReadwise({ autoLater: true });
  await db.annotations.put({ ...article, id: 'auto', url: 'https://example.test/new', later: true });
  await readwiseTick();
  await readwiseTick();
  expect(calls.filter((c) => c.url.pathname === '/api/v3/save/')).toHaveLength(2);
}, 15000);
it('L-24 joins Reader children to documents and excludes feed unless selected', async () => {
  await connectReadwise(token);
  await configureReadwise({ importReader: true, locations: ['later'] });
  await readwiseTick(true);
  const rows = await db.annotations.toArray();
  expect(rows).toHaveLength(2);
  const parent = rows.find((row) => !row.anchor);
  expect(parent).toMatchObject({ source: 'Reader', later: true, note: 'Doc note', tags: ['nature'] });
  expect(rows.find((row) => row.anchor)).toMatchObject({
    parentId: parent?.id,
    note: 'Reader note',
    anchor: { quote: { exact: 'Reader passage' } },
  });
  expect(calls[1]?.url.searchParams.get('location')).toBe('later');
  await configureReadwise({ locations: ['feed'] });
  await readwiseTick(true);
  expect(await db.annotations.count()).toBe(3);
}, 15000);
it('L-25 queue survives a restart, respects Retry-After, redacts offline errors and cancels disabled work', async () => {
  await connectReadwise(token);
  await configureReadwise({ saveReader: true });
  await db.annotations.put(article);
  rateLimit = 1;
  await saveToReader(article.id);
  const first = await readwiseStatus();
  expect(first.pending).toBe(1);
  expect(first.retryAt).toBeGreaterThan(Date.now() + 8000);
  await readwiseTick(true);
  expect(calls).toHaveLength(2);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(first.retryAt + 10);
  offline = true;
  await readwiseTick();
  const second = await readwiseStatus();
  expect(second.pending).toBe(1);
  expect(JSON.stringify(second)).not.toContain(token);
  vi.setSystemTime(second.retryAt + 20);
  offline = false;
  vi.resetModules();
  const restarted = await import('../lib/readwise');
  await restarted.readwiseTick();
  expect((await restarted.readwiseStatus()).pending).toBe(0);
  expect(calls.filter((c) => c.url.pathname === '/api/v3/save/')).toHaveLength(2);
  await db.annotations.put({ ...article, id: 'retry', url: 'https://example.test/other' });
  offline = true;
  await saveToReader('retry');
  await configureReadwise({ saveReader: false });
  vi.advanceTimersByTime(120000);
  offline = false;
  await readwiseTick(true);
  expect((await readwiseStatus()).pending).toBe(0);
  expect(calls.filter((c) => c.url.pathname === '/api/v3/save/')).toHaveLength(2);
  vi.useRealTimers();
}, 15000);

it('recovers a lost create acknowledgement by matching only the exact outbound highlight URL in the returned book', async () => {
  await connectReadwise(token);
  await configureReadwise({ sendHighlights: true });
  await db.annotations.put(article);
  duplicate = true;
  await sendToReadwise('item');
  expect((await readwiseStatus()).pending).toBe(0);
  expect(calls.filter((c) => c.url.pathname === '/api/v2/highlights/')).toHaveLength(1);
  expect(calls.some((c) => c.url.searchParams.get('ids') === '22')).toBe(true);
  expect(calls.find((c) => c.method === 'PATCH')?.url.pathname).toBe('/api/v2/highlights/34/');
}, 15000);

it('does not import duplicates over local notes and keeps queued private items off the wire', async () => {
  await connectReadwise(token);
  await db.annotations.put(article);
  await configureReadwise({ sendHighlights: true, importHighlights: true });
  await readwiseTick(true);
  expect(await db.annotations.count()).toBe(2);
  expect((await db.annotations.get('item'))?.note).toBe('Check leaves');
  await configureReadwise({ saveReader: true, importHighlights: false });
  offline = true;
  await saveToReader('item');
  expect((await readwiseStatus()).pending).toBe(1);
  await db.annotations.update('item', { private: true });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.advanceTimersByTime(60000);
  offline = false;
  await readwiseTick();
  expect((await readwiseStatus()).pending).toBe(0);
  expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  vi.useRealTimers();
}, 15000);
