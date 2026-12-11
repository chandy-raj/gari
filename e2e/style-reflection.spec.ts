// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {panelFor,openSettings} from './v2-navigation';
import { test, expect } from './fixture';
import { readRows } from './vault';

test('L-30 only the library and authenticated sidebar accept safe styles, in either theme', async ({
  article,
  library,
}) => {
  await article.locator('p').first().selectText();
  await article.getByRole('toolbar').getByRole('button', { name:'Green', exact: true }).click();
  await expect.poll(() => article.evaluate(() => CSS.highlights.get('gari-moss')?.size)).toBe(1);
  await article.keyboard.press('Alt+s');
  const sidebar = (await panelFor(article)).locator('blockquote').first();
  await expect(sidebar).toBeVisible();
  await article.evaluate(() => document.body.append(document.createElement('blockquote')));
  const host = article.locator('blockquote').first();
  const hostSize = await host.evaluate((el) => getComputedStyle(el).fontSize);
  await library.reload();
  const local = library.locator('article blockquote').first();
  const original = await local.evaluate((el) => getComputedStyle(el).fontSize);
  const originalSide = await sidebar.evaluate((el) => getComputedStyle(el).fontSize);
  await openSettings(library,'Advanced');
  await library.locator('.preference-content summary').filter({hasText:'Custom CSS'}).click();
  const input = library.getByLabel('Reading style', { exact: true });
  const apply = library.getByRole('button', { name: 'Apply style', exact: true });
  for (const css of [
    '@import "https://example.invalid/bad";',
    'blockquote{background:url(https://example.invalid/bad)}',
  ]) {
    await input.fill(css);
    await apply.click();
    await expect(library.getByText('Unsupported CSS. Your previous style is unchanged.')).toBeVisible();
    await expect(local).toHaveCSS('font-size', original);
  }
  await input.fill('blockquote { font-size: 24px; line-height: 1.8; }');
  await apply.click();
  await openSettings(library,'Appearance');
  for (const theme of ['light', 'dark']) {
    await library.getByLabel('Theme', { exact: true }).selectOption(theme);
    await expect(library.locator('html')).toHaveAttribute('data-palette', theme);
    await expect(local).toHaveCSS('font-size', '24px');
    await expect(sidebar).toHaveCSS('font-size', '24px');
    await expect(host).toHaveCSS('font-size', hostSize);
  }
  await library.reload();
  await expect(local).toHaveCSS('font-size', '24px');
  await openSettings(library,'Advanced');
  await library.locator('.preference-content summary').filter({hasText:'Custom CSS'}).click();
  await library.getByRole('button', { name: 'Reset style' }).click();
  await expect(local).toHaveCSS('font-size', original);
  await expect(sidebar).toHaveCSS('font-size', originalSide);
  await expect(input).toHaveValue('');
});

test('L-19 a one-line reflection stays with its offline copy and is searchable after reload', async ({
  article,
  library,
  extension,
}) => {
  await article.locator('p').first().selectText();
  await article.getByRole('toolbar').getByRole('button', { name:'Green', exact: true }).click();
  await expect.poll(() => article.evaluate(() => CSS.highlights.get('gari-moss')?.size)).toBe(1);
  await extension.setOffline(true);
  await library.reload();
  await cardAction(library.getByRole('article'), 'Open offline copy');
  const response = library.getByRole('textbox', { name: 'Reflection', exact: true });
  await response.fill('The resilience of bryophytes surprised me.');
  await library.getByRole('button', { name: 'Save reflection' }).click();
  await expect(library.getByText('Reflection saved', { exact: true })).toBeVisible();
  expect((await readRows(library))[0]).toMatchObject({
    url: 'https://example.org/field',
    reflection: 'The resilience of bryophytes surprised me.',
  });
  await library.reload();
  const search = library.getByRole('searchbox');
  await search.fill('unlikely9239');
  await expect(library.locator('article')).toHaveCount(0);
  await search.fill('bryophytes');
  await expect(library.locator('article')).toHaveCount(1);
  await cardAction(library.getByRole('article'), 'Open offline copy');
  await expect(response).toHaveValue('The resilience of bryophytes surprised me.');
  await response.fill('');
  await library.getByRole('button', { name: 'Save reflection' }).click();
  await expect(library.locator('article')).toHaveCount(0);
});
