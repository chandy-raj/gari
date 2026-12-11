// SPDX-License-Identifier: AGPL-3.0-or-later
import { test as base, expect } from './fixture';
import { chromium } from '@playwright/test';
import { cp,readFile,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { networkGuard } from './network-guard';
import { readRows, vaultFixture } from './vault';
import type { Page } from '@playwright/test';
import sharp from 'sharp';

// Chromium's native OS menus aren't Playwright DOM targets. Retain the actual
// registered callback in a temporary copy, and simulate the menu gesture's temporary capture grant in this isolated,
// proxy-blocked test profile. No permissions are added to the shipped build.
const test=base.extend({
  extension:async ({deviceScaleFactor},use,info)=>{
    const folder=info.outputPath('menu-build');
    await cp(resolve(process.env.GARI_TEST_BUILD||'.output/chrome-mv3'),folder,{recursive:true});
    const manifest=join(folder,'manifest.json');
    const settings=JSON.parse(await readFile(manifest,'utf8'));
    expect(settings.permissions).toContain('activeTab');
    expect(settings.host_permissions).toBeUndefined();
    settings.host_permissions=['<all_urls>'];
    await writeFile(manifest,JSON.stringify(settings));
    const worker=join(folder,'background.js');
    await writeFile(worker,`
      const event=chrome.contextMenus.onClicked;
      const register=event.addListener.bind(event);
      event.addListener=(callback)=>{self.imageMenu=callback;return register(callback)};
    `+await readFile(worker,'utf8'));
    const guard=await networkGuard();
    const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,deviceScaleFactor,proxy:guard.proxy,args:['--disable-extensions-except='+folder,'--load-extension='+folder,'--disable-background-networking','--disable-sync','--no-first-run']});
    guard.observe(context);
    try {await use(context)} finally {await context.close();await guard.close()}
  },
});

async function mount(page:Page, url:string, shadow=false) {
  const png=await sharp({create:{width:160,height:90,channels:3,background:'#087349'}}).png().toBuffer();
  await page.route(url,route=>route.fulfill({contentType:'image/png',body:png}));
  await page.evaluate(async ({url,shadow})=>{
    // Prevent Chrome itself from preconnecting to a reverse image search provider.
    document.addEventListener('contextmenu',e=>e.preventDefault(),{once:true});
    const image=new Image();
    image.src=url;
    image.alt='Forest canopy';
    image.style.cssText='display:block;width:160px;height:90px;position:fixed;left:40px;top:32px;background:white';
    const host=document.createElement('div');
    document.querySelector('main')!.prepend(host);
    (shadow?host.attachShadow({mode:'open'}):host).append(image);
    await image.decode();
  },{url,shadow});
  return page.getByAltText('Forest canopy');
}

async function rightClick(page:Page,url:string) {
  const context=page.context();
  const worker=context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await page.bringToFront();
  await page.getByAltText('Forest canopy').click({button:'right'});
  await page.keyboard.press('Escape');
  await worker.evaluate(async ({url,pageUrl})=>{
    const api=(globalThis as unknown as {chrome:typeof import('wxt/browser').browser}).chrome;
    const tab=(await api.tabs.query({active:true,currentWindow:true}))[0]!;
    await api.contextMenus.update('image',{});
    const invoke=(self as unknown as {imageMenu:(info:object,target:object)=>Promise<void>}).imageMenu;
    await invoke({menuItemId:'image',srcUrl:url,pageUrl,frameId:0},tab);
  },{url,pageUrl:page.url()});
}

test('right-click saves a CDN-hosted image without sending the source elsewhere',async({library,article})=>{
  const url='https://assets.example.org/canopy.png';
  await mount(article,url);
  await rightClick(article,url);
  await expect(article.getByText('Saved to Images',{exact:true})).toBeVisible();
  const rows=await readRows(library);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.image).toMatch(/^data:image\/png;base64,/);
  const png=sharp(Buffer.from(rows[0]!.image!.split(',')[1]!,'base64'));
  const {width,height}=await png.metadata();
  expect(width).toBe(160);expect(height).toBe(90);
  expect((await png.removeAlpha().raw().toBuffer()).subarray(0,3)).toEqual(Buffer.from([8,115,73]));
  expect(await vaultFixture(library,'db.captures.toArray()')).toEqual([]);
  await expect(library.getByRole('button',{name:'Images',exact:true})).toBeVisible();
  const opened=article.context().waitForEvent('page');
  await article.getByRole('button',{name:'View',exact:true}).click();
  const images=await opened;
  await expect(images.getByRole('heading',{name:'Images',exact:true})).toBeVisible();
  await expect(images.locator('article img')).toBeVisible();
  await images.reload();
  await expect(images.locator('article img')).toBeVisible();
});


test('right-click finds an image inside a web component and Undo removes only that save',async({library,article})=>{
  const url='https://example.org/fern.png';
  await mount(article,url,true);
  await rightClick(article,url);
  await expect(article.getByText('Saved to Images',{exact:true})).toBeVisible();
  await article.getByRole('button',{name:'Undo',exact:true}).click();
  await expect.poll(async()=>(await readRows(library)).length).toBe(0);
});
test('a changed right-click target cannot save the wrong picture',async({library,article})=>{
  await mount(article,'https://example.org/fern.png');
  await rightClick(article,'https://example.org/different.png');
  await expect(article.getByText('The image changed. Right-click it again.')).toBeVisible();
  expect(await readRows(library)).toHaveLength(0);
});
test('a partly covered remote image never saves the overlay',async({library,article})=>{
  const url='https://assets.example.org/obscured.png';
  await mount(article,url);
  await article.evaluate(()=>{
    const modal=document.createElement('div');
    modal.style.cssText='position:fixed;top:32px;left:40px;width:32px;height:90px;z-index:12';
    modal.textContent='Other text';
    document.body.append(modal);
  });
  await rightClick(article,url);
  await expect(article.getByText(/Open the image in a new tab/)).toBeVisible();
  expect(await readRows(library)).toHaveLength(0);
});
