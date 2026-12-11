// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor,openSettings} from './v2-navigation';
import { test, expect } from './fixture';
import { readRows } from './vault';
import type { Locator, Page } from '@playwright/test';

async function drag(page: Page, button: Locator, x: number, y: number) {
  const rect = (await button.boundingBox())!;
  const left = rect.x + rect.width / 2,
    top = rect.y + rect.height / 2;
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(left + x, top + y, { steps: 10 });
  await page.mouse.up();
}
const sticky = 'iframe[title="Sticky note"]';
test('L-04 drag, resize, recolor, minimize, restore and delete a private Markdown sticky', async ({
  article,
  library,
}) => {
  await article.keyboard.press('Alt+t');
  const shell = article.locator(sticky);
  const frame = article.frameLocator(sticky);
  const input = frame.getByRole('textbox', { name: 'Sticky note' });
  await input.fill('Private **fern sample** 9472');
  await expect(frame.locator('output')).toHaveText('Saved');
  await frame.getByRole('button', { name: 'Preview' }).click();
  await expect(frame.locator('strong')).toHaveText('fern sample');
  const original = (await shell.boundingBox())!;
  await drag(article, frame.getByRole('button', { name: 'Move sticky' }), -98, 45);
  await expect.poll(async () => Math.round((await shell.boundingBox())!.x - original.x)).toBe(-98);
  await drag(article, frame.getByRole('button', { name: 'Resize sticky' }), 53, 41);
  await expect.poll(async () => Math.round((await shell.boundingBox())!.width - original.width)).toBe(53);
  await frame.getByLabel('Sticky color').press('g');
  await expect(frame.locator('main')).toHaveClass('moss');
  const saved = (await shell.boundingBox())!;
  expect(Math.round(saved.y - original.y)).toBe(45);
  expect(Math.round(saved.height - original.height)).toBe(41);
  await frame.getByRole('button', { name: 'Minimize sticky' }).click();
  await expect(frame.getByRole('button', { name: 'Restore sticky' })).toBeVisible();
  await expect.poll(async () => (await readRows(library))[0]?.sticky?.minimized).toBe(true);
  const record = (await readRows(library))[0]!;
  expect(record.color).toBe('moss');
  expect(record.sticky?.width).toBeCloseTo(saved.width, 0);
  const outside = await article.evaluate(() => {
    const root = document.querySelector('[data-gari]')!.shadowRoot!;
    const el = root.querySelector('iframe[title="Sticky note"]') as HTMLIFrameElement;
    return { html: root.innerHTML, accessible: !!el.contentDocument };
  });
  expect(outside.accessible).toBe(false);
  expect(outside.html).not.toContain('fern sample');
  expect(outside.html).not.toContain(record.id);
  await article.reload();
  await frame.getByRole('button', { name: 'Restore sticky' }).click();
  await expect(input).toHaveValue('Private **fern sample** 9472');
  await expect(frame.locator('main')).toHaveClass('moss');
  expect(await shell.boundingBox()).toEqual(saved);
  await frame.getByRole('button', { name: 'Delete sticky' }).click();
  await expect(shell).toHaveCount(0);
  await expect.poll(async () => (await readRows(library)).length).toBe(0);
});
test('L-05 selected paragraph follows reflow, resize, zoom and edits, then moves to the orphan list', async ({
  article,
  library,
}) => {
  const paragraph = article.locator('p').first();
  await paragraph.selectText();
  const toolbar = article.getByRole('toolbar');
  await toolbar.getByRole('button', { name: 'More marks' }).click();
  await article.getByRole('button', { name: 'Sticky', exact: true }).click();
  const shell = article.locator(sticky);
  const frame = article.frameLocator(sticky);
  await frame.getByRole('textbox', { name: 'Sticky note' }).fill('Watch this sentence');
  await expect(frame.locator('output')).toHaveText('Saved');
  const offset = async () => Math.round((await shell.boundingBox())!.y - (await paragraph.boundingBox())!.y);
  const baseline = await offset();
  await article.reload();
  await expect(shell).toBeVisible();
  await expect.poll(offset).toBe(baseline);
  await article.setViewportSize({ width: 790, height: 790 });
  await expect.poll(offset).toBe(baseline);
  await article.evaluate(() => {
    document.querySelector('main')!.style.zoom = '1.25';
  });
  await expect.poll(offset).toBe(baseline);
  await article.evaluate(() => {
    document
      .querySelector('h1')!
      .before(
        Object.assign(document.createElement('h2'), { textContent: 'A new section before the saved text' }),
      );
  });
  await expect.poll(offset).toBe(baseline);
  await paragraph.evaluate((el) => el.remove());
  await expect(shell).toHaveCount(0);
  await expect.poll(async () => (await readRows(library))[0]?.orphaned).toBe(true);
  await article.keyboard.press('Alt+s');
  const sidebar = (await panelFor(article));
  await expect(sidebar.getByRole('heading', { name: 'Unlocated stickies' })).toBeVisible();
  await sidebar.locator('.row-actions').getByRole('button',{name:'Note',exact:true}).click();
  await expect(sidebar.getByRole('textbox', { name: 'Note' })).toHaveValue('Watch this sentence');
  const recover = sidebar.getByRole('button', { name: 'Pin to page' });
  // A cross-process frame can expose its DOM before Chromium has submitted
  // its first visible surface after resize. Require a real pointer hit first.
  await expect(recover).toBeInViewport({ ratio: 1 });
  await recover.evaluate(async (node) => {
    const doc = node.ownerDocument;
    await doc.fonts.ready;
    await new Promise<void>(done => doc.defaultView!.requestAnimationFrame(() =>
      doc.defaultView!.requestAnimationFrame(() => done())));
  });
  await recover.hover();
  await expect.poll(() => recover.evaluate(node => node.matches(':hover'))).toBe(true);
  await recover.click();
  await expect(shell).toBeVisible();
  await expect(article.locator('iframe[title="Page annotations"]')).toBeHidden();
  const recovered = frame.getByRole('textbox', { name: 'Sticky note' });
  await expect(recovered).toHaveValue('Watch this sentence');
  await recovered.click();
  await expect(recovered).toBeFocused();
  await expect.poll(async () => (await readRows(library))[0]?.orphaned).toBe(false);
});
test('Sticky command in the browser menu pins a page note to a chosen paragraph', async ({
  article,
  extension,
  library,
}) => {
  const worker = extension.serviceWorkers()[0]!;
  await article.bringToFront();
  // Chrome can load the first page before onInstalled finishes registering its menu.
  await expect.poll(() => worker.evaluate(async () => {
    const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
    return api.contextMenus.update('sticky', {}).then(() => true, () => false);
  })).toBe(true);
  const ok = await worker.evaluate(async () => {
    const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    return (await api.tabs.sendMessage(tab!.id!, { action: 'sticky' })).ok;
  });
  expect(ok).toBe(true);
  const frame = article.frameLocator(sticky);
  await frame.getByRole('button', { name: 'Pin to paragraph' }).click();
  await article
    .locator('p')
    .first()
    .click({ position: { x: 6, y: 4 } });
  await expect
    .poll(async () => (await readRows(library))[0]?.sticky?.paragraph?.quote.exact)
    .toContain('deep shade');
  await frame.getByRole('button', { name: 'Pin to page' }).click();
  await expect.poll(async () => (await readRows(library))[0]?.sticky?.paragraph).toBeUndefined();
});

