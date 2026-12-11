// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import {test,expect} from 'vitest';
import {changePacks,loadPacks,packName} from '../lib/sticker-library';
import type { MemoryImage } from '../lib/memory-data';

const sticker:MemoryImage={
  title:'Review',source:'',creator:'You',license:'Personal',kind:'sticker',
  data:'data:image/webp;base64,UklGRiQAAABXRUJQVlA4TBcAAAAvn8AnAAdQjypUpv8BAEX6/58i+p/6AQA=',
};
test('pack names drop paths and avoid including loose filenames',()=>{
  expect(packName([new File([],'/folder/Study.zip')])).toBe('Study');
  expect(packName([new File([],'Photo.png')])).toBe('My stickers');
});
test('pack library persists unique stickers, rejects foreign sources and removes by id',async()=>{
  const pack={id:'study',name:'Study',items:[sticker,sticker]};
  expect((await changePacks(pack))[0]!.items).toHaveLength(1);
  await expect(changePacks(pack)).rejects.toThrow('already');
  await expect(changePacks({...pack,items:[{...sticker,source:'https://example.org/'}]})).rejects.toThrow();
  expect(await loadPacks()).toEqual([{...pack,items:[sticker]}]);
  await changePacks('study');
  expect(await loadPacks()).toEqual([]);
});
