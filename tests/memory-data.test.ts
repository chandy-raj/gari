// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import {
  validMemory,
  creditText,
  safeSource,
  type MemoryImage,
} from '../lib/memory-data';
// Locally generated 160 × 160 solid-color lossy and lossless WebP fixtures.
const lossy = Buffer.from(
  'UklGRm4AAABXRUJQVlA4IGIAAABwCACdASqgAKAAPm02mUmkIyKhIGgAgA2JaW7hdfAAO6HVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbIIAAP7/owj/uk/U/0X970tcDQAAAAAAAA==',
  'base64',
);
const lossless = Buffer.from('UklGRiQAAABXRUJQVlA4TBcAAAAvn8AnAAdQjypUpv8BAEX6/58i+p/6AQA=', 'base64');
const data = (b: Buffer) => 'data:image/webp;base64,' + b.toString('base64');
const image: MemoryImage = {
  kind: 'openverse',
  source: 'https://gallery.example.org/work',
  title: 'Tile',
  creator: 'Studio',
  license: 'CC0',
  data: data(lossy),
};
function changed(bytes: Buffer, index: number, value: number) {
  const copy = Buffer.from(bytes);
  copy[index] = value;
  return copy;
}
function chunk(type: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.write(type, 0, 4);
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([header, payload, Buffer.alloc(payload.length % 2)]);
}
function riff(...chunks: Buffer[]) {
  const bytes = Buffer.concat([lossy.subarray(0, 12), ...chunks]);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  return bytes;
}
const frame = lossy.subarray(12),
  extension = chunk('VP8X', Buffer.from([0, 0, 0, 0, 159, 0, 0, 159, 0, 0]));
const matches = (bytes: Buffer) => validMemory({ ...image, data: data(bytes) });
it('accepts only approved raster sources, licenses, icons and bounded credit fields', () => {
  expect(matches(lossy)).toBe(true);
  expect(matches(lossless)).toBe(true);
  expect(validMemory({ ...image, license: 'Public domain' })).toBe(true);
  const icon = {
    ...image,
    kind: 'icon',
    license: 'ISC',
    creator: 'Lucide contributors',
    source: 'https://lucide.dev/icons/book-open',
  };
  expect(validMemory(icon)).toBe(true);
  for (const invalid of [
    null,
    'icon',
    {},
    { ...image, tracking: 'token' },
    { ...image, license: 'ISC' },
    { ...image, kind: 'extra' },
    { ...icon, creator: 'Someone else' },
    { ...icon, license: 'CC0' },
    { ...icon, source: image.source },
    { ...image, title: '<script>' },
    { ...image, creator: '' },
    { ...image, source: 'data:text/plain,unsafe' },
  ])
    expect(validMemory(invalid)).toBe(false);
  for (const bad of [false, '', ' x', 'x '.repeat(90), 'x\u200fy', 'a>b'])
    expect(creditText(bad)).toBe(false);
  for (const unsafe of [
    42,
    'bad',
    'a'.repeat(1501),
    'https://two words.org',
    'https://abc.org\\x',
    'data:image/png,xx',
    'https://user@host.example',
    'https://:pwd@host.example',
    'https://host.example:8080',
    'https://host.example/?secret',
    'https://host.example/#key',
    'https://127.0.0.1',
    'https://host.internal',
  ])
    expect(safeSource(unsafe)).toBe(false);
});
it('rejects corrupt headers, undersized chunks, extra frames, animation, EXIF and oversized images', () => {
  for (const bad of [
    null,
    'data:image/webp;base64,!',
    'data:image/webp;base64,' + 'A'.repeat(150000),
    'data:image/svg+xml,x',
  ])
    expect(validMemory({ ...image, data: bad })).toBe(false);
  for (const index of [0, 4, 8, 12, 16, 23, 26, 28]) expect(matches(changed(lossy, index, 255))).toBe(false);
  for (const index of [20, 21, 23]) expect(matches(changed(lossless, index, 0))).toBe(false);
  expect(matches(riff(extension, frame))).toBe(true);
  const alpha = Buffer.from(
    'UklGRpgAAABXRUJQVlA4WAoAAAAQAAAAnwAAnwAAQUxQSBAAAAABB1DAiAgAKNL//xTR/9QPVlA4IGIAAABwCACdASqgAKAAPm02mUmkIyKhIGgAgA2JaW7hdfAAO6HVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbIIAAP7/owj/uk/U/0X970tcDQAAAAAAAA==',
    'base64',
  );
  expect(matches(alpha)).toBe(true);
  const bad = [
    riff(extension),
    riff(frame, frame),
    riff(extension, extension, frame),
    riff(chunk('VP8X', Buffer.alloc(8)), frame),
    riff(chunk('ALPH', Buffer.alloc(10)), frame),
    riff(chunk('EXIF', Buffer.alloc(10)), frame),
    riff(extension, chunk('ANIM', Buffer.alloc(10)), frame),
    riff(extension, chunk('VP8 ', Buffer.alloc(8))),
    riff(extension, chunk('VP8L', Buffer.alloc(3))),
    riff(extension, chunk('VP8 ', Buffer.alloc(0))),
    riff(extension, frame.subarray(0, 22)),
    ...[8, 12, 15].map((offset) => riff(changed(extension, offset, 2), frame)),
  ];
  for (const bytes of bad) expect(matches(bytes), bytes.subarray(12, 32).toString('hex')).toBe(false);
});
it('accepts local stickers only with embedded small WebP, no source or fabricated credits', () => {
  const user = { ...image, kind: 'sticker', source: '', license: 'Personal', creator: 'You' };
  expect(validMemory(user)).toBe(true);
  expect(validMemory({ ...user, creator:'Gari', license:'AGPL-3.0-or-later' })).toBe(true);
  for (const patch of [{source:image.source},{license:'CC0'},{creator:'Someone'},{title:'<script>'},{data:'data:image/svg+xml,<svg/>'}])
    expect(validMemory({...user,...patch})).toBe(false);
});
