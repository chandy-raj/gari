// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {panelFor,openSettings} from './v2-navigation';
import {test,expect} from './fixture';
import {readRows} from './vault';
test('L-01 black first paint and dark Home reading surface with a light OS',async({library,extension,article})=>{
 const popup=await extension.newPage();
 for (const page of [library,popup]) {
  await page.emulateMedia({colorScheme:'light'});
  await page.addInitScript(()=>{requestAnimationFrame(()=>document.documentElement.dataset.firstPaint=getComputedStyle(document.documentElement).backgroundColor)});
  await page.goto(new URL(page===popup?'/popup.html':'/library.html',library.url()).href);
  await expect(page.locator('html')).toHaveAttribute('data-first-paint','rgb(0, 0, 0)');
  await expect(page.locator('html')).toHaveCSS('background-color','rgb(0, 0, 0)');
 }
 await article.emulateMedia({colorScheme:'light'});
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Highlight + Sticky Note',exact:true}).click();
 await expect((await panelFor(article)).locator('html')).toHaveCSS('background-color','rgb(0, 0, 0)');
 await library.reload();
 await cardAction(library.getByRole('article'), 'Open offline copy');
 await expect(library.locator('.library-home .snapshot')).toHaveCSS('background-color','rgb(29, 29, 31)');
});
test('Partial L-02 all theme choices follow across open views and persist on reload',async({library,extension})=>{
 const popup=await extension.newPage();
 await popup.goto(new URL('/popup.html',library.url()).href);
 await popup.getByText('Page',{exact:true}).click();
 await library.emulateMedia({colorScheme:'dark'});
 await openSettings(library,'Appearance');
 for(const theme of ['light','dark','system']){
  await popup.getByLabel('Theme',{exact:true}).selectOption(theme);
  await expect(library.getByLabel('Theme',{exact:true})).toHaveValue(theme);
  await expect(library.locator('html')).toHaveCSS('background-color',theme==='light'?'rgb(247, 245, 242)':'rgb(0, 0, 0)');
 }
 await library.emulateMedia({colorScheme:'light'});
 await expect(library.locator('html')).toHaveCSS('background-color','rgb(247, 245, 242)');
 await library.reload();
 await expect(library.locator('html')).toHaveCSS('background-color','rgb(247, 245, 242)');
});
test('Private item persists, is absent from sharing and stays visible to its owner',async({library,article})=>{
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Highlight + Sticky Note',exact:true}).click();
 const frame=(await panelFor(article));
 await frame.getByRole('textbox',{name:'Note',exact:true}).fill('Private only');
 await expect(frame.locator('section .row-actions output')).toHaveText('Saved');
 await library.reload();
 await cardAction(library.getByRole('article'), 'Note');
 await library.getByLabel('Always private',{exact:true}).check();
 await expect.poll(async()=>(await readRows(library))[0]?.private).toBe(true);
 await library.reload();
 await expect(library.getByRole('article')).toContainText('Private only');
 await library.getByRole('article').getByRole('button',{name:'More actions'}).click();
 await expect(library.getByRole('menuitem',{name:'Share',exact:true})).toHaveCount(0);
});
