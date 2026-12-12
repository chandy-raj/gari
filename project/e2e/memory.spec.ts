// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { archive } from '../tests/sticker-fixture';
import { test, expect } from './fixture';
import { panelFor } from './v2-navigation';
import { readRows, writeRows } from './vault';

const marker = 'iframe[title="Memory image"]';
const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });
const margin = (article: Page, name: string) =>
  article.frameLocator(marker).getByRole('img', { name, exact: true });
const onCard = (library: Page, name: string) =>
  library.getByRole('article').getByRole('img', { name, exact: true });

async function openPicker(article: Page) {
  // The shared extension fixture also rejects all outgoing connections.
  await article.bringToFront();
  await article.context().setOffline(true);
  await article.locator('main p').first().selectText();
  await article.keyboard.press('Alt+h');
  await expect(article.getByText('Saved', { exact: true })).toBeVisible();
  const panel = await panelFor(article);
  await panel.setViewportSize({ width: 320, height: 660 });
  await panel.emulateMedia({ colorScheme: 'dark' });
  const row = panel.locator('section[data-search]');
  const open = button(row.locator('.row-actions'), 'Stickers');
  await open.click();
  const picker = row.locator('.editor');
  await expect(button(picker, 'Key idea')).toBeVisible();
  await expect(button(picker, 'Bright idea')).toBeVisible();
  await expect(picker.getByText(/Find images online|Openverse/i)).toHaveCount(0);
  return { panel, row, open, picker };
}

test('Study icons save offline and only the authorized margin frame sees their contents', async ({
  article,
  library,
  extension,
}) => {
  const { picker, open } = await openPicker(article);
  await button(picker, 'Key idea').click();
  await expect(picker).toHaveCount(0);
  const image = margin(article, 'Key idea');
  await expect(image).toBeVisible();
  const shell = article.locator(marker);
  const size = (await shell.boundingBox())!.width;
  await image.hover();
  await expect.poll(async () => (await image.boundingBox())!.width).toBeGreaterThan(size);
  await article.locator('h1').hover();
  await expect.poll(async () => (await shell.boundingBox())!.width).toBe(size);
  const [record] = await readRows(library);
  expect(record?.memory).toMatchObject({
    kind: 'icon',
    title: 'Key idea',
    creator: 'Lucide contributors',
    license: 'ISC',
  });
  expect(record?.memory?.data).toMatch(/^data:image\/webp;base64,/);
  const exposure = await shell.evaluate((node: HTMLIFrameElement) => ({
    readable: !!node.contentDocument,
    shell: node.outerHTML,
  }));
  expect(exposure.readable).toBe(false);
  for (const value of [record!.id, 'data:image', 'Key idea', 'lucide.dev'])
    expect(exposure.shell).not.toContain(value);
  await article.evaluate(
    (src) => {
      const bad = document.createElement('iframe');
      bad.src = src;
      bad.title = 'Unauthorised embed';
      bad.onload = () =>
        bad.contentWindow?.postMessage(
          { kind: 'gari-memory', token: crypto.randomUUID() },
          new URL(src).origin,
          [new MessageChannel().port2],
        );
      document.body.append(bad);
    },
    (await shell.getAttribute('src'))!,
  );
  const bad = article.frameLocator('iframe[title="Unauthorised embed"]');
  await expect(bad.locator('body')).toBeAttached();
  await library.reload();
  await expect(onCard(library, 'Key idea')).toBeVisible();
  await expect(bad.locator('img')).toHaveCount(0);

  // An existing Lucide attachment stays legible even when its original
  // choice is no longer in the new study palette.
  await writeRows(library, [
    {
      ...record!,
      memory: { ...record!.memory!, title: 'Leaf', source: 'https://lucide.dev/icons/leaf' },
    },
  ]);
  await extension.setOffline(false);
  await article.reload();
  await extension.setOffline(true);
  await expect(margin(article, 'Leaf')).toBeVisible();
  await library.reload();
  await expect(onCard(library, 'Leaf')).toBeVisible();
  await open.click();
  await button(picker, 'Remove sticker').click();
  await expect(shell).toHaveCount(0);
  await expect.poll(async () => (await readRows(library))[0]?.memory).toBeUndefined();
});

