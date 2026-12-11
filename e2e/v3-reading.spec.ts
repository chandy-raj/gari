// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Page } from '@playwright/test';
import { expect, test } from './fixture';
import { readRows, writeRows } from './vault';

async function highlight(page: Page, paragraph = 0, color = 'Yellow') {
  await page.locator('main p').nth(paragraph).selectText();
  await page.getByRole('toolbar').getByRole('button', { name: color, exact: true }).click();
  await expect(page.getByRole('toolbar')).toBeHidden();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

const quotes = (page: Page, key = 'ochre') =>
  page.evaluate(
    (color) => Array.from(CSS.highlights.get('gari-' + color) ?? [], (range) => range.toString()),
    key,
  );

test('a 90-day-old highlight follows late content and keeps its original note and ID', async ({
  article,
  library,
}) => {
  await highlight(article);
  const [saved] = await readRows(library);
  const original = {
    ...saved!,
    note: 'Private field note',
    created: new Date(Date.now() - 90 * 86400000).toISOString(),
  };
  await writeRows(library, [original]);
  const body = '<!doctype html><title>Forest notes</title><main><h1>Late article</h1></main>';
  await article.route('https://example.org/field*', (route) =>
    route.fulfill({ contentType: 'text/html', body }),
  );
  await article.goto('https://example.org/field?utm_source=reading-list#section');
  await expect.poll(async () => (await readRows(library))[0]?.orphaned).toBe(true);
  expect(await quotes(article)).toEqual([]);
  const exact = original.anchor!.quote.exact;
  await article.locator('main').evaluate((parent, text) => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    parent.append(paragraph);
  }, exact);
  await expect.poll(() => quotes(article)).toEqual([exact]);
  await expect.poll(async () => !!(await readRows(library))[0]?.orphaned).toBe(false);
  const rows = await readRows(library);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: original.id, note: original.note, created: original.created });
  expect(await article.locator('body').innerText()).not.toContain(original.note);
});

test('hash routes isolate identical paragraphs without requiring a DOM mutation', async ({
  article,
  library,
}) => {
  const initial = article.url();
  await article.evaluate(() => {
    location.hash = '/one';
  });
  await article.reload();
  await expect(article.locator('[data-gari]')).toBeAttached();
  const text = await article.locator('main p').first().innerText();
  await highlight(article);
  await expect.poll(() => quotes(article)).toEqual([text]);
  await article.evaluate(() => {
    location.hash = '/two?token=canary-private';
  });
  await expect.poll(() => quotes(article)).toEqual([]);
  await highlight(article, 0, 'Blue');
  await expect.poll(() => quotes(article, 'fjord')).toEqual([text]);
  expect((await readRows(library)).map((row) => row.url).sort()).toEqual([
    initial + '#/one',
    initial + '#/two',
  ]);
  await article.goBack();
  await expect.poll(() => quotes(article)).toEqual([text]);
  expect(await quotes(article, 'fjord')).toEqual([]);
  await article.goForward();
  await expect.poll(() => quotes(article, 'fjord')).toEqual([text]);
  expect(await quotes(article)).toEqual([]);
});

test('next and previous follow reading order, preserve editing focus and never open an editor', async ({
  article,
}) => {
  await article.addStyleTag({ content: 'main p + p { margin-top: 1900px } main { padding-bottom: 950px }' });
  // Deliberately save out of order so navigation cannot use insertion order.
  await highlight(article, 1, 'Blue');
  await highlight(article, 0);
  await article.evaluate(() => window.scrollTo(0, 0));
  const first = article.locator('main p').first();
  const second = article.locator('main p').last();
  await article.keyboard.press('Alt+j');
  await expect(article.getByText('1 of 2', { exact: true })).toBeVisible();
  await expect(first).toBeInViewport();
  await article.keyboard.press('Alt+j');
  await expect(article.getByText('2 of 2', { exact: true })).toBeVisible();
  await expect(second).toBeInViewport();
  await article.keyboard.press('Alt+k');
  await expect(article.getByText('1 of 2', { exact: true })).toBeVisible();
  await expect(first).toBeInViewport();
  await article.evaluate(() => {
    const field = document.createElement('textarea');
    document.body.prepend(field);
    field.focus();
  });
  await article.keyboard.press('Alt+j');
  await expect(article.locator('textarea')).toBeFocused();
  await expect(second).not.toBeInViewport();
  await expect(article.getByRole('toolbar')).toBeHidden();
  await expect(article.locator('iframe[title="Sticky note"]')).toHaveCount(0);
});

test('Important is one named emoji, persists privately and reappears once as the recent mark', async ({
  article,
  library,
}) => {
  const toolbar = article.getByRole('toolbar');
  const important = toolbar.getByRole('button', { name: 'Important', exact: true });
  async function openPicker() {
    await article.locator('main p').first().selectText();
    await toolbar.getByRole('button', { name: 'More marks' }).click();
    await expect(important).toHaveCount(1);
  }
  await openPicker();
  await expect(important).toHaveText('⭐');
  await important.hover();
  await expect(important).toHaveAccessibleName('Important');
  await important.focus();
  await article.keyboard.press('Enter');
  await expect(toolbar).toBeHidden();
  await expect(article.getByRole('button', { name: 'Undo' })).toBeVisible();
  const rows = await readRows(library);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.reactions).toEqual(['important']);
  expect(rows[0]?.mark).not.toBe('symbol');
  expect(rows[0]?.anchor?.quote.exact).toContain('deep shade');
  expect(rows[0]?.shared).not.toBe(true);
  await article.reload();
  await expect(article.locator('[data-gari]')).toBeAttached();
  await openPicker();
  await expect(important.and(article.locator('[data-recent]'))).toBeVisible();
  await article.keyboard.press('Escape');
  await expect(toolbar).toBeHidden();
  expect(await readRows(library)).toHaveLength(1);
});

test('an old tab explains how to reconnect after extension reload and can save after refresh', async ({
  article,
  extension,
}) => {
  // Chromium permits --load-extension at startup but disables an unpacked
  // extension on reload unless this disposable profile has Developer mode.
  const manager = await extension.newPage();
  await manager.goto('chrome://extensions/');
  const developerMode = manager.getByRole('switch', { name: 'Developer mode' });
  if ((await developerMode.getAttribute('aria-checked')) !== 'true') await developerMode.click();
  await expect(developerMode).toHaveAttribute('aria-checked', 'true');
  await manager.close();
  await article.bringToFront();
  await highlight(article, 0);
  const second = article.locator('main p').last();
  const firstQuote = await article.locator('main p').first().innerText();
  await second.selectText();
  await expect(article.getByRole('toolbar')).toBeVisible();
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  const replacement = extension.waitForEvent('serviceworker', {
    predicate: (next) => next !== worker && next.url() === worker.url(),
    timeout: 10000,
  });
  await worker.evaluate(() => {
    const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
    // Let the evaluation return before the old worker is destroyed.
    setTimeout(() => api.runtime.reload(), 0);
  });
  await replacement;
  await article.keyboard.press('Alt+h');
  await expect(article.getByText('Refresh this page to reconnect Gari.', { exact: true })).toBeVisible();
  await expect(article.getByText(/extension context invalidated/i)).toHaveCount(0);
  await article.reload();
  await expect.poll(() => quotes(article)).toEqual([firstQuote]);
  await highlight(article, 1, 'Blue');
  await expect.poll(() => quotes(article, 'fjord')).toEqual([await second.innerText()]);
});
