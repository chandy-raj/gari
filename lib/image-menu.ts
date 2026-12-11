// SPDX-License-Identifier: AGPL-3.0-or-later
import {browser} from 'wxt/browser';
import {isVaultLocked} from './db';
import {imageChanged,imageHelp,imageSize,pixelBox,type ImageBox} from './image-clip';

async function cropVisibleImage(screen:string,box:ImageBox) {
  const prefix='data:image/png;base64,';
  if (!screen.startsWith(prefix)) throw Error(imageHelp);
  const raw=atob(screen.slice(prefix.length));
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  try {
    const rect=pixelBox(box,bitmap.width,bitmap.height);
    const size=imageSize(rect.width,rect.height);
    const canvas=new OffscreenCanvas(size.width,size.height);
    const ctx=canvas.getContext('2d');
    if (!ctx) throw Error(imageHelp);
    ctx.drawImage(bitmap,rect.left,rect.top,rect.width,rect.height,0,0,size.width,size.height);
    const data=new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer());
    let binary='';
    for (let offset=0;offset<data.length;offset+=0x8000) binary+=String.fromCharCode(...data.subarray(offset,offset+0x8000));
    return prefix+btoa(binary);
  } finally {bitmap.close()}
}

// Only the native image menu can initiate this flow. There is no content-script
// request that can trigger a capture or receive an uncropped tab image.
export async function saveMenuImage(tabId:number,windowId:number,info:{srcUrl?:string;pageUrl?:string;frameId?:number}) {
  const send=(message:Record<string,unknown>)=>browser.tabs.sendMessage(tabId,message,{frameId:0});
  if (info.frameId || !info.srcUrl) return send({action:'image-error',text:imageHelp});
  const reply=await send({action:'image',image:info.srcUrl});
  if (!reply?.crop || !reply.token) return reply;
  const original=info.pageUrl;
  const active=async()=>{
    const tab=await browser.tabs.get(tabId);
    return tab.active && tab.windowId===windowId && !!original && tab.url===original && !tab.pendingUrl;
  };
  let data:string;
  try {
    if (await isVaultLocked()) return send({action:'image-error',text:'Unlock Gari in the library.'});
    if (!await active()) throw Error(imageChanged);
    const screen=await browser.tabs.captureVisibleTab(windowId,{format:'png'});
    if (!await active()) throw Error(imageChanged);
    data=await cropVisibleImage(screen,reply.crop);
    if (!await active()) throw Error(imageChanged);
  } catch (error) {
    return send({action:'image-error',text:error instanceof Error && error.message===imageChanged?imageChanged:imageHelp});
  }
  return send({action:'image-finish',id:reply.token,image:data});
}
