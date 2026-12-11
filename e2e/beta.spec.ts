// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {panelFor} from './v2-navigation';
import {test,expect} from './fixture';
import {readFile} from 'node:fs/promises';

test('beta uses only the two pilot origins and offline extension assets',async({extension,library,article})=>{
 const manifest=JSON.parse(await readFile('.output/private-beta/manifest.json','utf8'));
 expect(manifest.permissions).toEqual(['storage','sidePanel','contextMenus']);
 expect(manifest.content_scripts[0].matches).toEqual(['https://example.org/*','https://en.wikipedia.org/*']);
 expect(manifest.content_security_policy.extension_pages).toContain("connect-src 'none'");
 const outbound:string[]=[];
 extension.on('request',request=>{
   if(/^https?:/.test(request.url()))outbound.push(request.url());
 });
 await article.locator('p').first().selectText();
 await article.keyboard.press('Alt+h');
 await expect(article.getByText('Saved',{exact:true})).toBeVisible();
 await library.reload();
 await expect(library.getByRole('article')).toContainText('moss holds water');
 await expect(library.getByText('Account',{exact:true})).toHaveCount(0);
 await cardAction(library.getByRole('article'), 'Note');
 await library.getByRole('textbox',{name:'Note',exact:true}).fill('offline-test-94b');
 await expect(library.locator('article .details output[role=status]')).toHaveText('Saved');
 await extension.setOffline(true);
 await library.reload();
 await library.getByRole('searchbox').fill('offline-test-94b');
 await expect(library.getByRole('article')).toContainText('offline-test-94b');
 expect(outbound).toEqual([]);
});

test('the offline pilot exposes drawing tools, private stickies and study stickers without web search',async({article,extension},info)=>{
 const requests:string[]=[];
 extension.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
 await extension.setOffline(true);
 const bar=article.getByRole('toolbar');
 const choose=async(name:string)=>{
   await article.locator('main p').first().selectText();
   await bar.getByRole('button',{name:'More marks'}).click();
   await expect(bar.getByRole('button',{name:'Stickers',exact:true})).toBeVisible();
   if(name==='Underline')await article.screenshot({path:info.outputPath('toolbar.png')});
   await bar.getByRole('button',{name,exact:true}).click();
   await expect(bar).toBeHidden();
 };
 await choose('Underline');
 await expect(article.locator('svg .underline').first()).toBeAttached();
 await choose('Sticky');
 const sticky=article.frameLocator('iframe[title="Sticky note"]');
 await sticky.getByRole('textbox',{name:'Sticky note'}).fill('Sample only');
 await expect(sticky.locator('output')).toHaveText('Saved');
 await article.screenshot({path:info.outputPath('sticky.png')});
 await sticky.getByRole('button',{name:'Minimize sticky'}).click();
 await choose('Stickers');
 const sidebar=await panelFor(article);
 const picker=sidebar.getByRole('group',{name:'Study stickers'});
 const cue=picker.getByRole('button',{name:'Key idea',exact:true});
 await expect(cue).toBeVisible();
 await expect(picker.getByRole('button',{name:'Bright idea',exact:true})).toBeVisible();
 await expect(sidebar.getByText(/Openverse|Search online|Find images online/i)).toHaveCount(0);
 await cue.click();
 await expect(article.frameLocator('iframe[title="Memory image"]').getByRole('img',{name:'Key idea'})).toBeVisible();
 expect(requests).toEqual([]);
});

test('expanded annotation choices fit a narrow reading window and leave an exit by keyboard',async({article},info)=>{
  await article.setViewportSize({width:360,height:640});
  const cdp=await article.context().newCDPSession(article);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await article.locator('main p').first().selectText();
  const bar=article.getByRole('toolbar');
  await bar.getByRole('button',{name:'More marks'}).click();
  const box=(await bar.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x+box.width).toBeLessThanOrEqual(360);
  expect(box.y+box.height).toBeLessThanOrEqual(640);
  for (const control of await bar.getByRole('button').all()){
    const rect=(await control.boundingBox())!;
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
  }
  await article.screenshot({path:info.outputPath('narrow.png')});
  await article.keyboard.press('Escape');
  await expect(bar).toBeHidden();
});
