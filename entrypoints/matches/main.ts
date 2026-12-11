// SPDX-License-Identifier: AGPL-3.0-or-later
import {protectFrame} from '../../lib/frame-lock';
import {PRODUCT_NAME} from '../../lib/brand';
import {bindTheme} from '../../lib/theme';
bindTheme();
import {browser} from 'wxt/browser';
import {db} from '../../lib/db';
import {makeIndex} from '../../lib/model';
import '@fontsource-variable/montserrat';
import '@fontsource-variable/nunito';
import './style.css';

const unlocked=protectFrame(()=>document.querySelector('main')!.replaceChildren());
async function load(){
 if(!await unlocked())return;
 const key='matches:'+location.hash.slice(1);
 history.replaceState(null,'',location.pathname);
 const state=await browser.storage.local.get([key,'webMatches']);
 const grant=state[key] as {expires:number;query:string}|undefined;
 if(!state.webMatches||!grant||grant.expires<Date.now()||window===window.parent)return;
 await browser.storage.local.remove(key);
 const main=document.querySelector('main')!;
 const header=document.createElement('strong');
 header.textContent=PRODUCT_NAME;
 main.append(header);
 const find=makeIndex(await db.annotations.toArray());
 if(!await unlocked())return;
 const rows=find(grant.query).slice(0,4);
 if(!rows.length)main.append('No matches');
 for(const row of rows){
   const link=document.createElement('a');
   link.href=browser.runtime.getURL('/library.html')+'?q='+encodeURIComponent(grant.query);
   link.target='_blank';link.rel='noreferrer';link.textContent=row.title||row.url;
   main.append(link);
 }
}
void load().catch(()=>{document.querySelector('main')!.textContent='Library unavailable.'});
