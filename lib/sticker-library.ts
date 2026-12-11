// SPDX-License-Identifier: AGPL-3.0-or-later
import { db, getSetting, setSetting } from './db';
import { validMemory, type MemoryImage } from './memory-data';

export type StickerPack = { id: string; name: string; items: MemoryImage[] };
const key = 'localStickerPacks';
export const packName = (files: File[]) => {
  const name = files.length === 1 && /\.zip$/i.test(files[0]!.name)
    ? files[0]!.name.replace(/\.zip$/i,'').split(/[\\/]/).pop() : '';
  return name?.replace(/[\p{Cc}\p{Cf}<>]/gu,'').trim().slice(0,40) || 'My stickers';
};

export async function loadPacks():Promise<StickerPack[]> {
  const packs = await getSetting<StickerPack[]>(key) ?? [];
  if (!Array.isArray(packs) || !packs.every(p => p && typeof p.id==='string' &&
    typeof p.name==='string' && Array.isArray(p.items) && p.items.every(item =>
      validMemory(item) && item.kind==='sticker' && item.creator==='You')))
    throw Error('Could not open your sticker packs.');
  return packs;
}

// Store packs only in this profile's encrypted settings. Each attached
// sticker is a copy, so deleting a pack cannot break existing notes.
export function changePacks(change: StickerPack|string) {
  return db.transaction('rw',db.table('settings'),async()=>{
    const packs=await loadPacks();
    if(typeof change==='string'){
      const next=packs.filter(pack=>pack.id!==change);
      await setSetting(key,next);
      return next;
    }
    const seen=new Set(packs.flatMap(p=>p.items.map(item=>item.data)));
    const items=change.items.filter(item=>{
      if(!validMemory(item)||item.kind!=='sticker'||item.creator!=='You') throw Error('Unsupported sticker.');
      if(seen.has(item.data)) return false;
      seen.add(item.data);
      return true;
    });
    if(!items.length)throw Error('These stickers are already in your collection.');
    if(seen.size>256)throw Error('Your collection holds 256 stickers. Remove a pack to make room.');
    let name=change.name;
    for(let i=2;packs.some(pack=>pack.name===name);i++)name=change.name+' '+i;
    const next=[{...change,name,items},...packs];
    await setSetting(key,next);
    return next;
  });
}
