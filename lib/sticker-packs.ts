// SPDX-License-Identifier: AGPL-3.0-or-later
import { validMemory, type MemoryImage } from './memory-data';

const mb = 1024 * 1024;
const maxImage = 4 * mb,
  maxPack = 16 * mb,
  maxCount = 32;
const raster = /\.(png|jpe?g|webp)$/i;
const invalid = () => Error('Choose a PNG, JPEG or WebP image, or a ZIP of those images.');
const badZip = () => Error('Use a standard, unencrypted ZIP of sticker images.');
const tooLarge = () => Error('Choose up to 32 stickers, 4 MB each and 16 MB total.');
type Bytes = Uint8Array<ArrayBuffer>;

function readableName(name: string) {
  const base = name
    .split('/')
    .pop()!
    .replace(raster, '')
    .replace(/[\p{Cc}\p{Cf}<>]/gu, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return [...base].slice(0, 48).join('').trim() || 'Sticker';
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
function checksum(bytes: Bytes) {
  let n = -1;
  for (const b of bytes) n = (n >>> 8) ^ crcTable[(n ^ b) & 255]!;
  return ~n >>> 0;
}

// Stop inflation at the declared (already bounded) size, even if a ZIP lies.
async function inflate(bytes: Bytes, size: number) {
  const output = new Uint8Array(size);
  // Bound a single inflater write too. A compressed chunk can expand over a thousandfold.
  let sent = 0;
  const stream = new ReadableStream<Bytes>({
    pull(controller) {
      const chunk = bytes.subarray(sent, sent + 4096);
      sent += chunk.length;
      controller.enqueue(chunk);
      if (sent === bytes.length) controller.close();
    },
  }).pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > size) {
        await reader.cancel();
        throw badZip();
      }
      output.set(value, offset);
      offset += value.length;
    }
  } catch {
    throw badZip();
  }
  if (offset !== size) throw badZip();
  return output;
}

interface StickerFile {
  name: string;
  size: number;
  read: () => Promise<Bytes>;
}

// Read only regular raster entries. Never extract paths or load remote resources.
function zipImages(bytes: Bytes): StickerFile[] {
  const v = new DataView(bytes.buffer);
  const u16 = (i: number) => v.getUint16(i, true);
  const u32 = (i: number) => v.getUint32(i, true);
  let end = v.byteLength - 22;
  const stop = Math.max(0, end - 65535);
  while (end >= stop && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== v.byteLength)) end--;
  if (end < stop || u32(end + 4) || u16(end + 8) !== u16(end + 10)) throw badZip();
  const count = u16(end + 10),
    directory = u32(end + 16);
  if (count > 128 || directory + u32(end + 12) !== end) throw badZip();
  const entries: StickerFile[] = [];
  let p = directory;
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || u32(p) !== 0x02014b50) throw badZip();
    const flags = u16(p + 8),
      method = u16(p + 10),
      crc = u32(p + 16);
    const packed = u32(p + 20),
      size = u32(p + 24),
      n = u16(p + 28),
      local = u32(p + 42);
    const next = p + 46 + n + u16(p + 30) + u16(p + 32);
    if (next > end || !n || n > 1024 || u16(p + 34) || local + 30 > directory) throw badZip();
    const path = bytes.subarray(p + 46, p + 46 + n);
    const name = new TextDecoder().decode(path);
    if (name.includes('\0') || /[\\:]/.test(name) || name.startsWith('/') || name.split('/').includes('..'))
      throw badZip();
    const mode = u16(p + 40) & 0xf000;
    p = next;
    if (!raster.test(name) || /(^|\/)(?:__MACOSX\/|\.)/.test(name)) continue;
    if ((mode && mode !== 0x8000) || flags & ~0x080e || (method !== 0 && method !== 8)) throw badZip();
    const start = local + 30 + n + u16(local + 28);
    if (
      u32(local) !== 0x04034b50 ||
      u16(local + 6) !== flags ||
      u16(local + 8) !== method ||
      u16(local + 26) !== n ||
      start + packed > directory ||
      !packed ||
      !size ||
      !path.every((b, j) => b === bytes[local + 30 + j])
    )
      throw badZip();
    entries.push({
      name,
      size,
      async read() {
        const payload = bytes.subarray(start, start + packed);
        const data = method === 8 ? await inflate(payload, size) : payload;
        if (data.length !== size || checksum(data) !== crc) throw badZip();
        return data;
      },
    });
  }
  if (p !== end) throw badZip();
  return entries;
}

