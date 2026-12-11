// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import { test, expect } from './fixture';
import { panelFor } from './v2-navigation';
import { readRows } from './vault';
test('L-16 activate a lens, tag a passage and create a reusable question set', async ({
  article,
  library,
}) => {
  await article.locator('p').first().selectText();
  await article.keyboard.press('Alt+h');
  await expect(article.getByText('Saved', { exact: true })).toBeVisible();
  const panel = await panelFor(article);
  await panel.getByText('Reading lens', { exact: true }).click();
  await panel.getByLabel('Choose a lens').selectOption('Four skills');
  await expect(panel.getByText('Which details support the main idea?')).toBeVisible();
  await panel.getByRole('button', { name: 'Analyze', exact: true }).click();
  await expect.poll(async () => (await readRows(library))[0]?.tags).toContain('Analyze');
  await panel.getByLabel('Choose a lens').selectOption('New lens');
  await panel.getByLabel('Lens name').fill('Ecology');
  await panel
    .getByLabel('Questions and tags')
    .fill('Soil | What supports the roots?\nLight | What grows in shade?\nWater | Where does the water go?');
  await panel.getByRole('button', { name: 'Save lens' }).click();
  await expect(panel.getByText('What grows in shade?')).toBeVisible();
  await panel.reload();
  await expect(panel.getByLabel('Choose a lens')).toHaveValue('Ecology');
});
test('L-17 Notes view aligns passages with notes, saves synthesis and prints both', async ({
  article,
  library,
}, info) => {
  await article.locator('p').first().selectText();
  await article.keyboard.press('Alt+n');
  const panel = await panelFor(article);
  await panel.getByRole('textbox', { name:'Note',exact: true }).fill('Hold water in shade.');
  await expect(panel.locator('section .row-actions output')).toHaveText('Saved');
  await library.reload();
  await cardAction(library.getByRole('article'), 'Notes view');
  const row = library.locator('.passage-note').first();
  await expect(row).toContainText('moss holds water');
  await expect(row).toContainText('Hold water in shade.');
  const pieces = await row
    .locator(':scope > *')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().x));
  expect(pieces[1]!).toBeGreaterThan(pieces[0]!);
  await library.getByLabel('Synthesis', { exact: true }).fill('Water shapes this habitat.');
  await expect(library.getByText('Synthesis saved', { exact: true })).toBeVisible();
  await library.reload();
  await cardAction(library.getByRole('article'), 'Notes view');
  await expect(library.getByLabel('Synthesis', { exact: true })).toHaveValue('Water shapes this habitat.');
  const bytes = await library.pdf({ path: info.outputPath('notes.pdf'), format: 'A4' });
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = pdf.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  const file = await loading.promise;
  try {
    const result = await (await file.getPage(1)).getTextContent();
    const text = result.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ');
    expect(text).toContain('Water shapes this habitat.');
    expect(text).toContain('Hold water in shade.');
    expect(text).toContain('moss holds water');
  } finally {
    await loading.destroy();
  }
});
