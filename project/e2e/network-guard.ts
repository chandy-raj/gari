// SPDX-License-Identifier: AGPL-3.0-or-later
import {createServer} from 'node:http';
import {once} from 'node:events';
import type {BrowserContext} from '@playwright/test';

// Fixtures are fulfilled locally by Playwright. Any other HTTP/CONNECT attempt
// reaches a rejecting loopback server. Never write headers, URLs or bodies to disk.
export async function networkGuard(){
 // Chromium may preconnect to a document origin before Playwright fulfills
 // its navigation locally. Still reject every tunnel, recording it separately.
 const navigations=new Set<string>();
 const attempted=new Set<string>();
 const deny=(input:string)=>{
   try{const hostname=new URL(input.startsWith('http')?input:'https://'+input).hostname;
    attempted.add(hostname);
   }catch{attempted.add('invalid proxy target')}
 };
 const server=createServer((req,res)=>{deny(req.url||'');res.writeHead(403);res.end()});
 server.on('connection',socket=>socket.on('error',error=>{if((error as NodeJS.ErrnoException).code!=='ECONNRESET')attempted.add('proxy socket error')}));
 server.on('connect',(req,socket)=>{deny(req.url||'');socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const endpoint=server.address();
 if(!endpoint||typeof endpoint==='string')throw Error('Missing proxy port.');
 const proxy={server:'http://127.0.0.1:'+endpoint.port};
 const violations=new Set<string>();
 function observe(context:BrowserContext){
   context.on('request',r=>{
     const u=new URL(r.url());
     if(!['http:','https:'].includes(u.protocol))return;
     if(r.isNavigationRequest()&&r.resourceType()==='document')navigations.add(u.hostname);
     let extensionRequest=!!r.serviceWorker();
     try{extensionRequest||=r.frame().url().startsWith('chrome-extension://')}catch{ /* worker */ }
     if(!extensionRequest||r.isNavigationRequest())return;
     const body=(r.postData()||'')+' '+u.pathname+' '+u.search;
     if(/canary-private|canary-tag|secret-fixture|session_id=|password=/i.test(body))violations.add('sensitive data in HTTP request');
     if(u.hostname!=='readwise.io'&&u.hostname!=='api.github.com')violations.add('unexpected extension connection');
   });
 }
 async function close(){
  server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
  // The Chromium password manager preconnects when a fixture renders form
  // fields. The tunnel is refused. A request by an extension to this same
  // host is still an error in observe(), regardless of the browser traffic.
  const unexpected=[...attempted].filter(host=>!navigations.has(host)&&host!=='content-autofill.googleapis.com');
  if(violations.size||unexpected.length)throw Error([...unexpected,...violations].join(', '));
 }
 return {proxy,observe,close};
}
