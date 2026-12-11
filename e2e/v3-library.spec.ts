// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { readRows, writeRows } from './vault';
import type { Annotation } from '../lib/model';
const sample: Annotation = {
  id: 'leaf',
  title: 'Field guide',
  url: 'https://example.org/field',
  tags: ['fern'],
  collection: 'Nature',
  created: '2026-06-05',
  note: 'Cool ground',
  color: 'moss',
  snapshot: 'The moss grows here.',
  anchor: {
    quote: { type: 'TextQuoteSelector', exact: 'moss', prefix: 'The ', suffix: ' grows here.' },
    position: { type: 'TextPositionSelector', start: 4, end: 8 },
  },
};
const second: Annotation = {
  ...sample,
  id: 'tree',
  title: 'Woodland',
  url: 'https://other.example.org/wood',
  color: 'clay',
  created: '2026-03-03',
  tags: ['pine'],
  note: '',
  private: true,
  snapshot: undefined,
};
test('V3-12 search stays visible, four pickers and More preserve the phrase, chips recover empty results', async ({
  library,
}) => {
  await writeRows(library, [sample, second]);
  await library.reload();
  const input = library.getByRole('searchbox', { name: 'Search notes and highlights' });
  await input.click();
  await expect(library.getByRole('article')).toHaveCount(2);
  await expect(library.getByRole('group', { name: 'Search suggestions' })).toHaveCount(0);
  await input.fill('moss');
  const filters = library.getByRole('button', { name: 'Filters', exact: true });
  const panel = library.getByRole('group', { name: 'Search filters' });
  await filters.click();
  await expect(panel.getByRole('button')).toHaveText(['Tag', 'Collection', 'Color', 'Date', 'More']);
  await panel.getByRole('button', { name: 'Color', exact: true }).click();
  await panel.getByRole('button', { name: 'Green', exact: true }).click();
  await expect(library.locator('article .source')).toHaveText(['Field guide']);
  await expect(input).toHaveValue('moss');
  await filters.click();
  await panel.getByRole('button', { name: 'Date', exact: true }).click();
  await panel.getByLabel('Annotation date').fill('2026-03-03');
  await library.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(library.getByText('No matches', { exact: true })).toBeVisible();
  await library.getByRole('button', { name: 'Clear filters' }).click();
  await expect(input).toHaveValue('moss');
  await expect(library.getByRole('article')).toHaveCount(2);
  await filters.click();
  await panel.getByRole('button', { name: 'Collection', exact: true }).click();
  await panel.getByRole('button', { name: 'Nature', exact: true }).click();
  await library.getByRole('button', { name: 'Remove Collection Nature' }).click();
  await expect(library.getByRole('article')).toHaveCount(2);
});
test('V3-13 Add has two choices, Enter saves one private link and duplicate URLs offer the existing record', async ({
  library,
}) => {
  const add = library.getByRole('button', { name: 'Add', exact: true });
  const choices = library.getByRole('group', { name: 'Add to library' });
  await add.click();
  await expect(choices.getByRole('button')).toHaveText(['Add link', 'Upload document']);
  await expect(choices.getByRole('button', { name: 'Add link' })).toBeFocused();
  await library.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await add.click();
  await choices.getByRole('button', { name: 'Add link' }).click();
  const field = library.getByLabel('Paste URL');
  await expect(field).toBeFocused();
  await field.fill('javascript:alert(1)');
  await field.press('Enter');
  await expect(library.getByRole('alert')).toBeVisible();
  expect(await readRows(library)).toEqual([]);
  await field.fill('example.org/paper?utm_source=history#heading');
  await field.press('Enter');
  await expect(library.locator('.results article')).toHaveCount(1);
  expect(await readRows(library)).toMatchObject([
    { url: 'https://example.org/paper', private: true, note: '', tags: [] },
  ]);
  await add.click();
  await choices.getByRole('button', { name: 'Add link' }).click();
  await field.fill('https://example.org/paper');
  await field.press('Enter');
  await library.getByRole('button', { name: 'Open existing save' }).click();
  expect(await readRows(library)).toHaveLength(1);
  await add.click();
  const chooser = library.waitForEvent('filechooser');
  await choices.getByRole('button', { name: 'Upload document' }).click();
  const picker = await chooser;
  expect(await picker.element().getAttribute('accept')).toContain('application/pdf');
  await picker.setFiles([]);
  await expect(library.getByRole('heading', { name: 'All saves' })).toBeVisible();
});
test('V3-16 annotated pages group marks, filter an exact site and return to the passage without exposing a private identifier', async ({
  library,
  extension,
}) => {
  await writeRows(library, [
    sample,
    second,
    { ...sample, id: 'extra', note: 'Private local annotation', created: '2026-05-01' },
    { ...second, id: 'link', anchor: undefined },
  ]);
  await library.reload();
  await library.getByRole('button', { name: 'Annotated pages' }).click();
  const entries = library.locator('.page-groups article');
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText('2 marks');
  await entries.first().getByRole('button', { name: 'Filter site example.org', exact: true }).click();
  await expect(entries).toHaveCount(1);
  await extension.route(sample.url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><style>main{padding-top:1600px}</style><main><p>The moss grows here.</p></main>',
    }),
  );
  const pending = extension.waitForEvent('page');
  await entries.getByRole('button', { name: 'Field guide' }).click();
  const page = await pending;
  await page.waitForURL(sample.url);
  expect(page.url()).toBe(sample.url);
  await expect(page.locator('main p')).toBeInViewport({ timeout: 10000 });
  await expect.poll(() => page.evaluate(() => CSS.highlights.get('gari-moss')?.size)).toBeGreaterThan(0);
});
for (const layout of ['grid', 'list', 'compact']) {
  test(
    'V3-02 ' + layout + ' keeps a source line, an accessible stable action menu and an opt-in offline reader',
    async ({ library }) => {
      await writeRows(library, [sample, second]);
      await library.reload();
      await library.getByRole('button', { name: layout + ' view' }).click();
      const cards = library.locator('.results.' + layout + ' article');
      const first = cards.first(),
        more = first.getByRole('button', { name: 'More actions' });
      await expect(first.locator('.source')).toHaveText('Field guide');
      await expect(first.locator('.actions, .snapshot, details')).toHaveCount(0);
      await expect(first).toHaveJSProperty('draggable', layout !== 'grid');
      await expect(first.locator(':scope > :last-child')).toHaveClass('card-source');
      const box = await first.boundingBox();
      await more.focus();
      await more.press('Enter');
      const menu = library.getByRole('menu', { name: 'Card actions' });
      await expect(menu.getByRole('menuitem')).toHaveText([
        'Edit note',
        'Mark unread',
        'Notes view',
        'Open offline copy',
        'Share',
      ]);
      expect(await first.boundingBox()).toEqual(box);
      await library.keyboard.press('ArrowDown');
      await expect(menu.getByRole('menuitem', { name: 'Mark unread' })).toBeFocused();
      await library.keyboard.press('Escape');
      await expect(more).toBeFocused();
      // Run cancelable contextmenu events so the test can observe the browser default
      // without opening native menus or sending a real link to another tab.
      const keepsBrowserMenu = (node: Element) =>
        node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      expect(await first.locator('.source').evaluate(keepsBrowserMenu)).toBe(true);
      const selected = await first.locator('blockquote mark').evaluate((node) => {
        const selection = getSelection()!;
        selection.selectAllChildren(node);
        const text = selection.toString();
        const browserMenu = node.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
        );
        return { text, browserMenu };
      });
      expect(selected).toEqual({ text: 'moss', browserMenu: true });
      await library.evaluate(() => getSelection()?.removeAllRanges());
      await more.click();
      await menu.getByRole('menuitem', { name: 'Share' }).click();
      const preview = first.getByRole('region', { name: 'Share selection' });
      await expect(preview).toContainText('Only this copy is shared.');
      await preview.getByRole('button', { name: 'Cancel' }).click();
      await expect(more).toBeFocused();
      await first.locator('.meta').click({ button: 'right' });
      await menu.getByRole('menuitem', { name: 'Open offline copy' }).click();
      await expect(first.locator('.snapshot')).toContainText('moss');
      const copy = first.getByText('Offline copy', { exact: true });
      await expect(copy).toBeFocused();
      await copy.press('Enter');
      await expect(first.locator('.snapshot, details')).toHaveCount(0);
      await expect(more).toBeFocused();
      await cards.nth(1).getByRole('button', { name: 'More actions' }).click();
      await expect(menu.getByRole('menuitem', { name: 'Share' })).toHaveCount(0);
      await expect(menu.getByRole('menuitem', { name: 'Open offline copy' })).toHaveCount(0);
      await menu.getByRole('menuitem', { name: 'Add note' }).click();
      await expect(cards.nth(1).getByRole('textbox', { name: 'Note', exact: true })).toBeFocused();
    },
  );
}

