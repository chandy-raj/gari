// SPDX-License-Identifier: AGPL-3.0-or-later
import { chromium, expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { networkGuard } from './network-guard';
import { readRows } from './vault';

const sites = [
  { origin: 'http://docs.example.com', button: 'Green', color: 'moss' },
  { origin: 'https://docs.example.com', button: 'Blue', color: 'fjord' },
];
const excluded = 'https://mail.google.com/gari-fixture';
const quote = 'In the shade, moss holds water between its leaves.';
const paragraph = '<p id="target">' + quote + '</p>';
const sticky = 'iframe[title="Sticky note"]';

async function painted(page: Page) {
  return page.evaluate(() =>
    Array.from(CSS.highlights.entries())
      .filter(([name]) => name.startsWith('gari-'))
      .flatMap(([name, ranges]) => Array.from(ranges, (range) => [name, range.toString()])),
  );
}

test('offline HTTP and HTTPS highlights and sticky edits survive full browser restarts', async () => {
  const folder = resolve(process.env.GARI_TEST_BUILD || '.output/chrome-mv3');
  const profile = await mkdtemp(join(tmpdir(), 'gari-persistence-'));
  const guard = await networkGuard();
  const allowed = new Set([
    excluded,
    ...sites.flatMap(({ origin }) => [origin + '/article', origin + '/sticky']),
  ]);
  let unexpected = 0;
  try {
    // Use the same profile, but discard the entire browser process between visits.
    for (const phase of ['save', 'reopen', 'missing', 'restored']) {
      const context = await chromium.launchPersistentContext(profile, {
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
      try {
        guard.observe(context);
        await context.route(/^https?:/, (route) => {
          const request = route.request();
          if (!request.isNavigationRequest() || !allowed.has(request.url())) {
            unexpected++;
            return route.abort();
          }
          const preceding = phase === 'reopen' ? '<p>New introduction.</p>' : '';
          const content = phase === 'missing' ? '<p>The passage has been removed.</p>' : paragraph;
          return route.fulfill({
            contentType: 'text/html',
            body:
              '<!doctype html><title>Forest notes</title><main><h1>Forest</h1>' +
              preceding +
              content +
              '</main>',
          });
        });
        await context.setOffline(true);
        const page = await context.newPage();
        for (const { origin, button, color } of sites) {
          await page.goto(origin + '/article');
          await expect(page.locator('[data-gari]')).toBeAttached();
          expect(await page.evaluate(() => isSecureContext)).toBe(origin.startsWith('https:'));
          if (phase === 'save') {
            await page.locator('#target').selectText();
            await page.getByRole('toolbar').getByRole('button', { name: button, exact: true }).click();
            await expect(page.getByText('Saved', { exact: true })).toBeVisible();
          }
          if (phase === 'missing') {
            await expect(page.getByText(/Unlocated highlight/)).toBeVisible();
            expect(await painted(page)).toEqual([]);
            continue;
          }
          // The same host and path on a different scheme must not inherit this mark.
          await expect.poll(() => painted(page)).toEqual([['gari-' + color, quote]]);
          if (phase === 'restored') continue;
          await page.goto(origin + '/sticky');
          await expect(page.locator('[data-gari]')).toBeAttached();
          const frame = page.frameLocator(sticky);
          const input = frame.getByRole('textbox', { name: 'Sticky note' });
          const secret = 'canary-private-' + color;
          if (phase === 'save') {
            await page.keyboard.press('Alt+t');
            await input.fill('Moss holds water. ' + secret);
            await expect(frame.locator('output')).toHaveText('Saved');
            await input.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(5, 5));
            await input.pressSequentially('often ');
            await expect(frame.locator('output')).toHaveText('Saved');
            await expect(input).toBeFocused();
            expect(
              await input.evaluate((node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd]),
            ).toEqual([11, 11]);
            await input.pressSequentially('still ');
            await expect(frame.locator('output')).toHaveText('Saved');
          }
          await expect(input).toHaveValue('Moss often still holds water. ' + secret);
          const inspected = await page.locator(sticky).evaluate((node: HTMLIFrameElement) => ({
            readable: !!node.contentDocument,
            markup:
              document.documentElement.outerHTML +
              document.querySelector('[data-gari]')!.shadowRoot!.innerHTML,
          }));
          expect(inspected.readable).toBe(false);
          expect(inspected.markup).not.toContain('canary-private');
        }
        if (phase === 'restored') {
          await page.goto(excluded);
          await page.locator('#target').selectText();
          await page.keyboard.press('Alt+h');
          const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
          const library = await context.newPage();
          await library.goto(new URL('/library.html', worker.url()).href);
          const rows = await readRows(library);
          expect(rows).toHaveLength(4);
          expect(rows.map((row) => row.url).sort()).toEqual(
            [...allowed].filter((url) => url !== excluded).sort(),
          );
          for (const row of rows) {
            expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
            expect(row.shared).not.toBe(true);
          }
          await expect(page.locator('[data-gari]')).toHaveCount(0);
          expect(await painted(page)).toEqual([]);
        }
      } finally {
        await context.close();
      }
    }
    expect(unexpected).toBe(0);
  } finally {
    await rm(profile, { recursive: true, force: true });
    await guard.close();
  }
});
