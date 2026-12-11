// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { panelFor, pick, openSettings } from './v2-navigation';
import { readRows } from './vault';

test('one toolbar click opens the native panel with no popup or in-page sidebar', async ({
  article,
  extension,
}) => {
  await article.bringToFront();
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  const manifest = await worker.evaluate(() =>
    (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome.runtime.getManifest(),
  );
  expect(manifest.action?.default_popup).toBeFalsy();
  const root = await extension.browser()!.newBrowserCDPSession();
  try {
    const { targetInfos } = await root.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const target = targetInfos.find((tab) => tab.url === article.url())!;
    await root.send('Extensions.triggerAction', {
      id: new URL(worker.url()).hostname,
      targetId: target.targetId,
    });
    await expect
      .poll(() =>
        worker.evaluate(async () => {
          const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
          return (await api.runtime.getContexts({}))
            .filter((c) => c.documentUrl?.includes('/sidebar.html'))
            .map((c) => c.contextType);
        }),
      )
      .toEqual(['SIDE_PANEL']);
    await expect(article.locator('iframe[title="Page annotations"]')).toHaveCount(0);
  } finally {
    await root.detach();
  }
});

test('compact excerpts wrap, expand in place and keep the full passage for Anki', async ({
  article,
  library,
}, info) => {
  const long =
    'A shaded hillside reveals a miniature forest. ' +
    'Lichen and moss grow in the damp soil. '.repeat(8) +
    'https://example.org/' +
    'm'.repeat(130);
  await article
    .locator('main p')
    .first()
    .evaluate((el) => (el.textContent = 'Moss'));
  const target = article.locator('main p').last();
  await target.evaluate((el, text) => {
    el.textContent = text;
    (el as HTMLElement).style.marginTop = '1600px';
  }, long);
  for (const row of [article.locator('main p').first(), target]) {
    await row.scrollIntoViewIfNeeded();
    await row.selectText();
    await article.keyboard.press('Alt+h');
    await expect(article.getByRole('toolbar')).toBeHidden();
  }
  await expect.poll(async () => (await readRows(library)).length).toBe(2);
  await article.evaluate(() => scrollTo(0, 0));
  const panel = await panelFor(article);
  const sections = panel.locator('section[data-search]');
  const short = sections.first();
  const row = sections.last();
  const excerpt = row.locator('.excerpt');
  await expect(short.locator('blockquote')).toHaveText('Moss');
  await expect(short.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  for (const [width, theme] of [
    [285, 'dark'],
    [530, 'light'],
  ] as const) {
    await panel.setViewportSize({ width, height: 820 });
    await openSettings(library, 'Appearance');
    await library.getByLabel('Theme', { exact: true }).selectOption(theme);
    await expect(panel.locator('html')).toHaveAttribute('data-palette', theme);
    await expect(excerpt).toHaveCSS('font-size', '12px');
    await expect(excerpt).toHaveCSS('line-height', '17px');
    await expect(excerpt).toHaveText(long);
    await expect(row.getByRole('button', { name: 'Show more' })).toBeVisible();
    expect((await excerpt.boundingBox())!.height).toBeLessThanOrEqual(34);
    await panel.screenshot({ path: info.outputPath('sidebar-' + theme + '.png') });
    await row.getByRole('button', { name: 'Show more' }).click();
    expect((await excerpt.boundingBox())!.height).toBeGreaterThan(34);
    expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await row.getByRole('button', { name: 'Show less' }).click();
    expect(await article.evaluate(() => scrollY)).toBe(0);
  }
  await row.locator('button.passage').click();
  await expect(target).toBeInViewport();
  await row.getByRole('button', { name: 'Anki', exact: true }).click();
  await expect(panel.getByLabel('Front', { exact: true })).toHaveValue(long);
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await readRows(library)).map((r) => r.anchor?.quote.exact)).toContain(long);
});

