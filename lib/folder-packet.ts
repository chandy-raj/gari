// SPDX-License-Identifier: AGPL-3.0-or-later
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';

const utf8 = new TextEncoder();
const namespace = utf8.encode('gari/folder/v1');
const bucket = 4096;
const nonceLength = 24;
const overhead = nonceLength + 16;
export const packetPattern = /^[0-9a-f]{64}\.bin$/;
export const invalidFolder = () =>
  new Error('Check the key and restore any missing or damaged folder files.');
const hex = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice())), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
const filename = async (packet: Uint8Array) => (await hex(packet)) + '.bin';

export async function folderCipher(secret: string) {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(secret.trim())) throw Error('Enter the saved folder key.');
  const raw = Uint8Array.from(atob(secret.trim()), (char) => char.charCodeAt(0));
  if (raw.length !== 32 || btoa(String.fromCharCode(...raw)) !== secret.trim())
    throw Error('Enter the saved folder key.');
  const input = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
  raw.fill(0);
  const material = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: namespace, info: utf8.encode('changes') },
      input,
      256,
    ),
  );
  const id = 'folder:' + (await hex(material));
  let closed = false;
  function seal(parents: string[], delta: Uint8Array) {
    if (closed) throw invalidFolder();
    const paths = utf8.encode(JSON.stringify(parents));
    const size = 8 + paths.length + delta.length;
    const padded = new Uint8Array(Math.ceil((size + overhead) / bucket) * bucket - overhead);
    const header = new DataView(padded.buffer);
    header.setUint32(0, paths.length);
    header.setUint32(4, delta.length);
    padded.set(paths, 8);
    padded.set(delta, 8 + paths.length);
    const nonce = crypto.getRandomValues(new Uint8Array(nonceLength));
    const packet = new Uint8Array(padded.length + overhead);
    packet.set(nonce);
    packet.set(xchacha20poly1305(material, nonce, namespace).encrypt(padded), nonceLength);
    return packet;
  }
  async function open(name: string, packet: Uint8Array) {
    if (closed || !packet.length || packet.length % bucket !== 0 || name !== (await filename(packet)))
      throw invalidFolder();
    try {
      const clear = xchacha20poly1305(material, packet.slice(0, nonceLength), namespace).decrypt(
        packet.slice(nonceLength),
      );
      const header = new DataView(clear.buffer, clear.byteOffset, clear.length);
      const offset = 8 + header.getUint32(0);
      const end = offset + header.getUint32(4);
      if (offset >= end || end > clear.length) throw invalidFolder();
      const parents: unknown = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(clear.slice(8, offset)),
      );
      if (!Array.isArray(parents) || !parents.every((p) => typeof p === 'string' && packetPattern.test(p)))
        throw invalidFolder();
      return { parents: parents as string[], delta: clear.slice(offset, end) };
    } catch {
      throw invalidFolder();
    }
  }
  return {
    id,
    filename,
    seal,
    open,
    close: () => {
      closed = true;
      material.fill(0);
    },
  };
}
