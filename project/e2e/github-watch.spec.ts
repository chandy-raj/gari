// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import { chromium, expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { cp, readFile, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { back, openSettings } from './v2-navigation';

const day = 86400000;
type Desk = { library: Page; calls: string[]; connect: () => Promise<void>; advance: () => void };
const test = base.extend<{ desk: Desk }>({
  desk: async ({ deviceScaleFactor }, use, info) => {
    // Mock origins are granted only to this disposable extension copy.
    const folder = info.outputPath('mock-hosts');
    await cp(resolve('.output/chrome-mv3'), folder, { recursive: true });
    const file = join(folder, 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    expect(manifest.host_permissions ?? []).toEqual([]);
    manifest.host_permissions = ['https://api.github.com/*', 'https://example.org/*'];
    await writeFile(file, JSON.stringify(manifest));
    // The usual guard bans page checks by design. This isolated proxy rejects every
    // connection, including speculative navigation preconnects. Fulfil only exact fixtures below.
    const sink = createServer((socket) => socket.destroy());
    sink.listen(0, '127.0.0.1');
    await once(sink, 'listening');
    const address = sink.address();
    if (!address || typeof address === 'string') throw Error('Missing proxy address.');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      deviceScaleFactor,
      proxy: { server: 'http://127.0.0.1:' + address.port },
      args: [
        '--disable-extensions-except=' + folder,
        '--load-extension=' + folder,
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        '--no-first-run',
        '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1',
      ],
    });
    const token = randomBytes(32).toString('hex');
    const calls: string[] = [];
    const unsafe: string[] = [];
    let changed = false;
    const repo = (id: number, name: string) => ({
      starred_at: '2026-01-02T16:00:00Z',
      repo: {
        id,
        full_name: 'garden/' + name,
        language: 'Rust',
        topics: ['ecology', 'plants'],
        description: 'A guide to ' + name + '.',
        private: false,
      },
    });
    const watch = info.title.startsWith('L-29');
    try {
      await context.route(/^https?:/, (route) => {
        const request = route.request(),
          url = new URL(request.url()),
          headers = request.headers();
        if (headers.cookie || headers.referer || request.method() !== 'GET')
          unsafe.push('unexpected request metadata');
        calls.push(url.pathname);
        if (url.origin === 'https://api.github.com') {
          if (headers.authorization !== 'Bearer ' + token) return route.fulfill({ status: 401 });
          if (url.pathname === '/user/starred') {
            const first = repo(10, 'trees'),
              next = repo(11, 'ferns');
            return route.fulfill({ json: watch ? [first, next] : changed ? [next, first, next] : [first] });
          }
          if (url.pathname.endsWith('/readme'))
            return route.fulfill({
              body: '# Notes\n\n![Tracking](https://third-party.invalid/photo)\n\nA practical **field guide** to habitats.',
            });
          if (url.pathname === '/repos/garden/trees/releases/latest')
            return route.fulfill({ json: { tag_name: changed ? 'v2' : 'v1' } });
        }
        if (
          url.origin === 'https://example.org' &&
          ['/restore', '/keep'].includes(url.pathname) &&
          !headers.authorization
        )
          return route.fulfill({
            contentType: 'text/html',
            body: '<main><p>Moss stores water between its leaves.</p><form>Private field</form></main>',
          });
        unsafe.push('unrequested path');
        return route.abort();
      });
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const library = await context.newPage();
      await library.goto(new URL('/library.html', worker.url()).href);
      const connect = async () => {
        await openSettings(library, 'Integrations');
        const input = library.getByLabel('GitHub token');
        if (!(await input.isVisible())) await library.getByText('Sources', { exact: true }).click();
        await input.fill(token);
        await library.getByRole('button', { name: 'Connect GitHub stars' }).click();
        await expect(library.getByRole('button', { name: 'Remove source', exact: true })).toBeVisible();
        await back(library);
        await library.getByRole('button', { name: 'All saves', exact: true }).click();
      };
      await use({
        library,
        calls,
        connect,
        advance: () => {
          changed = true;
        },
      });
    } finally {
      await context.close();
      await rm(folder, { recursive: true, force: true });
      await new Promise<void>((resolve) => sink.close(() => resolve()));
      expect(unsafe).toEqual([]);
    }
  },
});

