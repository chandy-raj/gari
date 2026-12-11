// SPDX-License-Identifier: AGPL-3.0-or-later
import {test as base,chromium,type Page,type BrowserContext} from '@playwright/test';
import {networkGuard} from './network-guard';
import path from 'node:path';
export {expect} from '@playwright/test';
export const test=base.extend<{extension:BrowserContext;library:Page;article:Page}>({
  extension:async({deviceScaleFactor},use,testInfo)=>{
    const folder=path.resolve(process.env.GARI_TEST_BUILD || (testInfo.file.endsWith('beta.spec.ts')?'.output/private-beta':'.output/chrome-mv3'));
    const args=['--disable-extensions-except='+folder,'--load-extension='+folder];
    if(deviceScaleFactor)args.push('--force-device-scale-factor='+deviceScaleFactor);
    const guard=await networkGuard();
    args.push('--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run');
    const context=await chromium.launchPersistentContext('',{proxy:guard.proxy,channel:'chromium',headless:true,timeout:20000,deviceScaleFactor,args});
    guard.observe(context);
    try {await use(context)} finally {await context.close();await guard.close()}
  },
  library:async({extension},use)=>{
    const worker=extension.serviceWorkers()[0]??await extension.waitForEvent('serviceworker');
    const page=await extension.newPage();
    await page.goto(new URL('/library.html',worker.url()).href);
    await use(page);
  },
  article:async({extension},use)=>{
    const page=await extension.newPage();
    await page.route('https://example.org/field',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><title>Notes from the forest floor</title><main style="max-width:680px;margin:12% auto;font:22px/1.6 Georgia"><h1>Notes from the forest floor</h1><p>Even in deep shade, moss holds water between its leaves.</p><p>Under a hand lens the forest turns into a series of small gardens.</p></main></html>'}));
    await page.goto('https://example.org/field');
    await page.locator('[data-gari]').waitFor({state:'attached'});
    await use(page);
  }
});