test('V3-13 quick creation stays in the sidebar and the chosen items determine bibliography sources', async ({
  library,
}) => {
  await writeRows(library, [sample, second]);
  await library.reload();
  const nav = library.getByRole('navigation', { name: 'Library', exact: true });
  for (const [kind, title, value] of [
    ['tag', 'Tags', 'Foliage'],
    ['collection', 'Collections', 'Local plants'],
  ] as const) {
    await nav.getByText(title, { exact: true }).click();
    await nav.getByRole('button', { name: 'New ' + kind, exact: true }).click();
    const name = nav.getByLabel('New ' + kind, { exact: true });
    await name.fill(value);
    await name.press('Enter');
    await expect(nav.getByRole('button', { name: value, exact: true })).toBeVisible();
  }
  await library.reload();
  await nav.getByText('Tags', { exact: true }).click();
  await expect(nav.getByRole('button', { name: 'Foliage', exact: true })).toBeVisible();
  await library.getByRole('button', { name: 'Select', exact: true }).click();
  await library.getByRole('checkbox', { name: 'Select Field guide' }).check();
  await library.getByRole('button', { name: 'Outline or bibliography' }).click();
  await expect(library.getByLabel('Bibliography sources')).toHaveValue('');
  await expect(library.getByLabel('Bibliography sources').locator('option:checked')).toHaveText(
    'Selected items',
  );
  const download = library.waitForEvent('download');
  await library.getByRole('button', { name: 'Bibliography', exact: true }).click();
  const text = await (await import('node:fs/promises')).readFile(await (await download).path(), 'utf8');
  expect(text).toContain('Field guide');
  expect(text).not.toContain('Woodland');
});

