// SPDX-License-Identifier: AGPL-3.0-or-later
import { archive } from './sticker-fixture';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { importStickers } from '../lib/sticker-packs';
import { validMemory } from '../lib/memory-data';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
const webp = Buffer.from('UklGRiQAAABXRUJQVlA4TBcAAAAvn8AnAAdQjypUpv8BAEX6/58i+p/6AQA=', 'base64');
const file = (name: string, bytes: Uint8Array) => new File([new Uint8Array(bytes)], name);
const decoded = { width: 240, height: 120, close: vi.fn() };
const decode = vi.fn<(blob: Blob) => Promise<typeof decoded>>(async () => decoded);
const drawImage = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('createImageBitmap', decode);
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ drawImage }),
      toDataURL: () => 'data:image/webp;base64,' + webp.toString('base64'),
    }),
  });
});
afterEach(() => vi.unstubAllGlobals());

const fromZip = (bytes: Buffer) => importStickers([file('study-pack.zip', bytes)]);

it('imports stored and deflated stickers in order, ignoring pack extras and stripping paths and unsafe titles', async () => {
  const result = await fromZip(
    archive([
      { path: 'photos/Recall_this.PNG' },
      { path: 'notes.txt' },
      { path: '__MACOSX/._Recall_this.PNG' },
      { path: 'photos/Exam-<tip>\u202e.webp', bytes: webp, deflate: true },
    ]),
  );
  expect(result.map((i) => i.title)).toEqual(['Recall this', 'Exam tip']);
  expect(result.every(validMemory)).toBe(true);
  expect(result[0]).toMatchObject({ kind: 'sticker', creator: 'You', license: 'Personal', source: '' });
  expect(decode.mock.calls.map(([blob]) => blob.type)).toEqual(['image/png', 'image/webp']);
  expect(drawImage).toHaveBeenCalledWith(decoded, 0, 40, 160, 80);
  expect(decoded.close).toHaveBeenCalledTimes(2);
});

it('accepts separate image selections and determines JPEG type from the image header', async () => {
  const jpeg = Buffer.from('ffd8ffe0000600000000ffc0000b080020004001011100ffd9', 'hex');
  const result = await importStickers([file('Exam.jpg', jpeg), file('Notes.png', png)]);
  expect(result.map((i) => i.title)).toEqual(['Exam', 'Notes']);
  expect(decode.mock.calls.map(([blob]) => blob.type)).toEqual(['image/jpeg', 'image/png']);
});

it('rejects SVG, unsupported ZIPs, malicious paths and inconsistent local headers before any decoder runs', async () => {
  const xml = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
  const altered = archive([{ path: 'ok.png' }]);
  altered[30] = 0;
  const corrupt = archive([{ path: 'ok.png' }]);
  corrupt[40] = 0;
  for (const zip of [
    Buffer.alloc(0),
    Buffer.alloc(50),
    altered,
    corrupt,
    archive([{ path: '../test.png' }]),
    archive([{ path: '/tmp/a.webp' }]),
    archive([{ path: 'bad.svg' }]),
    archive([{ path: 'data.png', bytes: xml }]),
    archive([{ path: 'bad.png', deflate: true, declared: 10 }]),
    archive([{ path: 'packed.png', bytes: Buffer.alloc(100000), deflate: true, declared: 8 }]),
  ])
    await expect(fromZip(zip)).rejects.toThrow();
  await expect(importStickers([file('bad.jpg', xml)])).rejects.toThrow();
  await expect(importStickers([file('bad.svg', png)])).rejects.toThrow();
  expect(decode).not.toHaveBeenCalled();
});

it('bounds counts, expanded bytes, input size and image dimensions before processing', async () => {
  const oversized = Buffer.from(png);
  oversized.writeUInt32BE(65535, 16);
  await expect(importStickers([file('large.png', oversized)])).rejects.toThrow(/4096/);
  const many = Array.from({ length: 33 }, () => ({ path: 'sample.png' }));
  await expect(fromZip(archive(many))).rejects.toThrow(/32/);
  await expect(fromZip(archive(many.slice(0, 5).map((e) => ({ ...e, declared: 4194304 }))))).rejects.toThrow(
    /16 MB/,
  );
  await expect(fromZip(archive([{ path: 'big.png', declared: 4194305 }]))).rejects.toThrow(/4 MB/);
  await expect(importStickers(Array(33).fill(file('ok.png', png)))).rejects.toThrow(/32/);
  expect(decode).not.toHaveBeenCalled();
});
