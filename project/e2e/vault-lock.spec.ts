// SPDX-License-Identifier: AGPL-3.0-or-later
import {openSettings} from './v2-navigation';
import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { writeRows, readRows } from './vault';
import { networkGuard } from './network-guard';

test('P-10 passphrase lock encrypts existing notes and blocks open library, popup and search on idle and browser restart', async () => {
  test.setTimeout(90000);
  const folder = resolve(process.env.GARI_TEST_BUILD || '.output/chrome-mv3');
  const profile = await mkdtemp(join(tmpdir(), 'gari-lock-'));
  const guard = await networkGuard();
  let browser: BrowserContext | undefined;
  const pass = 'evening orchard reflection ' + crypto.randomUUID();
  const secret = 'private message ' + crypto.randomUUID();
  const start = async () => {
    browser = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      proxy: guard.proxy,
      args: [
        '--disable-extensions-except=' + folder,
        '--load-extension=' + folder,
        '--disable-background-networking',
        '--disable-sync',
        '--no-first-run',
      ],
    });
    guard.observe(browser);
    const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
    const page = await browser.newPage();
    await page.goto(new URL('/library.html', worker.url()).href);
    return page;
  };
  async function closed(page: Page) {
    await expect(page.getByLabel('Unlock passphrase')).toBeVisible({ timeout: 12000 });
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    expect(await page.locator('body').textContent()).not.toContain(secret);
  }
  async function unlock(page: Page, phrase = pass) {
    await page.getByLabel('Unlock passphrase').fill(phrase);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  }
  try {
    const a = await start();
    await a.clock.install();
    await expect(a.getByText('No annotations', { exact: true })).toBeVisible();
    const item = {
      id: 'existing',
      url: 'https://locked.example.test/',
      note: secret,
      title: 'Field sample',
      tags: ['orchard'],
      color: 'moss' as const,
      created: '2026-12-01',
    };
    await writeRows(a, [item]);
    await a.reload();
    await expect(a.locator('article')).toContainText(secret);
    const second = await browser!.newPage();
    await second.goto(a.url());
    await expect(second.locator('article')).toContainText(secret);
    const popup = await browser!.newPage();
    await popup.goto(new URL('/popup.html', a.url()).href);
    await popup.getByRole('searchbox').fill('orchard');
    await expect(popup.locator('article')).toContainText(secret);
    await a.bringToFront();
    await openSettings(a,'Privacy & security');
    await a
      .locator('summary')
      .filter({ hasText: /^App lock/ })
      .click();
    await a.getByLabel('New passphrase').fill(pass);
    await a.getByLabel('Confirm passphrase').fill(pass);
    await a.getByLabel('Lock after').selectOption('1');
    await a.getByRole('button', { name: 'Enable lock' }).click();
    for (const page of [a, second, popup]) await closed(page);
    await expect(readRows(a)).rejects.toThrow(/locked/i);
    await unlock(a, 'incorrect passphrase');
    await expect(a.getByRole('alert')).toContainText('passphrase');
    await closed(a);
    await unlock(a);
    await expect(a.locator('article')).toContainText(secret);
    await expect(second.locator('article')).toContainText(secret);
    await a.clock.fastForward(61000);
    for (const page of [a, second, popup]) await closed(page);
    await unlock(a);
    await expect(a.locator('article')).toContainText(secret);
    await a.keyboard.press('Control+Shift+l');
    await closed(a);
    await unlock(a);
    await expect(a.locator('article')).toContainText(secret);
    await browser!.close();
    const restarted = await start();
    await closed(restarted);
    await restarted.screenshot({ path: test.info().outputPath('locked.png') });
    await unlock(restarted);
    await expect(restarted.locator('article')).toContainText(secret);
  } finally {
    await browser?.close();
    await guard.close();
    await rm(profile, { recursive: true, force: true });
  }
});
