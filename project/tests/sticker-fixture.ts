// SPDX-License-Identifier: AGPL-3.0-or-later
import { crc32, deflateRawSync } from 'node:zlib';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
interface Entry {
  path: string;
  bytes?: Buffer;
  deflate?: boolean;
  declared?: number;
}
export function archive(entries: Entry[]) {
  const locals: Buffer[] = [],
    index: Buffer[] = [];
  let offset = 0;
  for (const { path, bytes = png, deflate, declared } of entries) {
    const name = Buffer.from(path);
    const payload = deflate ? deflateRawSync(bytes) : bytes;
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20);
    common.writeUInt16LE(deflate ? 8 : 0, 4);
    common.writeUInt32LE(crc32(bytes), 10);
    common.writeUInt32LE(payload.length, 14);
    common.writeUInt32LE(declared ?? bytes.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.alloc(4);
    local.writeUInt32LE(0x04034b50);
    const header = Buffer.alloc(6);
    header.writeUInt32LE(0x02014b50);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    locals.push(local, common, name, payload);
    index.push(header, common, tail, name);
    offset += 30 + name.length + payload.length;
  }
  const directory = Buffer.concat(index);
  const footer = Buffer.alloc(22);
  footer.writeUInt32LE(0x06054b50);
  footer.writeUInt16LE(entries.length, 8);
  footer.writeUInt16LE(entries.length, 10);
  footer.writeUInt32LE(directory.length, 12);
  footer.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, footer]);
}