test('Sticky frame rejects forged ports and disappears when the app locks', async ({ article, library }) => {
  const canary = 'Private sticky ' + crypto.randomUUID();
  await article.keyboard.press('Alt+t');
  const frame = article.frameLocator(sticky);
  await frame.getByRole('textbox', { name: 'Sticky note' }).fill(canary);
  await expect(frame.locator('output')).toHaveText('Saved');
  const leak = await article.evaluate(async () => {
    const real = document
      .querySelector('[data-gari]')!
      .shadowRoot!.querySelector('iframe[title="Sticky note"]') as HTMLIFrameElement;
    const fake = document.createElement('iframe');
    fake.src = real.src;
    const loaded = new Promise<void>((done) => (fake.onload = () => done()));
    document.body.append(fake);
    await loaded;
    const channel = new MessageChannel();
    const result = await new Promise<unknown>((done) => {
      channel.port1.onmessage = (e) => done(e.data);
      fake.contentWindow!.postMessage({ kind: 'gari-sticky', token: crypto.randomUUID() }, '*', [
        channel.port2,
      ]);
      window.setTimeout(() => done(null), 350);
    });
    fake.remove();
    return result;
  });
  expect(leak).toBeNull();
  await library.bringToFront();
  await openSettings(library,'Privacy & security');
  await library
    .locator('summary')
    .filter({ hasText: /^App lock/ })
    .click();
  const pass = crypto.randomUUID();
  await library.getByLabel('New passphrase').fill(pass);
  await library.getByLabel('Confirm passphrase').fill(pass);
  await library.getByRole('button', { name: 'Enable lock' }).click();
  await expect(library.getByLabel('Unlock passphrase')).toBeVisible();
  await expect(article.locator(sticky)).toHaveCount(0);
  await article.keyboard.press('Alt+t');
  await expect(article.getByText('Unlock Gari in the library.')).toBeVisible();
  await expect(article.locator(sticky)).toHaveCount(0);
  await library.getByLabel('Unlock passphrase').fill(pass);
  await library.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(frame.getByRole('textbox', { name: 'Sticky note' })).toHaveValue(canary);
});
