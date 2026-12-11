// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {openSettings,back} from './v2-navigation';
import { chromium } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { resolve, join } from 'node:path';
import { cp, readFile, writeFile, rm } from 'node:fs/promises';
import { test, expect } from './fixture';

test.use({
  extension: async ({ deviceScaleFactor }, use, info) => {
    // Headless Chromium cannot accept the browser-owned optional-host dialog.
    // Exercise the real UI and worker with only the mock API origin granted on a disposable copy.
    const folder = info.outputPath('pregranted-profile');
    await cp(resolve(process.env.GARI_READWISE_BUILD ?? '.output/chrome-mv3'), folder, { recursive: true });
    const file = join(folder, 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    expect(manifest.host_permissions ?? []).not.toContain('https://readwise.io/*');
    expect(manifest.host_permissions ?? []).not.toContain('https://api.github.com/*');
    expect(manifest.optional_host_permissions).toContain('https://*/*');
    manifest.host_permissions = [
      info.title.includes('L-28')
        ? 'https://api.github.com/*'
        : info.title.includes('L-29')
          ? 'https://example.org/*'
          : 'https://readwise.io/*',
    ];
    await writeFile(file, JSON.stringify(manifest));
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      deviceScaleFactor,
      args: [
        '--disable-extensions-except=' + folder,
        '--load-extension=' + folder,
        '--host-resolver-rules=MAP readwise.io ~NOTFOUND,MAP api.github.com ~NOTFOUND',
      ],
    });
    try {
      await use(context);
    } finally {
      await context.close();
      await rm(folder, { recursive: true, force: true });
    }
  },
});

test('Partial L-20 and L-23 with the host pre-granted, opt in from the library, save a page in the popup and disconnect', async ({
  library,
  extension,
  article,
}, info) => {
  const credential = randomBytes(32).toString('hex');
  const calls: { path: string; body: unknown }[] = [];
  await extension.route('https://readwise.io/**', async (route) => {
    const request = route.request();
    expect(request.headers()['cookie']).toBeUndefined();
    expect(request.headers()['referer']).toBeUndefined();
    const path = new URL(request.url()).pathname;
    calls.push({ path, body: request.postDataJSON() });
    if (request.headers()['authorization'] !== 'Token ' + credential) return route.fulfill({ status: 401 });
    if (path === '/api/v2/auth/') return route.fulfill({ status: 204 });
    if (path === '/api/v3/save/')
      return route.fulfill({
        status: 201,
        json: { id: 'doc', url: 'https://read.readwise.io/new/read/doc' },
      });
    return route.fulfill({ status: 404 });
  });
  const panel = library
    .locator('details')
    .filter({ has: library.locator('summary').filter({ hasText: /^Readwise and Reader$/ }) })
    .last();
  await library.bringToFront();
  await openSettings(library,'Integrations');
  await panel.locator('summary').first().click();
  expect(calls).toHaveLength(0);
  const field = panel.getByLabel('Readwise access token');
  await field.fill('wrong');
  await panel.getByRole('button', { name: 'Connect Readwise' }).click();
  await expect(panel.getByRole('status')).toContainText('rejected the token');
  await expect(field).toHaveValue('');
  await field.fill(credential);
  await panel.getByRole('button', { name: 'Connect Readwise' }).click();
  await expect(panel.getByRole('button', { name: 'Disconnect' })).toBeVisible();
  for (const toggle of await panel.getByRole('checkbox').all()) await expect(toggle).not.toBeChecked();
  await panel.getByRole('checkbox', { name: 'Save pages to Reader' }).check();
  await expect(panel.getByLabel('Also send new Read later items')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Sync now' })).toBeEnabled();
  await panel.screenshot({ path: info.outputPath('readwise.png') });
  expect(calls).toHaveLength(2);
  const worker = extension.serviceWorkers()[0]!;
  await article.bringToFront();
  const id = await worker.evaluate(async () => {
    const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
    return (await api.tabs.query({ active: true, currentWindow: true }))[0]!.id;
  });
  const popup = await extension.newPage();
  await popup.goto(new URL('/popup.html?tab=' + id, worker.url()).href);
  await popup.getByText('Page', { exact: true }).click();
  await popup.getByRole('button', { name: 'Save to Reader' }).click();
  await expect
    .poll(() => calls.find((c) => c.path === '/api/v3/save/')?.body)
    .toMatchObject({ url: article.url(), title: 'Notes from the forest floor', tags: [], notes: '' });
  await library.bringToFront();
  await panel.getByRole('button', { name: 'Disconnect' }).click();
  await expect(field).toBeVisible();
  await library.reload();
  await openSettings(library,'Integrations');
  await library.getByText('Readwise and Reader', { exact: true }).click();
  await expect(field).toBeVisible();
  expect(calls).toHaveLength(3);
});

test('L-28 supplemental case with GitHub host pre-granted, import public stars and disconnect while keeping notes', async ({
  library,
  extension,
}, info) => {
  const credential = randomBytes(32).toString('hex');
  const calls: string[] = [];
  await extension.route('https://api.github.com/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    expect(request.headers()['authorization']).toBe('Bearer ' + credential);
    expect(request.headers()['cookie']).toBeUndefined();
    expect(request.headers()['referer']).toBeUndefined();
    calls.push(path);
    if (path === '/user/starred')
      return route.fulfill({
        json: [
          {
            starred_at: '2025-12-01T12:00:00Z',
            repo: {
              id: 9,
              full_name: 'example/trees',
              description: 'Identify local species.',
              language: 'Rust',
              topics: ['botany'],
              private: false,
            },
          },
        ],
      });
    if (path === '/repos/example/trees/readme')
      return route.fulfill({ body: '# Field guide\n\nAn illustrated guide to local trees.' });
    return route.fulfill({ status: 404 });
  });
  await openSettings(library,'Integrations');
  await library.getByText('Sources', { exact: true }).click();
  expect(calls).toHaveLength(0);
  await library.getByLabel('GitHub token').fill(credential);
  await library.getByRole('button', { name: 'Connect GitHub stars' }).click();
  await expect(library.getByRole('button',{name:'Remove source'})).toBeVisible();
  await back(library);
  await library.getByRole('button',{name:'All saves',exact:true}).click();
  await expect(library.locator('article')).toContainText('Identify local species.');
  await expect(library.locator('article')).toContainText('An illustrated guide to local trees.');
  await expect(library.locator('article')).toContainText('#botany');
  await library.locator('article').screenshot({ path: info.outputPath('star.png') });
  await openSettings(library,'Integrations');
  await library.getByRole('button', { name: 'Remove source' }).click();
  await library.getByRole('button', { name: 'Remove and keep items' }).click();
  await expect(library.getByLabel('GitHub token')).toBeVisible();
  await back(library);
  await library.reload();
  await library.getByRole('button',{name:'All saves',exact:true}).click();
  await expect(library.locator('article')).toContainText('example/trees');
  expect(calls).toEqual(['/user/starred', '/repos/example/trees/readme']);
});

