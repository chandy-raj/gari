// SPDX-License-Identifier: AGPL-3.0-or-later
import Dexie from 'dexie';

export type Sealed = { id: string; lookup?: string; iv: Uint8Array<ArrayBuffer>; box: ArrayBuffer };
export type DeviceKeys = { cipher: CryptoKey; index: CryptoKey };
type RecordValue = Record<string, unknown>;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const error = () =>
  new Error('Local data could not be authenticated. Keep this profile and restore a backup.');
export function keyField(name: string) {
  return name === 'backups' ? 'day' : name === 'pdfs' ? 'url' : 'id';
}
export function valueAt(row: object, key: string) {
  return (row as RecordValue)[key];
}
export function primary(name: string, row: object) {
  const id = valueAt(row, keyField(name));
  if (typeof id !== 'string') throw error();
  return id;
}
export function wait<R>(operation: Promise<R>): Promise<R> {
  return Dexie.currentTransaction ? Dexie.waitFor(operation, 120000) : operation;
}
export async function generateKeys(): Promise<DeviceKeys> {
  if (!crypto.subtle) throw new Error('Encrypted storage requires a secure browser context.');
  const cipher = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const index = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, [
    'sign',
  ]);
  return { cipher, index };
}
export async function blind(keys: DeviceKeys, table: string, field: string, value: unknown) {
  if (typeof value !== 'string') throw error();
  const bytes = await crypto.subtle.sign(
    'HMAC',
    keys.index,
    encoder.encode(JSON.stringify([table, field, value])),
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

// Reject unsupported structured clones before JSON conversion could silently discard
// a field. Optional object properties can be undefined in the older schema.
function checkValue(value: unknown) {
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'string')
    return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (entry === undefined) throw new Error('Unsupported empty list value in local data.');
      checkValue(entry);
    }
    return;
  }
  if (Object.prototype.toString.call(value) === '[object Object]') {
    for (const nested of Object.values(value as RecordValue)) checkValue(nested);
    return;
  }
  throw new Error('Unsupported local data type. The original was preserved.');
}
function json(value: object) {
  checkValue(value);
  return encoder.encode(JSON.stringify(value));
}

// Binary data follows a length-prefixed JSON header. User text never acts as a type marker.
export async function pack(table: string, row: object): Promise<Uint8Array<ArrayBuffer>> {
  if (table !== 'pdfs' && table !== 'syncState') return json(row);
  const extra = { ...row } as RecordValue;
  let parts: Uint8Array[];
  let mime: string | undefined;
  if (table === 'pdfs') {
    const blob = extra.blob as Blob;
    mime = blob.type;
    parts = [new Uint8Array(await blob.arrayBuffer())];
    delete extra.blob;
  } else {
    parts = [extra.update as Uint8Array, ...(extra.pending as Uint8Array[])];
    if (parts.some((part) => Object.prototype.toString.call(part) !== '[object Uint8Array]')) throw error();
    delete extra.update;
    delete extra.pending;
  }
  const info = json({ extra, mime, lengths: parts.map((p) => p.byteLength) });
  const bytes = new Uint8Array(4 + info.length + parts.reduce((sum, p) => sum + p.byteLength, 0));
  new DataView(bytes.buffer).setUint32(0, info.length);
  bytes.set(info, 4);
  let at = 4 + info.length;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}
export function unpack(table: string, bytes: ArrayBuffer) {
  if (table !== 'pdfs' && table !== 'syncState') return JSON.parse(decoder.decode(bytes)) as object;
  let at = 4 + new DataView(bytes).getUint32(0);
  const { extra, mime, lengths } = JSON.parse(decoder.decode(bytes.slice(4, at)));
  const parts = (lengths as number[]).map((size) => {
    at += size;
    return new Uint8Array(bytes.slice(at - size, at));
  });
  if (at !== bytes.byteLength || !parts.length) throw error();
  return table === 'pdfs'
    ? { ...extra, blob: new Blob([parts[0]!], { type: mime }) }
    : { ...extra, update: parts[0], pending: parts.slice(1) };
}
function aad(table: string, record: Pick<Sealed, 'id' | 'lookup'>) {
  return encoder.encode(JSON.stringify(['gari-local-v1', table, record.id, record.lookup ?? null]));
}
export async function seal(keys: DeviceKeys, table: string, row: object): Promise<Sealed> {
  const [id, lookup, plain] = await Promise.all([
    blind(keys, table, 'id', primary(table, row)),
    table === 'annotations' ? blind(keys, table, 'url', valueAt(row, 'url')) : undefined,
    pack(table, row),
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(table, { id, lookup }) },
    keys.cipher,
    plain,
  );
  return lookup ? { id, lookup, iv, box } : { id, iv, box };
}
export async function unseal<T extends object>(keys: DeviceKeys, table: string, record: Sealed): Promise<T> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: record.iv, additionalData: aad(table, record) },
      keys.cipher,
      record.box,
    );
    return unpack(table, plain) as T;
  } catch {
    throw error();
  }
}
