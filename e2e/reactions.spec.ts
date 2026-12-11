// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixture';
import { panelFor } from './v2-navigation';
import { readRows, writeRows } from './vault';

const chip = (row: Locator, name: string) =>
  row.getByRole('button', { name: 'Remove ' + name + ' reaction', exact: true });

async function selectMark(article: Page, name: string, index = 0) {
  await article.locator('main p').nth(index).selectText();
  const tools = article.getByRole('toolbar');
  if (name !== 'Green') await tools.getByRole('button', { name: 'More marks', exact: true }).click();
  await tools.getByRole('button', { name, exact: true }).click();
  await expect(tools).toBeHidden();
}

test('reactions share one highlight across the panel and Home, even after reload', async ({
  article, library,
}, info) => {
  await selectMark(article, 'Green');
  await expect.poll(async () => (await readRows(library)).length).toBe(1);
  const [original] = await readRows(library);
  await selectMark(article, 'Important');
  await selectMark(article, 'Agree');
  await expect.poll(async () => (await readRows(library)).map((r) => r.reactions?.slice().sort()))
    .toEqual([['agree', 'important']]);

  await article.reload();
  await article.locator('[data-gari]').waitFor({ state: 'attached' });
  const panel = await panelFor(article);
  await panel.setViewportSize({ width: 320, height: 620 });
  const row = panel.locator('section[data-search]');
  await expect(row).toHaveCount(1);
  await expect(row.locator('blockquote')).toHaveCount(1);
  for (const name of ['Important', 'Agree']) await expect(chip(row, name)).toBeVisible();

  const noteButton = row.getByRole('button', { name: 'Note', exact: true });
  await noteButton.click();
  const note = 'Look again after the first rain.';
  await row.getByRole('textbox', { name: 'Note', exact: true }).fill(note);
  await expect.poll(async () => (await readRows(library))[0]?.note).toBe(note);
  await noteButton.click();
  await expect(row.locator('.markdown')).toHaveText(note);
  await panel.mouse.move(1, 1);
  expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await panel.screenshot({ path: info.outputPath('reaction-panel.png') });

  await library.reload();
  const card = library.getByRole('article');
  await expect(card).toHaveCount(1);
  await expect(card.locator('blockquote')).toHaveCount(1);
  for (const name of ['Important', 'Agree']) await expect(chip(card, name)).toBeVisible();
  await expect(card.locator('.note')).toHaveText(note);
  await card.screenshot({ path: info.outputPath('reaction-card.png') });

  await panel.bringToFront();
  await chip(row, 'Important').click();
  await expect(chip(row, 'Important')).toHaveCount(0);
  await expect(chip(row, 'Agree')).toBeVisible();
  await expect.poll(async () => readRows(library)).toEqual([
    expect.objectContaining({ id: original!.id, anchor: original!.anchor, color: 'moss', note, reactions: ['agree'] }),
  ]);

  await library.reload();
  await expect(chip(card, 'Important')).toHaveCount(0);
  await expect(chip(card, 'Agree')).toBeVisible();
  await card.getByRole('button', { name: 'Add reaction', exact: true }).click();
  const picker = library.getByRole('group', { name: 'Choose a reaction', exact: true });
  await expect(picker.getByRole('button', { name: 'Agree', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: 'Surprise', exact: true }).click();
  await expect(chip(card, 'Surprise')).toBeVisible();
  await expect.poll(async () => (await readRows(library)).map((r) => r.reactions?.slice().sort()))
    .toEqual([['agree', 'surprise']]);
});

test('the same words in different paragraphs keep independent reactions', async ({ article, library }) => {
  const text = 'A single drop clings to the tips of the fronds.';
  await article.locator('main p').evaluateAll((nodes, quote) => {
    for (const node of nodes) node.textContent = quote;
  }, text);
  await selectMark(article, 'Green', 0);
  await selectMark(article, 'Green', 1);
  await selectMark(article, 'Agree', 1);
  const panel = await panelFor(article);
  const rows = panel.locator('section[data-search]');
  await expect(rows).toHaveCount(2);
  await expect(chip(rows.first(), 'Agree')).toHaveCount(0);
  await expect(chip(rows.last(), 'Agree')).toBeVisible();
  const saved = await readRows(library);
  expect(saved).toHaveLength(2);
  expect(new Set(saved.map((row) => row.anchor?.position.start)).size).toBe(2);
  expect(saved.map((row) => row.anchor?.quote.exact)).toEqual([text, text]);
});

test('an older Important mark and its matching highlight appear as a single passage', async ({
  article, library,
}) => {
  await selectMark(article, 'Green');
  await expect.poll(async () => (await readRows(library)).length).toBe(1);
  const [highlight] = await readRows(library);
  await writeRows(library, [{
    ...highlight!, id: 'legacy-important', color: 'ochre', mark: 'symbol', symbol: '⭐', meaning: 'important',
    created: new Date(Date.parse(highlight!.created) + 1000).toISOString(),
  }]);
  await article.reload();
  await article.locator('[data-gari]').waitFor({ state: 'attached' });
  const panel = await panelFor(article);
  const row = panel.locator('section[data-search]');
  await expect(row).toHaveCount(1);
  await expect(chip(row, 'Important')).toBeVisible();
  await library.reload();
  const card = library.getByRole('article');
  await expect(card).toHaveCount(1);
  await expect(card.locator('blockquote mark')).toHaveClass(/moss/);
  await expect(chip(card, 'Important')).toBeVisible();
});