test('five compact actions expose names, one editor at a time, nested collections and guarded removal', async ({
  article,
  library,
}, info) => {
  await article.locator('main p').first().selectText();
  await article.keyboard.press('Alt+h');
  await expect(article.getByText('Saved', { exact: true })).toBeVisible();
  const panel = await panelFor(article);
  await panel.setViewportSize({ width: 320, height: 780 });
  const row = panel.locator('section[data-search]');
  const action = (name: string) => row.locator('.row-actions').getByRole('button', { name, exact: true });
  await expect(row.locator('.editor')).toHaveCount(0);
  for (const name of ['Note', 'Tags', 'Collection', 'Anki', 'Remove']) {
    const button = action(name);
    await expect(button).toHaveText('');
    await expect(button.locator('svg')).toHaveCSS('width', '15px');
    await expect(button).toHaveCSS('border-width', '0px');
    expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(32);
    await button.hover();
    const tip = () =>
      button.evaluate((node) => [
        getComputedStyle(node, '::after').content,
        getComputedStyle(node, '::after').visibility,
      ]);
    await expect.poll(tip).toEqual([JSON.stringify(name), 'visible']);
  }
  expect((await action('Remove').boundingBox())!.x).toBeGreaterThan(
    (await action('Anki').boundingBox())!.x + 45,
  );
  await action('Note').focus();
  await panel.keyboard.press('Enter');
  const note = row.getByRole('textbox', { name: 'Note', exact: true });
  await expect(note).toBeFocused();
  await note.fill('A handwritten thought');
  await expect(row.locator('output')).toHaveText('Saved');
  await action('Tags').click();
  await expect(note).toBeHidden();
  await expect(row.locator('.markdown')).toHaveText('A handwritten thought');
  await pick(row.getByRole('combobox', { name: 'Tags' }), 'fieldwork, botany');
  await action('Collection').click();
  await expect(row.getByRole('combobox', { name: 'Tags' })).toBeHidden();
  await pick(row.getByRole('combobox', { name: 'Collection' }), 'Nature / Moss');
  await expect(row.locator('output')).toHaveText('Saved');
  await action('Collection').click();
  await expect(row.locator('.meta')).toContainText('#fieldwork #botany');
  await expect(row.locator('.meta')).toContainText('Nature/Moss');
  await panel.mouse.move(1, 1);
  await panel.screenshot({ path: info.outputPath('compact-note.png') });
  await action('Anki').click();
  await expect(panel.getByLabel('Back', { exact: true })).toHaveValue('A handwritten thought');
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  panel.once('dialog', (dialog) => void dialog.dismiss());
  await action('Remove').click();
  await expect(row).toHaveCount(1);
  expect((await readRows(library))[0]).toMatchObject({
    note: 'A handwritten thought',
    tags: ['fieldwork', 'botany'],
    collection: 'Nature/Moss',
  });
  panel.once('dialog', (dialog) => void dialog.accept());
  await action('Remove').click();
  await expect.poll(async () => (await readRows(library)).length).toBe(0);
});

test('panel actions, local search and this-page scope work on the source-bound tab', async ({
  article,
  library,
  extension,
}) => {
  const panel = await panelFor(article);
  const actions = panel.getByRole('group', { name: 'Page actions' });
  const action = (name: string) => actions.getByRole('button', { name, exact: true });
  await action('Highlight').click();
  await expect(panel.getByText('Select text to highlight', { exact: true })).toBeVisible();
  await article.locator('main p').first().selectText();
  await action('Note').click();
  const note = panel.getByRole('textbox', { name: 'Note', exact: true });
  await expect(note).toBeFocused();
  await note.fill('Rare field observation');
  await expect(panel.locator('.row-actions output')).toHaveText('Saved');
  await action('Save page').click();
  await expect(action('Save page')).toHaveAttribute('data-filled', 'true');
  await action('Read later').click();
  await expect(action('Read later')).toHaveAttribute('data-filled', 'true');
  await expect.poll(async () => (await readRows(library)).length).toBe(3);
  await action('More').click();
  await expect(panel.getByLabel('Theme', { exact: true })).toBeVisible();
  await panel.keyboard.press('Escape');
  await expect(action('More')).toBeFocused();
  const search = panel.getByRole('searchbox');
  await search.fill('observation');
  await expect(panel.locator('.search-results article')).toHaveCount(1);
  await panel.getByRole('button', { name: 'This page' }).click();
  await expect(panel.locator('section[data-search]:visible')).toHaveCount(1);
  const opening = extension.waitForEvent('page');
  await search.press('Enter');
  const results = await opening;
  await expect(results.getByRole('searchbox').first()).toHaveValue('observation');
  await expect(results.getByRole('article')).toHaveCount(1);
});