test('V3-13 an unmarked local PDF stays private and can be reopened offline after reloading', async ({
  library,
}) => {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.addPage([480, 320]).drawText('Local reading sample', { x: 24, y: 248 });
  const buffer = Buffer.from(await pdf.save());
  const upload = async () => {
    await library.getByRole('button', { name: 'Add', exact: true }).click();
    const pending = library.waitForEvent('filechooser');
    await library.getByRole('button', { name: 'Upload document' }).click();
    await (await pending).setFiles({ name: 'Sample.pdf', mimeType: 'application/pdf', buffer });
    await expect(library.locator('.pdf-text')).toContainText('Local reading sample');
  };
  await upload();
  expect(await readRows(library)).toMatchObject([
    { source: 'pdf', title: 'Sample.pdf', private: true, note: '', tags: [] },
  ]);
  await library.context().setOffline(true);
  await library.reload();
  await library.getByRole('button', { name: 'PDFs', exact: true }).click();
  await library.getByRole('link', { name: 'Sample.pdf' }).click();
  await expect(library.locator('.pdf-text')).toContainText('Local reading sample');
  await library.getByRole('button', { name: 'Back to library' }).click();
  await upload();
  expect(await readRows(library)).toHaveLength(1);
});

test('V3-02 short and long grid cards keep long titles, menus and controls inside narrow and wide windows', async ({
  library,
}, info) => {
  const long = (id: string, title: string, exact: string): Annotation => ({
    ...sample,
    url:'https://example.org/'+id,
    id,
    title,
    note: '',
    anchor: { ...sample.anchor!, quote: { ...sample.anchor!.quote, exact } },
  });
  await writeRows(library, [
    sample,
    long(
      'water',
      'How moss holds water across long, dry seasons in the Pacific Northwest',
      'Moss stores rain in the narrow spaces between its leaves. In a sheltered corner those pockets of water evaporate slowly enough to keep a small patch of forest green.',
    ),
    long(
      'stone',
      'A record of the woodland floor after the first late autumn frost',
      'The oldest patches grew close to the roots of the alder, well out of the afternoon sun. On the exposed side of the path most of the same stones were bare.',
    ),
  ]);
  await library.reload();
  await library.getByRole('button', { name: 'grid view' }).click();
  const cards = library.locator('.results.grid article');
  await expect(cards).toHaveCount(3);
  const day = await library.evaluate(() =>
    new Date('2026-06-05T12:00:00Z').toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' }),
  );
  await expect(cards.first().locator('.meta')).toContainText(day);
  for (const width of [1280, 375]) {
    await library.setViewportSize({ width, height: 770 });
    await library.mouse.move(1, 1);
    await library.evaluate(async () => {
      await document.fonts.ready;
    });
    await expect(cards.locator(':scope > :last-child.card-source')).toHaveCount(3);
    await library.screenshot({
      path: info.outputPath('library-grid-' + width + '.png'),
      animations: 'disabled',
      fullPage: true,
    });
    expect(await library.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const more = cards.last().getByRole('button', { name: 'More actions' });
    await more.click();
    await expect(library.getByRole('menu', { name: 'Card actions' })).toBeInViewport({ ratio: 1 });
    await library.keyboard.press('Escape');
    await expect(more).toBeFocused();
  }
});
