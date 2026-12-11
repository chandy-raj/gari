// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { openSettings, panelFor } from './v2-navigation';
import { readRows } from './vault';

test('page display preferences hide, restore and retain a saved highlight', async ({ article, library }) => {
  await article.locator('main p').first().selectText();
  await article.getByRole('button', { name: 'Yellow', exact: true }).click();
  const paint = () => article.evaluate(() => CSS.highlights.get('gari-ochre')?.size);
  await expect.poll(paint).toBe(1);
  const [saved] = await readRows(library);
  await openSettings(library, 'Highlights & notes');
  await library.getByText('Site preferences', { exact: true }).click();
  await library.getByLabel('Site domain').fill('example.org');
  await library.getByLabel('Highlights on site').selectOption('hide');
  await library.getByRole('button', { name: 'Save site' }).click();
  await expect.poll(paint).toBe(0);
  await article.reload();
  await expect.poll(paint).toBe(0);
  await library.getByRole('button', { name: 'Remove example.org' }).click();
  await expect.poll(paint).toBe(1);
  expect((await readRows(library)).map((r) => r.id)).toEqual([saved!.id]);
});

test('a protected browser tab never receives a content script', async ({ article }) => {
  await article.goto('chrome://version/');
  await expect(article.locator('[data-gari]')).toHaveCount(0);
  const panel = await panelFor(article);
  await expect(panel.getByText(/does not allow extensions|Chrome has not shared this page/)).toBeVisible();
  await expect(panel.getByRole('searchbox')).toBeEnabled();
});

test('Everyday package excludes private windows and extra services', async ({
  extension,
  article,
  library,
}) => {
  test.skip(!process.env.GARI_TEST_BUILD, 'Specific to the Everyday package');
  const info = await library.evaluate(async () => {
    const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
    return {
      manifest: api.runtime.getManifest(),
      privateAccess: await api.extension.isAllowedIncognitoAccess(),
    };
  });
  expect(info.manifest.incognito).toBe('not_allowed');
  expect(info.privateAccess).toBe(false);
  expect(info.manifest.permissions!.sort()).toEqual([
    'activeTab',
    'alarms',
    'contextMenus',
    'sidePanel',
    'storage',
  ]);
  expect(info.manifest.optional_host_permissions).toBeUndefined();
  expect(info.manifest.content_scripts).toHaveLength(1);
  expect(JSON.stringify(info.manifest.content_security_policy)).toContain("connect-src 'none'");
  const incognito = await extension.browser()!.newContext();
  try {
    const page = await incognito.newPage();
    await page.route('**/*', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<main><p>Incognito test passage.</p></main>' }),
    );
    await page.goto(article.url());
    await page.locator('p').selectText();
    await page.keyboard.press('Alt+h');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[data-gari]')).toHaveCount(0);
    expect(await readRows(library)).toHaveLength(0);
  } finally {
    await incognito.close();
  }
});

test('a matching passage on another route stays separate after pushState and history navigation', async ({
  article,
  library,
}) => {
  const url = article.url();
  const paragraph = article.locator('main p').first();
  await paragraph.selectText();
  await article.getByRole('button', { name: 'Pink', exact: true }).click();
  const count = () => article.evaluate(() => CSS.highlights.get('gari-clay')?.size);
  await expect.poll(count).toBe(1);
  await article.evaluate(() => history.pushState({}, '', '/more'));
  await expect.poll(count).toBe(0);
  await paragraph.selectText();
  await article.getByRole('button', { name: 'Green', exact: true }).click();
  await expect(article.getByText('Saved', { exact: true })).toBeVisible();
  expect((await readRows(library)).map((row) => row.url).sort()).toEqual([url, 'https://example.org/more']);
  await article.goBack();
  await expect.poll(count).toBe(1);
  expect(await article.evaluate(() => CSS.highlights.get('gari-moss')?.size)).toBe(0);
});

test('a moved, ambiguous quote is kept for manual reattachment with its original note', async ({
  article,
  library,
}) => {
  const original = article.locator('main p').first();
  const text = await original.innerText();
  await original.selectText();
  await article.getByRole('button', { name: 'Green', exact: true }).click();
  await expect(article.getByText('Saved', { exact: true })).toBeVisible();
  const panel = await panelFor(article);
  await panel.locator('.row-actions').getByRole('button', { name: 'Note', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('Remember the original');
  await expect.poll(async () => (await readRows(library))[0]?.note).toBe('Remember the original');
  const id = (await readRows(library))[0]!.id;
  await article.locator('main').evaluate((main, value) => {
    main.replaceChildren(
      ...['New beginning', value, 'Another section', value, 'Last section'].map((label) => {
        const p = document.createElement('p');
        p.textContent = label;
        return p;
      }),
    );
  }, text);
  const repair = panel.getByRole('button', { name: 'Reattach', exact: true });
  await expect(repair).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Open saved copy' })).toBeVisible();
  expect(await article.evaluate(() => CSS.highlights.get('gari-moss')?.size)).toBe(0);
  await article.bringToFront();
  await article.locator('main p').nth(3).selectText();
  await expect(article.getByRole('toolbar')).toBeVisible();
  await panel.bringToFront();
  await repair.click();
  await expect(repair).toHaveCount(0);
  await expect
    .poll(() =>
      article.evaluate(() => {
        const [match] = Array.from(CSS.highlights.get('gari-moss') || []);
        return match?.startContainer.parentElement === document.querySelectorAll('main p')[3];
      }),
    )
    .toBe(true);
  expect(await readRows(library)).toMatchObject([{ id, note: 'Remember the original', orphaned: false }]);
});