// Check the real extension-created cadence. Accelerate the worker clock and reschedule
// the Chrome alarm's next fire only. Chrome still dispatches the production onAlarm handler.
async function alarm(context: BrowserContext, name: 'readwise-sync' | 'weekly-links', days: number) {
  const worker = context.serviceWorkers()[0]!;
  const period = await worker.evaluate(
    async ({ name, days, day }) => {
      const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
      const existing = await api.alarms.get(name);
      if (!existing?.periodInMinutes) throw Error('Missing scheduled alarm ' + name);
      const real = () => Math.floor(performance.timeOrigin + performance.now());
      Date.now = () => real() + day * days;
      await new Promise<void>((resolve) => {
        const fired = (event: { name: string }) => {
          if (event.name === name) {
            api.alarms.onAlarm.removeListener(fired);
            resolve();
          }
        };
        api.alarms.onAlarm.addListener(fired);
        void api.alarms.create(name, { when: real() + 150, periodInMinutes: existing.periodInMinutes });
      });
      await navigator.locks.request('gari:github-stars', () => {});
      return existing.periodInMinutes;
    },
    { name, days, day },
  );
  expect(period).toBe(name === 'weekly-links' ? 10080 : 1);
}
async function all(page: Page) {
  await back(page);
  await page.reload();
  await page.getByRole('button', { name: 'All saves', exact: true }).click();
}
async function capture(library: Page, slug: string) {
  const page = await library.context().newPage();
  const url = 'https://example.org/' + slug;
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><title>' +
        slug +
        '</title><main style="margin:12%;font:22px Georgia"><p>Moss holds water between its leaves.</p></main>',
    }),
  );
  await page.goto(url);
  await expect(page.locator('[data-gari]')).toBeAttached();
  await page.locator('p').selectText();
  await page.getByRole('button', { name: 'Green', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.close();
}
const card = (page: Page, title: string) =>
  page.locator('article').filter({ has: page.getByRole('link', { name: title, exact: true }) });
async function remove(page: Page, erase: boolean) {
  await openSettings(page, 'Integrations');
  const button = page.getByRole('button', { name: 'Remove source', exact: true });
  if (!(await button.isVisible())) await page.getByText('Sources', { exact: true }).click();
  await button.click();
  if (erase) page.once('dialog', (dialog) => void dialog.accept());
  await page
    .getByRole('button', { name: erase ? 'Remove and delete items' : 'Remove and keep items' })
    .click();
  await expect(page.getByLabel('GitHub token')).toBeVisible();
}
test('L-28 mocked stars sync on the second scheduled day, preserve notes, deduplicate and honor both removal choices', async ({
  desk,
}) => {
  const { library: page, calls } = desk;
  await capture(page, 'unrelated');
  expect(calls).toEqual([]);
  await desk.connect();
  const tree = card(page, 'garden/trees');
  for (const value of [
    '#Rust',
    '#ecology',
    '#plants',
    'A guide to trees.',
    'A practical field guide to habitats.',
  ])
    await expect(tree).toContainText(value);
  await cardAction(tree, 'Note');
  await tree.getByRole('textbox', { name: 'Note' }).fill('My edited field notes');
  await expect(tree.getByRole('status').first()).toHaveText('Saved');
  await tree.getByRole('button', { name: 'Done', exact: true }).click();
  desk.advance();
  await alarm(page.context(), 'readwise-sync', 0);
  expect(calls).toEqual(['/user/starred', '/repos/garden/trees/readme']);
  await alarm(page.context(), 'readwise-sync', 1);
  await expect.poll(() => calls.length).toBe(4);
  await all(page);
  await expect(page.locator('article')).toHaveCount(3);
  await expect(tree).toContainText('My edited field notes');
  await expect(card(page, 'garden/ferns')).toContainText('#Rust');
  expect(calls).toEqual([
    '/user/starred',
    '/repos/garden/trees/readme',
    '/user/starred',
    '/repos/garden/ferns/readme',
  ]);
  await remove(page, false);
  await alarm(page.context(), 'readwise-sync', 2);
  expect(calls).toHaveLength(4);
  await all(page);
  await expect(page.locator('article')).toHaveCount(3);
  await desk.connect();
  await expect(page.locator('article')).toHaveCount(3);
  await expect(tree).toContainText('My edited field notes');
  await remove(page, true);
  await all(page);
  await expect(page.locator('article')).toHaveCount(1);
  await expect(card(page, 'unrelated')).toBeVisible();
});
test('L-29 weekly alarm checks watched URLs only, exposes diff, keeps one original, re-anchors another and detects a later release', async ({
  desk,
}) => {
  const { library: page, calls } = desk;
  for (const title of ['restore', 'keep', 'ignored']) await capture(page, title);
  await desk.connect();
  const names = ['restore', 'keep', 'garden/trees'];
  for (const name of names) {
    const target = card(page, name);
    await cardAction(target, 'Note');
    const toggle = target.getByRole('checkbox', { name: /Watch .*weekly/ });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(target.getByRole('status').first()).toHaveText('Saved');
    await target.getByRole('button', { name: 'Done', exact: true }).click();
  }
  const release = '/repos/garden/trees/releases/latest';
  expect(calls).toEqual(['/user/starred', '/repos/garden/trees/readme', '/repos/garden/ferns/readme']);
  await alarm(page.context(), 'weekly-links', 7);
  await expect.poll(() => calls.at(-1)).toBe(release);
  const show = async () => {
    await page.reload();
    await openSettings(page, 'Integrations');
    await page.getByText('Weekly digest', { exact: true }).click();
    return page
      .locator('details')
      .filter({ has: page.getByText('Weekly digest', { exact: true }) })
      .last();
  };
  const digest = await show();
  await expect(digest.getByText('Highlight no longer matches', { exact: true })).toHaveCount(2);
  await expect(digest.locator('del')).toHaveText(['holds', 'holds']);
  await expect(digest.locator('ins')).toHaveText(['stores', 'stores']);
  await expect(digest).not.toContainText(/Private field|v1|ignored/);
  for (const [name, choice] of [
    ['keep', 'Keep old copy'],
    ['restore', 'Re-anchor'],
  ] as const) {
    const item = digest.locator('section').filter({ has: page.getByRole('link', { name, exact: true }) });
    await item.getByRole('button', { name: choice, exact: true }).click();
    await expect(item).toHaveCount(0);
  }
  await all(page);
  await expect(card(page, 'restore').locator('blockquote')).toContainText('Moss stores water');
  await expect(card(page, 'keep').locator('blockquote')).toContainText('Moss holds water');
  await expect(card(page, 'ignored').locator('blockquote')).toContainText('Moss holds water');
  desk.advance();
  await alarm(page.context(), 'weekly-links', 14);
  await expect.poll(() => calls.filter((c) => c === release).length).toBe(2);
  await show();
  await expect(digest).toContainText('v1 → v2');
  await expect(digest.getByText('Highlight no longer matches', { exact: true })).toHaveCount(0);
  expect(calls.filter((p) => p.startsWith('/repos/') && !p.endsWith('/readme'))).toEqual([
    release,
    release,
  ]);
  expect(calls.filter((p) => !p.startsWith('/repos/') && p !== '/user/starred').sort()).toEqual([
    '/keep',
    '/keep',
    '/restore',
    '/restore',
  ]);
});