test('an excluded page stays isolated while the local library search remains usable', async ({
  article,
  extension,
}) => {
  await article.locator('main p').first().selectText();
  await article.keyboard.press('Alt+h');
  await expect(article.getByText('Saved', { exact: true })).toBeVisible();
  const blocked = await extension.newPage();
  await blocked.route('https://mail.google.com/example', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<title>Private inbox</title><p>Never annotate this message.</p>',
    }),
  );
  await blocked.goto('https://mail.google.com/example');
  const panel = await panelFor(blocked);
  await expect(panel.getByText('This site is excluded from Gari.')).toBeVisible();
  await expect(blocked.locator('[data-gari]')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Highlight', exact: true })).toBeDisabled();
  await expect(panel.locator('header').getByRole('button', { name: 'Library' })).toBeEnabled();
  await expect(panel.locator('header').getByRole('button', { name: 'Settings' })).toBeEnabled();
  await panel.getByRole('searchbox').fill('shade');
  await expect(panel.locator('.search-results article')).toHaveCount(1);
  await expect(panel.locator('.search-results')).not.toContainText('Private inbox');
  await panel.getByRole('searchbox').press('Escape');
  await expect(panel.getByText('This site is excluded from Gari.')).toBeVisible();
});

test('touch, keyboard and preview preferences preserve a note and a full passage', async ({
  article,
  library,
}) => {
  const long = 'A fern in moist woodland. '.repeat(12).trim();
  const line = article.locator('main p').first();
  await line.evaluate((p, text) => {
    p.textContent = text;
  }, long);
  await line.selectText();
  const panel = await panelFor(article);
  await panel.setViewportSize({ width: 360, height: 810 });
  const controls = panel.getByRole('group', { name: 'Page actions' });
  await controls.getByRole('button', { name: 'Highlight', exact: true }).click();
  const row = panel.locator('section[data-search]');
  await expect(row.locator('.excerpt')).toHaveText(long);
  const noteButton = row.getByRole('button', { name: 'Note', exact: true });
  await row.getByRole('button', { name: 'Show more' }).focus();
  await panel.keyboard.press('Tab');
  const reaction=row.getByRole('button',{name:'Add reaction',exact:true});
  await expect(reaction).toBeFocused();
  await panel.keyboard.press('Enter');
  await expect(row.getByRole('group',{name:'Choose a reaction'})).toBeVisible();
  await panel.keyboard.press('Escape');
  await expect(reaction).toBeFocused();
  await panel.keyboard.press('Tab');
  await expect(noteButton).toBeFocused();
  expect(await noteButton.evaluate((btn) => getComputedStyle(btn, '::after').visibility)).toBe('visible');
  await panel.keyboard.press('Enter');
  const field = row.getByRole('textbox', { name: 'Note' });
  await field.fill('Field note on ferns');
  await expect(row.locator('output')).toHaveText('Saved');
  await field.press('Escape');
  await expect(noteButton).toBeFocused();
  await expect(row.locator('.markdown')).toBeVisible();
  await openSettings(library, 'Highlights & notes');
  await library.getByRole('switch', { name: 'Show note previews' }).uncheck();
  await expect(row.locator('.markdown')).toBeHidden();
  await expect(noteButton).toHaveAttribute('data-filled', 'true');
  await library.getByRole('button', { name: 'Full', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Show less' })).toBeVisible();
  await library.getByRole('button', { name: 'Compact', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Show more' })).toBeVisible();
  const cdp = await panel.context().newCDPSession(panel);
  try {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await expect(noteButton).toHaveCSS('height', '44px');
    for (const button of await panel.locator('.row-actions .icon-control, .page-tools .icon-control').all()) {
      expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }
    await panel.locator('body').evaluate((body) => (body.style.zoom = '1.25'));
    expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await noteButton.click();
    await expect(field).toHaveValue('Field note on ferns');
  } finally {
    await cdp.detach();
  }
});
