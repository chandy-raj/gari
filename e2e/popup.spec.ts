// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor,pick} from './v2-navigation';
import {writeRows} from './vault';
import {test,expect} from './fixture';
test('D-29 popup searches 10,000 items within 50 ms once indexed',async({library})=>{
 await expect(library.getByText('No annotations',{exact:true})).toBeVisible();
 await writeRows(library,Array.from({length:10000},(_,i)=>({id:String(i),title:'Passage '+i,url:'https://example.org/'+i,note:'botany specimen'+i,color:'fjord',created:'2026-12-01',tags:['biology']})));
 await library.goto(new URL('/popup.html',library.url()).href);
 await library.getByRole('searchbox').fill('specimen2297');
 await expect(library.getByRole('article')).toContainText('Passage 2297');
 const ms=await library.evaluate(async()=>{
   const input=document.querySelector('input')!;
   const start=performance.now();
   input.value='specimen7532';
   input.dispatchEvent(new InputEvent('input',{bubbles:true}));
   await new Promise<void>(resolve=>{
     const observer=new MutationObserver(()=>{
       if(document.querySelector('article')?.textContent?.includes('Passage 7532')){observer.disconnect();resolve()}
     });
     observer.observe(document.body,{subtree:true,childList:true,characterData:true});
   });
   return performance.now()-start;
 });
 console.log('Popup query to rendered result',ms,'ms');
 expect(ms).toBeLessThan(50);
});
test('D-07 popup includes existing tags, notes and collections on load',async({article,library,extension})=>{
 await article.bringToFront();
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Highlight + Sticky Note'}).click();
 const sidebar=(await panelFor(article));
 await sidebar.getByRole('textbox',{name:'Note'}).fill('Ground cover');
 await sidebar.locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
 await pick(sidebar.getByRole('combobox',{name:'Tags'}),'botany');
 await sidebar.locator('.row-actions').getByRole('button',{name:'Collection',exact:true}).click();
 await pick(sidebar.getByRole('combobox',{name:'Collection'}),'Forest/Plants');
 await expect(sidebar.locator('aside output')).toHaveText('Saved');
 await article.bringToFront();
 const tab=await extension.serviceWorkers()[0]!.evaluate(async()=> (await (globalThis as unknown as {chrome:typeof import("wxt/browser").browser}).chrome.tabs.query({active:true,currentWindow:true}))[0]!.id);
 await library.goto(new URL('/popup.html?tab='+tab,library.url()).href);
 for(const name of ['Ground cover','botany','Forest/Plants'])await expect(library.getByText(name,{exact:true})).toBeVisible();
});