// Check intrinsic pixel dimensions before ever handing the file to a decoder.
function inspect(data: Bytes) {
  if (data.length < 24) throw invalid();
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (at: number) => String.fromCharCode(...data.subarray(at, at + 4));
  function check(width: number, height: number, mime: string) {
    if (!width || !height) throw invalid();
    if (width > 4096 || height > 4096) throw Error('Choose stickers up to 4096 × 4096 pixels.');
    return mime;
  }
  if (
    v.getUint32(0) === 0x89504e47 &&
    v.getUint32(4) === 0x0d0a1a0a &&
    v.getUint32(8) === 13 &&
    tag(12) === 'IHDR'
  )
    return check(v.getUint32(16), v.getUint32(20), 'image/png');
  if (v.getUint16(0) === 0xffd8) {
    let p = 2;
    while (p + 4 <= data.length && data[p] === 255) {
      while (data[p] === 255) p++;
      const marker = data[p++]!;
      if (p + 2 > data.length || marker === 0xda || marker === 0xd9) break;
      const length = v.getUint16(p);
      if (length < 2 || p + length > data.length) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8)
        return check(v.getUint16(p + 5), v.getUint16(p + 3), 'image/jpeg');
      p += length;
    }
  }
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP' && v.getUint32(4, true) + 8 === data.length) {
    const mime = 'image/webp';
    for (let p = 12; p + 8 <= data.length;) {
      const type = tag(p),
        length = v.getUint32(p + 4, true),
        start = p + 8;
      if (start + length > data.length) break;
      if (type === 'VP8X' && length === 10) {
        if (data[start]! & 2) throw Error('Choose a still image for your sticker.');
        check(1 + (v.getUint32(start + 4, true) & 0xffffff), 1 + (v.getUint32(start + 6, true) >>> 8), mime);
      }
      if (type === 'VP8 ' && length >= 10)
        return check(v.getUint16(start + 6, true) & 0x3fff, v.getUint16(start + 8, true) & 0x3fff, mime);
      if (type === 'VP8L' && length >= 5) {
        const bits = v.getUint32(start + 1, true);
        return check((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, mime);
      }
      p = start + length + (length % 2);
    }
  }
  throw invalid();
}

async function sticker(entry: StickerFile): Promise<MemoryImage> {
  const data = await entry.read();
  const type = inspect(data);
  const bitmap = await createImageBitmap(new Blob([data], { type })).catch(() => {
    throw invalid();
  });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    const context = canvas.getContext('2d');
    if (!context || !bitmap.width || !bitmap.height || Math.max(bitmap.width, bitmap.height) > 4096)
      throw invalid();
    const scale = 160 / Math.max(bitmap.width, bitmap.height);
    const w = bitmap.width * scale,
      h = bitmap.height * scale;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (160 - w) / 2, (160 - h) / 2, w, h);
    const image: MemoryImage = {
      kind: 'sticker',
      title: readableName(entry.name),
      creator: 'You',
      source: '',
      license: 'Personal',
      data: canvas.toDataURL('image/webp', 0.9),
    };
    if (!validMemory(image)) throw invalid();
    return image;
  } finally {
    bitmap.close();
  }
}

export async function importStickers(files: File[]): Promise<MemoryImage[]> {
  if (files.length > maxCount || files.reduce((sum, f) => sum + f.size, 0) > maxPack) throw tooLarge();
  const entries: StickerFile[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const pack = zipImages(new Uint8Array(await file.arrayBuffer()));
      if (!pack.length) throw invalid();
      entries.push(...pack);
    } else if (raster.test(file.name)) {
      entries.push({
        name: file.name,
        size: file.size,
        read: async () => new Uint8Array(await file.arrayBuffer()),
      });
    } else throw invalid();
    if (entries.length > maxCount) throw tooLarge();
  }
  if (!entries.length) throw invalid();
  if (entries.some((e) => e.size > maxImage) || entries.reduce((sum, e) => sum + e.size, 0) > maxPack)
    throw tooLarge();
  const images: MemoryImage[] = [];
  for (const entry of entries) images.push(await sticker(entry));
  return images;
}
