// SPDX-License-Identifier: AGPL-3.0-or-later
import {allowedSite} from '../lib/site-access';
import {contentId} from '../lib/content-id';
import {browser} from 'wxt/browser';
export default defineContentScript({
 matches:['https://www.google.com/search*','https://www.bing.com/search*','https://duckduckgo.com/*'],
 async main(){
    if(!await allowedSite().catch(()=>false))return;
   let host:HTMLDivElement|undefined;
   let generation=0;
   async function show(){
     const current=++generation;
     host?.remove();
     const {webMatches}=await browser.storage.local.get('webMatches');
     const query=new URL(location.href).searchParams.get('q')?.trim();
     if(!webMatches||!query||current!==generation)return;
     const token=contentId();
     const key='matches:'+token;
     await browser.storage.local.set({[key]:{query,expires:Date.now()+10000}});
     window.setTimeout(()=>void browser.storage.local.remove(key),10000);
     if(current!==generation)return;
     host=document.createElement('div');
     const root=host.attachShadow({mode:'open'});
     const frame=document.createElement('iframe');
     frame.title='Library matches';frame.referrerPolicy='no-referrer';
     frame.src=browser.runtime.getURL('/matches.html')+'#'+token;
     frame.style.cssText='position:fixed;bottom:16px;right:16px;z-index:2147483600;border:1px solid #8a8580;border-radius:6px;width:min(320px,90vw);height:180px';
     root.append(frame);document.documentElement.append(host);
   }
   browser.storage.onChanged.addListener(changes=>{if(changes.webMatches)void show()});
   void show();
 }
});
