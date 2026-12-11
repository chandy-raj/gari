// SPDX-License-Identifier: AGPL-3.0-or-later
import {chooseCustom} from './account-fixture';
import {readRows,writeRows} from '../e2e/vault';
import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';

test('D-50 two profiles merge separate offline edits on reconnect', async () => {
  const server = process.env.GARI_TEST_URL;
  if (!server) throw new Error('Launch via node server/integration.mjs --browser');
  const directory = path.resolve('.output/chrome-mv3');
  const contexts: BrowserContext[] = [];
  const password = crypto.randomUUID();
  async function device() {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium', headless: true,
      args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory],
    });
    contexts.push(context);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(new URL('/library.html#account', worker.url()).href);
    await chooseCustom(page);
    await page.getByLabel('Sync server').fill(server!);
    await page.getByRole('button', {name: 'Connect', exact: true}).click();
    await page.getByLabel('Account email').fill('browser@example.test');
    await page.getByLabel('Account password').fill(password);
    return page;
  }
  async function savedNote(page: Page) {
    return (await readRows(page)).find(row=>row.id==='sample')?.note;
  }
  async function edit(page: Page, note: string) {
    await writeRows(page,[{id:'sample',title:'Live sync',url:'https://example.test/',created:'2026-12-01',color:'ochre',tags:[],note}]);
  }
  try {
    const a = await device();
    await edit(a, 'start');
    await a.getByRole('button', { name: 'Create account' }).click();
    const recoveryKey = a.getByLabel('Sync key', {exact: true});
    await expect(recoveryKey).toHaveValue(/.{44}/);
    const key = await recoveryKey.inputValue();
    await a.getByRole('button', { name: 'Start sync' }).click();
    await expect(a.getByText('1 synced', {exact: true})).toBeVisible();
    const b = await device();
    await b.getByRole('button', {name: 'Sign in', exact: true}).click();
    await b.getByLabel('Sync key', {exact: true}).fill(key);
    await b.getByRole('button', {name: 'Start sync'}).click();
    await expect.poll(() => savedNote(b)).toBe('start');
    await a.context().setOffline(true);
    await b.context().setOffline(true);
    await edit(a, 'left start');
    await edit(b, 'start right');
    await Promise.all([a.context().setOffline(false), b.context().setOffline(false)]);
    for (const page of [a, b]) {
      await page.getByRole('button', {name: 'Sync now'}).click();
      await expect.poll(() => savedNote(page), {timeout: 15000}).toBe('left start right');
    }
    await b.screenshot({path: 'server/test-results/sync.png', fullPage: true});
    await b.getByRole('button', { name: 'Sign out everywhere' }).click();
    await expect(b.getByRole('button', {name: 'Connect', exact: true})).toBeVisible();
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
