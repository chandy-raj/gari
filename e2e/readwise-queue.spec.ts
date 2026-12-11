// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {
  chromium,
  expect,
  test as base,
  type BrowserContext,
  type Page,
  type Route,
} from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { networkGuard } from './network-guard';
import { openSettings, pick } from './v2-navigation';
import type { Annotation } from '../lib/model';

// https://readwise.io/api_deets and https://readwise.io/reader_api describe these fixtures.
// Only the disposable manifest grants the mock origin. No provider account, debug API,
// browser permission impersonation or direct injection of settings or annotations.
type Call = { path: string; query: URLSearchParams; method: string; body: Record<string, unknown> };
type Respond = (route: Route, call: Call) => Promise<void>;
type Session = {
  library: Page;
  history: Call[];
  restart: () => Promise<Page>;
  respond: (handler: Respond) => void;
  exported: () => Promise<Annotation[]>;
};
const test = base.extend<{ session: Session }>({
  session: async ({ deviceScaleFactor }, use, info) => {
    const folder = info.outputPath('extension');
    const profile = info.outputPath('profile');
    await cp(resolve(process.env.GARI_READWISE_BUILD ?? '.output/chrome-mv3'), folder, { recursive: true });
    const manifestFile = join(folder, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
    expect(manifest.host_permissions ?? []).toEqual([]);
    expect(manifest.optional_host_permissions).toContain('https://*/*');
    manifest.host_permissions = ['https://readwise.io/*'];
    await writeFile(manifestFile, JSON.stringify(manifest));
    const guard = await networkGuard();
    const token = randomBytes(32).toString('hex');
    let context: BrowserContext | undefined;
    const history: Call[] = [];
    const violations: string[] = [];
    let handler: Respond = (route) => route.fulfill({ status: 404 });
    const start = async () => {
      context = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: true,
        deviceScaleFactor,
        proxy: guard.proxy,
        args: [
          '--disable-extensions-except=' + folder,
          '--load-extension=' + folder,
          '--no-first-run',
          '--disable-sync',
          '--disable-background-networking',
          '--disable-component-update',
          '--host-resolver-rules=MAP readwise.io ~NOTFOUND',
        ],
      });
      guard.observe(context);
      context.on('console', (msg) => {
        if (msg.text().includes(token)) violations.push('credential in console');
      });
      await context.route('https://readwise.io/**', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const headers = request.headers();
        if (
          headers.cookie ||
          headers.referer ||
          request.url().includes(token) ||
          request.postData()?.includes(token)
        )
          violations.push('unsafe request fields');
        if (headers.authorization !== 'Token ' + token) return route.fulfill({ status: 401 });
        if (url.pathname === '/api/v2/auth/') return route.fulfill({ status: 204 });
        const call = {
          path: url.pathname,
          query: url.searchParams,
          method: request.method(),
          body: request.postDataJSON() ?? {},
        };
        history.push(call);
        return handler(route, call);
      });
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const library = await context.newPage();
      await library.goto(new URL('/library.html', worker.url()).href);
      await openSettings(library, 'Integrations');
      await library.getByText('Readwise and Reader', { exact: true }).click();
      return library;
    };
    try {
      let page = await start();
      const panel = controls(page);
      const field = panel.getByLabel('Readwise access token');
      await field.fill('invalid');
      await panel.getByRole('button', { name: 'Connect Readwise' }).click();
      await expect(panel.getByRole('status')).toContainText('rejected the token');
      await expect(field).toHaveValue('');
      await field.fill(token);
      await panel.getByRole('button', { name: 'Connect Readwise' }).click();
      await expect(panel.getByRole('button', { name: 'Disconnect' })).toBeVisible();
      await expect(panel.getByRole('checkbox')).toHaveCount(4);
      await expect(panel.locator('input:checked')).toHaveCount(0);
      expect(history).toHaveLength(0);
      await use({
        get library() {
          return page;
        },
        history,
        respond(fn) {
          handler = fn;
        },
        async restart() {
          await context!.close();
          page = await start();
          await expect(controls(page).getByRole('button', { name: 'Disconnect' })).toBeVisible();
          return page;
        },
        async exported() {
          await openSettings(page, 'Import & export');
          await page.getByLabel('Export format').selectOption('json');
          const ready = page.waitForEvent('download');
          await page.getByRole('button', { name: 'Export', exact: true }).click();
          const data = await readFile(await (await ready).path(), 'utf8');
          expect(data.includes(token)).toBe(false);
          await openSettings(page, 'Integrations');
          return JSON.parse(data).items.map((item: Record<string, Annotation>) => item['urn:gari:record']);
        },
      });
    } finally {
      await context?.close();
      await rm(profile, { recursive: true, force: true });
      await rm(folder, { recursive: true, force: true });
      await guard.close();
      expect(violations).toEqual([]);
    }
  },
});
const controls = (page: Page) =>
  page
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: /^Readwise and Reader$/ }) })
    .last();
