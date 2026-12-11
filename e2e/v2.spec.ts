// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { openSettings, panelFor } from './v2-navigation';
import { readRows } from './vault';
test('V2-01/02 compact selection, a native panel, private save and undo', async ({
  article,
  library,
  extension,
}) => {
  const p = article.locator('p').first();
  await p.selectText();
  const toolbar = article.getByRole('toolbar');
  await expect(toolbar.locator('.dot')).toHaveCount(4);
  await expect(toolbar.locator('.tool:visible')).toHaveCount(4);
  expect((await toolbar.boundingBox())!.height).toBeLessThanOrEqual(40);
  await toolbar.getByRole('button', { name: 'Blue', exact: true }).click();
  await expect.poll(async () => (await readRows(library))[0]?.color).toBe('fjord');
  await expect(article.locator('iframe[title="Page annotations"]')).toHaveCount(0);
  await article.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await readRows(library)).length).toBe(0);
  await p.evaluate((el) => {
    const range = new Range();
    range.setStart(el.firstChild!, 0);
    range.setEnd(el.firstChild!, 4);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await expect(toolbar.locator('.tool:visible')).toHaveCount(5);
  await article.keyboard.press('Escape');
  await expect(toolbar).toBeHidden();
  const manifest = await extension
    .serviceWorkers()[0]!
    .evaluate(() =>
      (
        globalThis as unknown as { chrome: typeof import('wxt/browser').browser }
      ).chrome.runtime.getManifest(),
    );
  expect(manifest.side_panel?.default_path).toBe('sidebar.html');
  expect(JSON.stringify(manifest.web_accessible_resources)).not.toContain('sidebar.html');
});
test('V2-03/04 linked note and inline organization stay together', async ({ article, library }) => {
  await article.locator('p').first().selectText();
  await article.getByRole('button', { name: 'Highlight + Sticky Note' }).click();
  const panel = await panelFor(article);
  await expect(panel.getByRole('textbox', { name:'Note',exact: true })).toBeVisible();
  await panel.getByRole('textbox', { name:'Note',exact: true }).fill('Remember this');
  for (const [name, text] of [
    ['Tags', 'forest'],
    ['Tags', 'water'],
    ['Collection', 'Nature / Moss'],
  ] as const) {
    const field = panel.getByRole('combobox', { name, exact: true });
    if (!(await field.isVisible())) await panel.locator('.row-actions').getByRole('button', { name, exact: true }).click();
    await field.fill(text);
    await field.press('Enter');
  }
  await expect.poll(async () => (await readRows(library))[0]?.collection).toBe('Nature/Moss');
  const saved = await readRows(library);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    tags: ['forest', 'water'],
    note: 'Remember this',
    sticky: { minimized: true },
  });
  await expect(panel.getByText('Private', { exact: true })).toHaveCount(0);
  await expect(article.locator('iframe[title="Page annotations"]')).toHaveCount(0);
});
test('V2-05 settings at the top and no footer catch-all', async ({ library }) => {
  await openSettings(library, 'Dictionaries');
  await expect(library.getByRole('heading', { name: 'Dictionaries', exact: true }).first()).toBeVisible();
  await library.getByRole('button', { name: 'Back to library' }).click();
  await expect(library.locator('footer summary')).toHaveCount(0);
});
