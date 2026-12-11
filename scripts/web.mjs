// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1Namespace } from '../lib/v1-compat.ts';
import {PRODUCT_NAME} from '../lib/brand.ts';
import {build} from 'vite';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const outDir=resolve('.output/pwa');
await build({define:{'import.meta.env.WXT_GARI_SYNC_URL':JSON.stringify(process.env.WXT_GARI_SYNC_URL||'')},root:'entrypoints/library',base:'./',publicDir:resolve('public'),build:{outDir,emptyOutDir:true}});
const html=outDir+'/index.html';
writeFileSync(html,readFileSync(html,'utf8').replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="script-src 'self'; object-src 'none'; base-uri 'none'">`).replace('</head>','<link rel="manifest" href="./manifest.webmanifest"><meta name="theme-color" content="#000000"></head>'));
writeFileSync(outDir+'/manifest.webmanifest',JSON.stringify({
 name:PRODUCT_NAME,short_name:PRODUCT_NAME,start_url:'./',display:'standalone',background_color:'#000000',theme_color:'#000000',
 icons:[192,512].map(size=>({src:'icon/'+size+'.png',sizes:size+'x'+size,type:'image/png'}))
}));
const files=readdirSync(outDir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>'.'+f.parentPath.slice(outDir.length)+'/'+f.name);
const hash=createHash('sha256');
for(const name of files)hash.update(readFileSync(outDir+name.slice(1)));
const cache='gari-'+hash.digest('hex').slice(0,16);
writeFileSync(outDir+'/sw.js',`
const version='${cache}';
const assets=${JSON.stringify([...files,'./'])};
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(assets))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if((key.startsWith('gari-')||key.startsWith('${v1Namespace}-'))&&key!==version)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==location.origin)return;
  event.respondWith(caches.open(version).then(async cache=>(await cache.match(event.request,{ignoreSearch:true}))||fetch(event.request)));
});`);
