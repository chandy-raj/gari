// SPDX-License-Identifier: AGPL-3.0-or-later
import {openSettings,back} from './v2-navigation';
import {test,expect,firefox,webkit,chromium} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {AxeBuilder} from '@axe-core/playwright';

for(const engine of [chromium,firefox,webkit]){
 test('Partial D-48 offline web library in '+engine.name(),async()=>{
 const server=createServer(async(req,res)=>{
   try{
    const url=new URL(req.url!,'http://localhost');
    const base=path.resolve('.output/pwa');
    const file=path.join(base,url.pathname==='/'?'index.html':url.pathname);
    if(!file.startsWith(base+path.sep))throw Error();
    const types:Record<string,string>={'.js':'text/javascript','.html':'text/html','.css':'text/css','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
    const content=await readFile(file);
    res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');
    res.end(content);
   }catch{res.writeHead(404).end()}
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const addr=server.address();
 if(!addr||typeof addr==='string')throw Error('No port');
 const browser=await engine.launch(engine===chromium?{channel:'chromium'}:{});
 try{
 const context=await browser.newContext({viewport:{width:390,height:820},hasTouch:true});
 const page=await context.newPage();
 await page.goto('http://127.0.0.1:'+addr.port);
 await expect(page.getByText('No annotations')).toBeVisible();
 await page.evaluate(async()=>{await navigator.serviceWorker.ready});
 await openSettings(page,'Import & export');
 await page.getByLabel('Import files').setInputFiles({name:'diigo.csv',mimeType:'text/csv',buffer:Buffer.from('URL,Title,Highlights,Sticky notes\nhttps://example.org,Forest,Living moss,Water')});
 await page.getByRole('button', {name:'Import 2 items',exact:true}).click();
 await expect(page.getByText('2 added',{exact:true})).toBeVisible();
 await back(page);
 await expect(page.locator('article').getByText('Living moss',{exact:true})).toBeVisible();
 await page.reload();
 await context.setOffline(true);
 await page.reload();
 await page.getByRole('searchbox').fill('water');
 await expect(page.locator('article').first()).toContainText('Living moss');
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.screenshot({path:'test-results/'+engine.name()+'-mobile.png',fullPage:true});
 expect((await new AxeBuilder({page}).analyze()).violations.map(v=>v.id)).toEqual([]);
 }finally{await browser.close();server.close()}
 });
}