test('A narrow study picker offers small built-in stickers and an opt-in Anki preview', async ({
  article,
  library,
}, info) => {
  const { panel, picker, row } = await openPicker(article);
  await panel.mouse.move(1, 1);
  await panel.evaluate(async () => {
    await document.fonts.ready;
  });
  for (const name of ['Key idea', 'Bright idea']) {
    const control = button(picker, name);
    const target = (await control.boundingBox())!;
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(24);
    expect(Math.max(target.width, target.height)).toBeLessThanOrEqual(44);
  }
  expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const bounds = (await row.boundingBox())!;
  await panel.screenshot({
    path: info.outputPath('Study-stickers.png'),
    clip: { x: 0, y: 0, width: 320, height: Math.min(660, Math.ceil(bounds.y + bounds.height + 14)) },
  });
  await button(picker, 'Bright idea').click();
  await expect(picker).toHaveCount(0);
  await expect(margin(article, 'Bright idea')).toBeVisible();
  await library.reload();
  await expect(onCard(library, 'Bright idea')).toBeVisible();
  await panel.bringToFront();
  await button(row, 'Anki').click();
  const include = panel.getByRole('checkbox', { name: /include.*(image|sticker)/i });
  await expect(include).not.toBeChecked();
  await include.check();
  await expect(
    panel.getByRole('group', { name: 'Card preview 1' }).getByRole('img', { name: 'Bright idea' }),
  ).toBeVisible();
});

test('A local pack survives reopening, and removing it keeps existing stickers on highlights', async ({
  article,
  library,
}) => {
  const { panel, picker, open } = await openPicker(article);
  const tile = (background: string) => sharp({ create: { width: 92, height: 68, channels: 4, background } });
  const files = [
    { name: 'Apricot.png', mimeType: 'image/png', buffer: await tile('#ffb37f').png().toBuffer() },
    { name: 'Bluebell.webp', mimeType: 'image/webp', buffer: await tile('#8499f6').webp().toBuffer() },
  ];
  const selecting = panel.waitForEvent('filechooser');
  await button(picker, 'Add pack').click();
  const dialog = await selecting;
  expect(dialog.isMultiple()).toBe(true);
  await dialog.setFiles(files);
  await expect(picker.getByText('My stickers', { exact: true })).toBeVisible();
  await expect(button(picker, 'Apricot')).toBeVisible();
  await expect(button(picker, 'Bluebell')).toBeVisible();
  expect((await readRows(library))[0]?.memory).toBeUndefined();
  await panel.reload();
  await open.click();
  await button(picker, 'Bluebell').click();
  await expect(margin(article, 'Bluebell')).toBeVisible();
  const rows = await readRows(library);
  expect(rows).toHaveLength(1);
  const memory = rows[0]!.memory!;
  expect(memory).toMatchObject({ title: 'Bluebell', kind: 'sticker', creator: 'You', source: '' });
  expect(memory.data).toMatch(/^data:image\/webp;base64,/);
  expect(await sharp(Buffer.from(memory.data.split(',')[1]!, 'base64')).metadata()).toMatchObject({
    width: 160,
    height: 160,
    format: 'webp',
  });
  await open.click();
  await button(picker, 'Remove pack').click();
  await button(picker, 'Remove').click();
  await expect(button(picker, 'Bluebell')).toHaveCount(0);
  await panel.reload();
  await open.click();
  await expect(button(picker, 'Key idea')).toBeVisible();
  await expect(button(picker, 'Apricot')).toHaveCount(0);
  await expect(button(picker, 'Bluebell')).toHaveCount(0);
  await expect(button(picker, 'Remove sticker')).toBeVisible();
  expect((await readRows(library))[0]?.memory).toEqual(memory);
  await library.reload();
  await expect(onCard(library, 'Bluebell')).toBeVisible();
  await expect(margin(article, 'Bluebell')).toBeVisible();
});

test('a deflated ZIP adds a reusable local pack and an unsafe upload leaves it intact', async ({article, library}) => {
  const {picker}=await openPicker(article);
  const bytes=await sharp({create:{width:45,height:45,channels:4,background:'#ffff0055'}}).png().toBuffer();
  const buffer=archive([{path:'chapter one/Remember me.png',bytes,deflate:true}]);
  const file=picker.locator('input[type=file]');
  await file.setInputFiles({name:'Revision.zip',mimeType:'application/zip',buffer});
  await expect(picker.getByText('Revision',{exact:true})).toBeVisible();
  await file.setInputFiles({name:'wrong.zip',mimeType:'application/zip',buffer:archive([{path:'../out.png',bytes}])});
  await expect(picker.getByRole('status')).toContainText('ZIP');
  await button(picker,'Remember me').click();
  await expect(margin(article,'Remember me')).toBeVisible();
  expect((await readRows(library))).toHaveLength(1);
});

test('choosing Stickers from the page reuses a matching highlighted selection', async ({article,library})=>{
  const quote=article.locator('main p').first();
  await quote.selectText();
  await button(article.getByRole('toolbar'),'Green').click();
  await expect.poll(async()=>(await readRows(library)).length).toBe(1);
  const [original]=await readRows(library);
  await quote.selectText();
  await button(article.getByRole('toolbar'),'More marks').click();
  await button(article.getByRole('toolbar'),'Stickers').click();
  await expect(article.getByRole('toolbar')).toBeHidden();
  const panel=await panelFor(article);
  await expect(panel.locator('section[data-search]')).toHaveCount(1);
  expect(await readRows(library)).toEqual([expect.objectContaining({id:original!.id,color:'moss'})]);
});
