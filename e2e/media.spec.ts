// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {panelFor,pick} from './v2-navigation';
import {test,expect} from './fixture';
import {readFile} from 'node:fs/promises';

test('D-15 save an image and D-45 restrict an album grid to its image records',async({library,article})=>{
 await article.locator('p').first().selectText();
 await article.keyboard.press('Alt+h');
 await expect(article.getByText('Saved')).toBeVisible();
 const image=await readFile('public/icon/128.png','base64');
 await article.evaluate(data=>{
   const node=new Image();
   node.src='data:image/png;base64,'+data;
   document.body.prepend(node);
 },image);
 await article.locator('img').click({modifiers:['Alt']});
 await expect(article.getByText('Saved to Images',{exact:true})).toBeVisible();
 const sidebar=(await panelFor(article));
 const entry=sidebar.locator('section').filter({has:sidebar.getByRole('button',{name:'Edit details'})});
 const thumbnail=entry.locator('img[alt="Saved image"]');
 const bookmark=sidebar.getByRole('button',{name:'Save page',exact:true});
 await expect(thumbnail).toBeVisible();
 await expect.poll(()=>thumbnail.evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBe(128);
 await expect(thumbnail).toHaveAttribute('src',/^data:image\/png;base64,/);
 expect(await thumbnail.evaluate(el=>el.getBoundingClientRect().height)).toBeLessThanOrEqual(64);
 await expect(bookmark).not.toHaveAttribute('data-filled','true');
 await entry.locator('.row-actions').getByRole('button',{name:'Collection',exact:true}).click();
 await pick(entry.getByRole('combobox',{name:'Collection'}),'Plant album');
 await expect(entry.locator('output')).toHaveText('Saved');
 await sidebar.reload();
 await expect(thumbnail).toBeVisible();
 await expect(bookmark).not.toHaveAttribute('data-filled','true');
 await bookmark.click();
 await expect(bookmark).toHaveAttribute('data-filled','true');
 await expect(sidebar.locator('img[alt="Saved image"]')).toHaveCount(1);
 await library.reload();
 await library.getByRole('button',{name:'Images',exact:true}).click();
 await library.getByLabel('Image album').selectOption('Plant album');
 await expect(library.locator('.results.grid article')).toHaveCount(1);
 await expect(library.locator('article img')).toBeVisible();
 expect(await library.locator('article img').evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBe(128);
});
test('D-20 a copied text fragment scrolls to the passage in a fresh browser profile',async({library,article,extension})=>{
 await article.locator('p').first().selectText();await article.keyboard.press('Alt+h');
 await expect(article.getByText('Saved')).toBeVisible();
 await library.reload();
 await cardAction(library.getByRole('article').first(), 'Share');
 await library.bringToFront();
 await library.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async(value:string)=>{document.body.dataset.copied=value}
 }})});
 await library.getByLabel('Include source title and URL').check();
 await library.getByRole('button',{name:'Copy link',exact:true}).click();
 await expect(library.getByText('Copied source URL and highlighted text.')).toBeVisible();
 const url=await library.evaluate(()=>document.body.dataset.copied!);
 expect(url).toContain('#:~:text=');
 const fresh=await extension.browser()!.newContext();
 try{
 const reader=await fresh.newPage();
 await reader.route('https://example.org/field**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><div style="height:4000px"></div><p>Even in deep shade, moss holds water between its leaves.</p>'}));
 await reader.goto(url);
 await expect(reader.locator('p')).toBeInViewport();
 await expect.poll(()=>reader.evaluate(()=>window.scrollY)).toBeGreaterThan(2000);
 await reader.screenshot({path:'test-results/linked-quote.png'});
 }finally{await fresh.close()}
});