async function toggle(page: Page, name: string, check = true) {
  const panel = controls(page);
  await panel.getByRole('checkbox', { name, exact: true }).setChecked(check);
  await expect(panel.getByRole('button', { name: 'Disconnect' })).toBeEnabled();
}
async function sync(page: Page, status: RegExp) {
  const panel = controls(page);
  await panel.getByRole('button', { name: /^(Retry|Sync now)$/ }).click();
  await expect(panel.getByRole('button', { name: 'Disconnect' })).toBeEnabled({ timeout: 30000 });
  await expect(panel.getByRole('status')).toHaveText(status);
}
async function article(library: Page, slug = 'field') {
  const page = await library.context().newPage();
  const url = 'https://example.org/' + slug;
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Forest maps</title><main style="font:22px/1.6 Georgia;margin:12%"><p>Leaves turn in the autumn.</p><p>Moss retains moisture.</p></main>',
    }),
  );
  await page.goto(url);
  await expect(page.locator('[data-gari]')).toBeAttached();
  return page;
}
async function highlight(page: Page, index = 0) {
  await page.locator('p').nth(index).selectText();
  await page.getByRole('button', { name: 'Green', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}
async function edit(page: Page, note: string, tag?: string) {
  const card = page
    .locator('article')
    .filter({ has: page.locator('blockquote').filter({ hasText: 'Leaves turn in the autumn.' }) });
  await cardAction(card, 'Note');
  await card.getByRole('textbox', { name: 'Note', exact: true }).fill(note);
  await expect(card.getByRole('status').first()).toHaveText('Saved');
  if (tag) {
    await pick(card.getByRole('combobox', { name: 'Tags', exact: true }), tag);
    await pick(card.getByRole('combobox', { name: 'Collection', exact: true }), 'Field');
    await expect(card.getByRole('status').first()).toHaveText('Saved');
  }
  await card.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(card.locator('.note')).toHaveText(note);
}
const paged = (results: unknown[], nextPageCursor: string | null = null) => ({
  count: results.length,
  results,
  nextPageCursor,
});

test('L-21 creates one filtered Readwise highlight with note, tags and color, then edits the same remote ID after restart', async ({
  session,
}) => {
  const page = session.library;
  await toggle(page, 'Send highlights to Readwise');
  for (const [name, value] of [
    ['All collections', 'Field'],
    ['All tags', 'botany'],
  ] as const) {
    const input = controls(page).getByPlaceholder(name);
    await input.fill(value);
    await input.blur();
    await expect(controls(page).getByRole('button', { name: 'Disconnect' })).toBeEnabled();
  }
  const reader = await article(page);
  await highlight(reader);
  await highlight(reader, 1);
  const editor = await page.context().newPage();
  await editor.goto(new URL('/library.html', page.url()).href);
  await expect(editor.locator('article')).toHaveCount(2);
  await edit(editor, 'Initial note', 'botany');
  const saved = new Map<number, Record<string, unknown>>();
  const tags: string[] = [];
  session.respond(async (route, c) => {
    if (c.path === '/api/v2/highlights/' && c.method === 'POST') {
      const incoming = c.body.highlights as Record<string, unknown>[];
      for (const item of incoming) saved.set(80 + saved.size, item);
      return route.fulfill({ json: [{ id: 42, modified_highlights: [80] }] });
    }
    if (c.path === '/api/v2/highlights/80/tags/' && c.method === 'POST') {
      tags.push(String(c.body.name));
      return route.fulfill({ json: { id: tags.length, name: c.body.name } });
    }
    if (c.path === '/api/v2/highlights/80/' && c.method === 'PATCH') {
      saved.set(80, { ...saved.get(80), ...c.body });
      return route.fulfill({ json: { id: 80, ...c.body } });
    }
    return route.fulfill({ status: 404 });
  });
  await sync(page, /1 sent · 0 received$/);
  expect(saved.get(80)).toMatchObject({
    source_url: reader.url(),
    title: 'Forest maps',
    text: 'Leaves turn in the autumn.',
    note: 'Initial note',
  });
  expect(tags).toEqual(['botany', 'moss']);
  const fresh = await session.restart();
  const second = await fresh.context().newPage();
  await second.goto(new URL('/library.html', fresh.url()).href);
  await edit(second, 'Edited in Gari');
  await sync(fresh, /2 sent · 0 received$/);
  await sync(fresh, /2 sent · 0 received$/);
  expect(saved.size).toBe(1);
  expect(saved.get(80)?.note).toBe('Edited in Gari');
  expect(session.history.map((c) => c.method)).toEqual(['POST', 'POST', 'POST', 'PATCH']);
});
test('L-22 imports paginated Readwise articles and Kindle highlights, then resumes incremental changes after a browser restart without echo', async ({
  session,
}) => {
  const page = session.library;
  await toggle(page, 'Send highlights to Readwise');
  await toggle(page, 'Import Readwise highlights');
  session.respond(async (route, c) => {
    if (c.path !== '/api/v2/export/' || c.method !== 'GET') return route.fulfill({ status: 404 });
    const changed = c.query.has('updatedAfter');
    const book = changed || !!c.query.get('pageCursor');
    return route.fulfill({
      json: paged(
        [
          {
            user_book_id: book ? 9 : 10,
            category: book ? 'books' : 'articles',
            source: book ? 'kindle' : 'web',
            source_url: book ? null : 'https://example.org/story',
            title: book ? 'Tree book' : 'Spring story',
            author: 'A. Writer',
            book_tags: [{ name: 'Trees' }],
            highlights: [
              {
                id: book ? 30 : 40,
                text: book ? 'Kindle quote' : 'Article quote',
                location: 123,
                note: changed ? 'Updated remotely' : 'First note',
                tags: [{ name: 'Study' }],
              },
            ],
          },
        ],
        book ? null : 'book-page',
      ),
    });
  });
  await sync(page, /0 sent · 2 received$/);
  expect(session.history.map((c) => c.query.get('pageCursor'))).toEqual([null, 'book-page']);
  const original = await session.exported();
  expect(original).toHaveLength(2);
  expect(original.find((r) => r.book)).toMatchObject({
    book: 'Tree book',
    location: '123',
    note: 'First note',
    tags: ['Trees', 'Study'],
    anchor: { quote: { exact: 'Kindle quote' } },
  });
  expect(original.find((r) => !r.book)).toMatchObject({
    title: 'Spring story',
    note: 'First note',
    url: 'https://example.org/story',
    anchor: { quote: { exact: 'Article quote' } },
  });
  const fresh = await session.restart();
  await sync(fresh, /0 sent · 3 received$/);
  await sync(fresh, /0 sent · 3 received$/);
  const repeated = await session.exported();
  expect(repeated.map((r) => r.id).sort()).toEqual(original.map((r) => r.id).sort());
  expect(repeated.find((r) => r.book)?.note).toBe('Updated remotely');
  expect(
    session.history.slice(2).map((c) => [c.method, c.query.has('updatedAfter'), c.query.has('pageCursor')]),
  ).toEqual([
    ['GET', true, false],
    ['GET', true, false],
  ]);
});
test('Partial L-20 and L-23 pre-granted mock origin, encrypted settings, exported data and opt-in Read later automation', async ({
  session,
}) => {
  const page = session.library;
  const encryptedSettings = () =>
    page.evaluate(async () => {
      const vault = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('Gari vault');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const entries = await new Promise<Record<string, unknown>[]>((resolve, reject) => {
          const query = vault.transaction('settings').objectStore('settings').getAll();
          query.onsuccess = () => resolve(query.result);
          query.onerror = () => reject(query.error);
        });
        return entries.map((entry) => ({
          keys: Object.keys(entry).sort(),
          encrypted:
            entry.box instanceof ArrayBuffer &&
            entry.box.byteLength > 16 &&
            entry.iv instanceof Uint8Array &&
            entry.iv.byteLength === 12,
        }));
      } finally {
        vault.close();
      }
    });
  const before = await encryptedSettings();
  expect(before.length).toBeGreaterThan(0);
  expect(before.every((entry) => entry.encrypted && entry.keys.join(',') === 'box,id,iv')).toBe(true);
  await toggle(page, 'Save pages to Reader');
  const saveLater = async (slug: string) => {
    const source = await article(page, slug);
    await source.keyboard.press('Alt+l');
    await expect(source.getByText('Added to Later')).toBeVisible();
    return source.url();
  };
  await saveLater('before');
  await sync(page, /0 sent · 0 received$/);
  await toggle(page, 'Also send new Read later items');
  const url = await saveLater('chosen');
  const editor = await page.context().newPage();
  await editor.goto(new URL('/library.html', page.url()).href);
  await editor.getByRole('button', { name: 'Read later', exact: true }).click();
  const card = editor.locator('article').filter({ has: editor.locator('a.source[href="' + url + '"]') });
  await cardAction(card, 'Note');
  await card.getByRole('textbox', { name: 'Note' }).fill('Read before class');
  await pick(card.getByRole('combobox', { name: 'Tags' }), 'course');
  await expect(card.getByRole('status').first()).toHaveText('Saved');
  await card.getByRole('button', { name: 'Done' }).click();
  session.respond((route) =>
    route.fulfill({
      status: 201,
      json: { id: 'reader-page', url: 'https://read.readwise.io/new/read/reader-page' },
    }),
  );
  await sync(page, /1 sent · 0 received$/);
  await toggle(page, 'Also send new Read later items', false);
  await saveLater('after');
  await sync(page, /1 sent · 0 received$/);
  expect(session.history.map((c) => [c.path, c.method, c.body])).toEqual([
    [
      '/api/v3/save/',
      'POST',
      { url, title: 'Forest maps', notes: 'Read before class', tags: ['course'], saved_using: 'Gari' },
    ],
  ]);
  expect(await session.exported()).toHaveLength(3);
  await controls(page).getByRole('button', { name: 'Disconnect' }).click();
  await expect(controls(page).getByLabel('Readwise access token')).toBeVisible();
  expect((await encryptedSettings()).length).toBe(before.length - 1);
  await page.reload();
  await openSettings(page, 'Integrations');
  await page.getByText('Readwise and Reader', { exact: true }).click();
  await expect(controls(page).getByLabel('Readwise access token')).toBeVisible();
});
test('L-24 joins paginated Reader highlights with each permitted location, with Feed excluded until selected', async ({
  session,
}) => {
  const page = session.library;
  await toggle(page, 'Import Reader documents and highlights');
  const groups = ['Inbox', 'Later', 'Shortlist', 'Archive', 'Feed'];
  const locations = ['new', 'later', 'shortlist', 'archive', 'feed'];
  await expect(controls(page).getByRole('checkbox', { name: 'Feed', exact: true })).not.toBeChecked();
  for (const group of groups.slice(1, 4)) await toggle(page, group, false);
  session.respond(async (route, c) => {
    if (c.path !== '/api/v3/list/' || c.method !== 'GET') return route.fulfill({ status: 404 });
    const location = c.query.get('location');
    const child = {
      id: 'passage-' + location,
      category: 'highlight',
      parent_id: 'parent-' + location,
      content: 'A passage for ' + location,
      notes: 'Annotated',
      highlight_offset: 7,
    };
    const parent = {
      id: child.parent_id,
      title: 'Book ' + location,
      category: 'article',
      source_url: 'https://example.org/' + location,
      location,
      notes: 'Parent note',
      tags: { field: { name: 'field' } },
    };
    const cursor = c.query.get('pageCursor');
    return route.fulfill({
      json:
        cursor === location + '-more' ? paged([parent, parent]) : paged([child, child], location + '-more'),
    });
  });
  for (let i = 0; i < groups.length; i++) {
    if (i > 0) {
      await toggle(page, groups[i - 1]!, false);
      if (i === 4) expect(session.history.some((c) => c.query.get('location') === 'feed')).toBe(false);
      await toggle(page, groups[i]!, true);
    }
    await sync(page, new RegExp('0 sent · ' + (2 * i + 2) + ' received$'));
  }
  const imported = await session.exported();
  expect(imported).toHaveLength(10);
  expect(session.history.map((c) => [c.query.get('location'), c.query.get('pageCursor')])).toEqual(
    locations.flatMap((name) => [
      [name, null],
      [name, name + '-more'],
    ]),
  );
  for (const name of locations) {
    const id = 'reader-parent-' + name;
    expect(imported.find((r) => r.id === id)).toMatchObject({
      location: name,
      tags: ['field'],
      note: 'Parent note',
    });
    expect(imported.find((r) => r.parentId === id)).toMatchObject({
      anchor: { quote: { exact: 'A passage for ' + name }, position: { start: 7 } },
      note: 'Annotated',
    });
  }
});
test('L-25 waits out 429 and offline failures across browser restarts in both directions and reconciles all queued work', async ({
  session,
}) => {
  const page = session.library;
  await toggle(page, 'Send highlights to Readwise');
  await toggle(page, 'Import Readwise highlights');
  await highlight(await article(page));
  let pulls = 0,
    posts = 0;
  const accepted = new Set<string>();
  const rateLimited = (route: Route) =>
    route.fulfill({
      status: 429,
      headers: { 'Retry-After': '120' },
      json: { detail: 'Too many requests' },
    });
  session.respond(async (route, c) => {
    if (c.path === '/api/v2/export/') {
      if (++pulls === 1) return rateLimited(route);
      if (pulls === 2) return route.abort('internetdisconnected');
      return route.fulfill({
        json: paged([
          {
            user_book_id: 10,
            category: 'articles',
            source_url: 'https://example.org/other',
            title: 'Other story',
            highlights: [{ id: 99, text: 'An imported passage' }],
          },
        ]),
      });
    }
    if (c.path === '/api/v2/highlights/') {
      if (++posts === 1) return rateLimited(route);
      if (posts === 2) return route.abort('internetdisconnected');
      const key = (c.body.highlights as { highlight_url: string }[])[0]!.highlight_url;
      accepted.add(key);
      return route.fulfill({ json: [{ id: 5, modified_highlights: [35] }] });
    }
    if (c.path === '/api/v2/highlights/35/tags/')
      return route.fulfill({ json: { id: 7, name: c.body.name } });
    return route.fulfill({ status: 404 });
  });
  const start = Date.now();
  await sync(page, /0 sent · 0 received · 2 queued · Readwise asked us to wait.+Retry after/);
  const inbound = await session.restart();
  await sync(inbound, /2 queued · Readwise asked us to wait/);
  expect(pulls).toBe(1);
  await inbound.clock.setFixedTime(start + 180000);
  await sync(inbound, /2 queued · Unable to sync/);
  await inbound.clock.setFixedTime(start + 200000);
  await sync(inbound, /0 sent · 1 received · 1 queued · Readwise asked us to wait/);
  expect(posts).toBe(1);
  const outbound = await session.restart();
  await sync(outbound, /1 queued · Readwise asked us to wait/);
  expect(posts).toBe(1);
  await outbound.clock.setFixedTime(start + 380000);
  await sync(outbound, /queued · Unable to sync/);
  await outbound.clock.setFixedTime(start + 400000);
  await sync(outbound, /1 sent · 1 received$/);
  expect(posts).toBe(3);
  expect(accepted.size).toBe(1);
  const keys = session.history
    .filter((c) => c.path === '/api/v2/highlights/')
    .map((c) => (c.body.highlights as { highlight_url: string }[])[0]!.highlight_url);
  expect(new Set(keys)).toEqual(accepted);
  const records = await session.exported();
  expect(records.map((r) => r.anchor?.quote.exact).sort()).toEqual([
    'An imported passage',
    'Leaves turn in the autumn.',
  ]);
  expect(new Set(records.map((r) => r.id)).size).toBe(2);
});
