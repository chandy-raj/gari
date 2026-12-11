// SPDX-License-Identifier: AGPL-3.0-or-later
import {browser} from 'wxt/browser';
export const themes=['dark','light','system'] as const;
export type Theme=typeof themes[number];
const asTheme=(value:unknown):Theme=>value==='light'||value==='system'?value:'dark';
const ext=()=>location.protocol.endsWith('-extension:');
export function observeTheme(callback:(value:Theme)=>void,content=false){
 let live=true;
 const apply=(value:unknown)=>{if(live)callback(asTheme(value))};
 if(content||ext()){
   const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
     if(area==='local'&&changes.theme)apply(changes.theme.newValue);
   };
   browser.storage.onChanged.addListener(changed);
   void browser.storage.local.get('theme').then(value=>apply(value.theme)).catch(()=>apply('dark'));
   return ()=>{live=false;browser.storage.onChanged.removeListener(changed)};
 }
 const changed=(event:StorageEvent)=>{if(event.key==='theme')apply(event.newValue)};
 window.addEventListener('storage',changed);
 apply(localStorage.getItem('theme'));
 return ()=>{live=false;window.removeEventListener('storage',changed)};
}
export function bindTheme(root=document.documentElement,content=false){
 const media=matchMedia('(prefers-color-scheme:light)');
 let choice:Theme='dark';
 function paint(){
   const palette=choice==='system'?(media.matches?'light':'dark'):choice;
   root.style.colorScheme=palette;
   root.dataset.palette=palette;
   if(!content){
     root.dataset.theme=choice;

     if(ext()&&browser.action?.setIcon){
       const dir=palette==='dark'?'icon':'icon-light';
       void browser.action.setIcon({path:Object.fromEntries([16,32,48,128].map(size=>[size,'/'+dir+'/'+size+'.png']))}).catch(()=>{});
     }
   }
 }
 media.addEventListener('change',paint);
 observeTheme(value=>{choice=value;paint()},content);
}
export async function saveTheme(theme:Theme){
 if(ext())await browser.storage.local.set({theme});
 else {
   localStorage.setItem('theme',theme);
   window.dispatchEvent(new StorageEvent('storage',{key:'theme',newValue:theme}));
 }
}
