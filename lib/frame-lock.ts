// SPDX-License-Identifier: AGPL-3.0-or-later
import {isVaultLocked,noteVaultActivity,onVaultLock} from './db';
import {browser} from 'wxt/browser';

// Never collect credentials in an embedded frame. Only unlock in a top-level app window.
export function protectFrame(clear:()=>void){
 let blocked=true;
 const apply=(value:boolean)=>{blocked=value;if(value)clear()};
 onVaultLock(apply);
 browser.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&changes.gariLocked?.newValue===true)apply(true);
 });
 for(const type of ['keydown','pointerdown'])document.addEventListener(type,event=>{
   if(event.isTrusted&&!blocked)noteVaultActivity();
 },true);
 return async()=>{const locked=await isVaultLocked();apply(locked);return !locked};
}