test('L-29 supplemental case with host pre-granted, inspect a changed page and restore a highlight to its new text', async ({
  library,
  extension,
  article,
}, info) => {
  const calls: string[] = [];
  await extension.route('https://example.org/field', async (route) => {
    const request = route.request();
    expect(request.headers()['cookie']).toBeUndefined();
    expect(request.headers()['referer']).toBeUndefined();
    calls.push(request.url());
    return route.fulfill({
      contentType: 'text/html',
      body: '<main><h1>Notes from the forest floor</h1><p>Even in deep shade, moss stores water between its leaves.</p><p>Under a hand lens the forest turns into a series of small gardens.</p><form><p>Secret</p></form></main>',
    });
  });
  await article.bringToFront();
  await article.locator('p').first().selectText();
  await article.keyboard.press('Alt+h');
  await expect(article.getByRole('button', {name:'Undo', exact:true})).toBeVisible();
  await library.bringToFront();
  await library.reload();
  const card = library.locator('article').first();
  await cardAction(card, 'Note');
  expect(calls).toHaveLength(0);
  await card.getByLabel('Watch this page weekly').click();
  await expect(card.getByLabel('Watch this page weekly')).toBeChecked();
  await card.getByRole('button', { name: 'Done' }).click();
  await openSettings(library,'Integrations');
  await library.getByText('Weekly digest', { exact: true }).click();
  await library.getByRole('button', { name: 'Check now', exact: true }).click();
  await expect(library.getByText('Highlight no longer matches', { exact: true })).toBeVisible();
  const digest = library
    .locator('details')
    .filter({ has: library.getByText('Weekly digest', { exact: true }) })
    .last();
  await expect(digest.locator('del')).toHaveText('holds');
  await expect(digest.locator('ins')).toHaveText('stores');
  await expect(digest).not.toContainText('Secret');
  await digest.screenshot({ path: info.outputPath('watch.png') });
  await digest.getByRole('button', { name: 'Re-anchor', exact: true }).click();
  await back(library);
  await expect(card.locator('blockquote')).toContainText('moss stores water');
  await cardAction(card, 'Open offline copy');
  await expect(card.locator('.snapshot')).toContainText('moss stores water');
  expect(calls).toEqual([article.url()]);
});
