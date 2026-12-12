// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Page } from '@playwright/test';
import type { Annotation } from '../lib/model';
import { test, expect } from './fixture';
import { readRows, writeRows } from './vault';

const canopy = 'Where the rain goes after the storm';
const garden = 'A garden for the night shift';
const rain = [
  'Long after the sky clears, the forest is still raining.',
  'A single drop can pass from a cedar needle to a fern, then settle in a cup of moss.',
  'By the time the water reaches the ground, the sound of the storm has changed to a slow, uneven tap.',
];
const dusk = [
  'At dusk, pale flowers catch the last light while brighter petals fade into the hedge.',
  'Watch the honeysuckle for a minute and a moth may arrive, hovering just beyond the petals.',
];
const context = 'I took the lower path home and stopped beside the old cedar.';

function passages(slug: string, title: string, quotes: string[], withCopy: boolean): Annotation[] {
  const source = [context, ...quotes, 'The path narrowed as it turned back toward the gate.'].join('\n\n');
  return quotes.map((exact, index) => {
    const start = source.indexOf(exact);
    return {
      id: slug + '-' + index,
      url: 'https://fieldwork.example/essays/' + slug,
      title,
      // The last passage was saved most recently, unlike its order in the article.
      created: '2026-11-' + (withCopy ? '18' : '15') + 'T11:0' + index + ':00.000Z',
      color: (['moss', 'ochre', 'fjord', 'clay'] as const)[index + (withCopy ? 0 : 2)]!,
      tags: [],
      note: withCopy && index === 0 ? 'Listen for this on the next walk.' : '',
      reactions: withCopy && index === 1 ? ['important', 'agree'] : undefined,
      // The newest highlight has no copy. The group must use an available sibling.
      snapshot: withCopy && index === 0 ? source : undefined,
      anchor: {
        quote: {
          type: 'TextQuoteSelector',
          exact,
          prefix: source.slice(Math.max(0, start - 32), start),
          suffix: source.slice(start + exact.length, start + exact.length + 32),
        },
        position: { type: 'TextPositionSelector', start, end: start + exact.length },
      },
    };
  });
}

async function seed(library: Page) {
  await writeRows(library, [
    ...passages('rain', canopy, rain, true),
    ...passages('dusk', garden, dusk, false),
  ]);
  await library.reload();
  const groups = library.locator('section.highlight-page');
  await expect(groups).toHaveCount(2);
  return {
    forest: groups.filter({ hasText: canopy }),
    flowers: groups.filter({ hasText: garden }),
  };
}

test('Home groups passages by page, uses source order, and opens one offline copy with the keyboard', async ({
  library,
}, info) => {
  await library.setViewportSize({ width: 1280, height: 840 });
  const { forest, flowers } = await seed(library);
  for (const [group, title, quotes] of [
    [forest, canopy, rain],
    [flowers, garden, dusk],
  ] as const) {
    await expect(group.getByText(title, { exact: true })).toHaveCount(1);
    await expect(group.getByRole('article')).toHaveCount(quotes.length);
    await expect(group.locator('article blockquote')).toHaveText(quotes);
    await expect(group.locator('article .more-actions')).toHaveCount(quotes.length);
  }
  const offline = forest.getByRole('button', { name: 'Open offline copy', exact: true });
  await expect(offline).toHaveCount(1);
  await expect(flowers.getByRole('button', { name: 'Open offline copy', exact: true })).toHaveCount(0);
  await library.mouse.move(2, 2);
  await library.evaluate(() => document.fonts.ready);
  await library.screenshot({ path: info.outputPath('page-highlights.png'), animations: 'disabled' });

  const collapse = forest.getByRole('button', { name: /^Collapse/ });
  await collapse.press('Enter');
  await expect(forest.getByRole('article')).toHaveCount(0);
  await expect(flowers.getByRole('article')).toHaveCount(dusk.length);
  await forest.getByRole('button', { name: /^Expand/ }).press('Space');
  await expect(forest.locator('article blockquote')).toHaveText(rain);

  await offline.press('Enter');
  const reader = library.getByRole('dialog');
  await expect(reader).toBeVisible();
  await expect(reader).toContainText(context);
  for (const quote of rain) await expect(reader).toContainText(quote);
  await expect(reader).not.toContainText(dusk[0]!);
  await library.screenshot({ path: info.outputPath('page-offline-copy.png'), animations: 'disabled' });
  await library.keyboard.press('Escape');
  await expect(reader).toBeHidden();
  await offline.click();
  await reader.getByRole('button', { name: 'Close offline copy', exact: true }).click();
  await expect(reader).toBeHidden();
  await expect(forest.getByRole('article')).toHaveCount(rain.length);
});

test('a narrow page group keeps note edits local to the chosen passage and preserves their order', async ({
  library,
}, info) => {
  await library.setViewportSize({ width: 320, height: 760 });
  const { forest, flowers } = await seed(library);
  const row = forest.getByRole('article').nth(1);
  const more = row.getByRole('button', { name: 'More actions', exact: true });
  await expect(more).toBeVisible();
  expect(await library.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await library.screenshot({ path: info.outputPath('page-highlights-narrow.png'), animations: 'disabled' });

  await more.press('Enter');
  const menu = library.getByRole('menu', { name: 'Card actions' });
  await expect(menu.getByRole('menuitem', { name: 'Open offline copy' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Add note', exact: true }).press('Enter');
  const note = row.getByRole('textbox', { name: 'Note', exact: true });
  await expect(note).toBeFocused();
  const thought = 'Sketch the path of a single drop.';
  await note.fill(thought);
  await expect
    .poll(async () =>
      (await readRows(library)).filter((item) => item.note === thought).map((item) => item.id),
    )
    .toEqual(['rain-1']);
  await row.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row).toContainText(thought);
  await expect(flowers).not.toContainText(thought);
  await library.reload();
  await expect(forest.locator('article blockquote')).toHaveText(rain);
  await expect(row).toContainText(thought);
  expect(await library.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('a single highlighted passage retains its standalone page link and offline action', async ({
  library,
}) => {
  await writeRows(library, passages('rain', canopy, [rain[0]!], true));
  await library.reload();
  const card = library.getByRole('article');
  await expect(card).toHaveCount(1);
  await expect(library.locator('section.highlight-page')).toHaveCount(0);
  await expect(card.locator('.source')).toHaveText(canopy);
  await card.getByRole('button', { name: 'More actions', exact: true }).click();
  await expect(card.getByRole('menuitem', { name: 'Open offline copy' })).toBeVisible();
});

test('long passages in a group expand independently without losing their full text',async ({library})=>{
  const long='A small drop falls on a green leaf and runs to the tip. '.repeat(17).trim();
  await writeRows(library,passages('rain',canopy,[long,rain[0]!],true));
  await library.setViewportSize({width:440,height:700});
  await library.reload();
  const group=library.locator('section.highlight-page');
  const quote=group.getByRole('article').first().locator('blockquote');
  const more=group.getByRole('button',{name:'Show more',exact:true});
  await expect(more).toHaveCount(1);
  await expect(quote).toHaveText(long);
  await expect.poll(async()=>quote.evaluate(e=>e.scrollHeight>e.clientHeight)).toBe(true);
  await more.press('Enter');
  await expect.poll(async()=>quote.evaluate(e=>e.scrollHeight<=e.clientHeight+1)).toBe(true);
  await group.getByRole('button',{name:'Show less',exact:true}).click();
  await expect(more).toBeVisible();
});
