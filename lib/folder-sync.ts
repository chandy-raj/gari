// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from './db';
import { folderCipher, invalidFolder, packetPattern } from './folder-packet';
import { reconcile } from './sync';

type Cipher = Awaited<ReturnType<typeof folderCipher>>;
type Directory = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
type Journal = {
  id: string;
  owner: string;
  revision: number;
  known: string[];
  pending: Uint8Array[];
  update: Uint8Array;
};
const records = db.table<Journal>('syncState');
const conflict = () => new Error('Another tab is syncing. Try again.');
const damaged = () => new Error('Could not write the folder. Changes are saved on this device. Retry sync.');

async function read(handle: FileSystemFileHandle) {
  return new Uint8Array(await (await handle.getFile()).arrayBuffer());
}

// The filename is a hash of ciphertext, so retries have the same name and
// concurrent offline writers never overwrite each other's changes.
async function append(folder: Directory, cipher: Cipher, packet: Uint8Array) {
  const name = await cipher.filename(packet);
  const file = await folder.getFileHandle(name, { create: true });
  const existing = await read(file);
  if (existing.length) {
    await cipher.open(name, existing);
    return name;
  }
  try {
    const stream = await file.createWritable();
    try {
      await stream.write(packet.slice());
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    await cipher.open(name, await read(file));
    return name;
  } catch {
    // An empty file is left behind when createWritable fails on a new handle.
    if ((await file.getFile()).size === 0) await folder.removeEntry(name).catch(() => {});
    throw damaged();
  }
}
async function exchange(folder: Directory, cipher: Cipher, creating: boolean) {
  const before = await records.get(cipher.id);
  const packets = new Map<string, { parents: string[]; delta: Uint8Array }>();
  const awaitingWrite = new Set(await Promise.all((before?.pending ?? []).map(packet => cipher.filename(packet))));
  for await (const [name, handle] of folder.entries()) {
    if (['.DS_Store', 'Thumbs.db', 'desktop.ini'].includes(name)) continue;
    if (!packetPattern.test(name) || handle.kind !== 'file') throw invalidFolder();
    if (creating && !before) throw Error('This folder already contains a library. Choose Join folder.');
    const bytes = await read(handle as FileSystemFileHandle);
    // Retry only an empty placeholder whose exact ciphertext is still journaled
    // locally. Unknown, truncated or altered remote records remain errors.
    if (!bytes.length && awaitingWrite.has(name)) continue;
    packets.set(name, await cipher.open(name, bytes));
  }
  if (before?.known.some((name) => !packets.has(name))) throw invalidFolder();
  if (!creating && !packets.size && !before?.pending.length) throw invalidFolder();
  // Reject an incomplete cloud transfer before writing or changing the library.
  for (const packet of packets.values())
    if (packet.parents.some((parent) => !packets.has(parent))) throw invalidFolder();
  for (const pending of before?.pending ?? []) {
    const name = await append(folder, cipher, pending);
    packets.set(name, await cipher.open(name, pending));
  }
  const heads = new Set(packets.keys());
  for (const packet of packets.values()) for (const parent of packet.parents) heads.delete(parent);
  const known = new Set(before?.known);
  const remote = Array.from(packets)
    .filter(([name]) => !known.has(name))
    .map(([, item]) => item.delta);
  const revision = (before?.revision ?? 0) + 1;
  const result = await db.transaction('rw', db.annotations, records, async () => {
    if ((await records.get(cipher.id))?.revision !== before?.revision) throw conflict();
    const rows = await db.annotations.toArray();
    const next = reconcile(before?.update, rows, remote);
    const original = new Map(rows.map((row) => [row.id, row]));
    const changed = next.rows.filter((row) => JSON.stringify(row) !== JSON.stringify(original.get(row.id)));
    for (const item of next.rows) original.delete(item.id);
    if (changed.length) await db.annotations.bulkPut(changed);
    if (original.size) await db.annotations.bulkDelete([...original.keys()]);
    const delta = next.patch ?? (!packets.size ? next.update : undefined);
    const packet = delta ? cipher.seal([...heads].sort(), delta) : undefined;
    // Keep the exact packet until the closed file has been read back and
    // authenticated. A failed write or crash leaves an encrypted retry record.
    if (packet || remote.length || !before || before.pending.length) {
      await records.put({
        id: cipher.id,
        owner: cipher.id,
        known: [...packets.keys()],
        revision,
        update: next.update,
        pending: packet ? [packet] : [],
      });
    }
    return { packet, count: next.rows.length, changed: !!(changed.length || original.size) };
  });
  if (result.packet) {
    const name = await append(folder, cipher, result.packet);
    await db.transaction('rw', records, async () => {
      const state = await records.get(cipher.id);
      if (!state || state.revision !== revision) throw conflict();
      await records.put({ ...state, known: [...state.known, name], pending: [] });
    });
  }
  return { count: result.count, changed: result.changed };
}

export async function openFolder(root: FileSystemDirectoryHandle, secret: string, create: boolean) {
  const cipher = await folderCipher(secret);
  let fresh = create;
  const sync = async () => {
    const task = async () => {
      const folder = (await root.getDirectoryHandle('gari-sync', { create: fresh })) as Directory;
      const result = await exchange(folder, cipher, fresh);
      fresh = false;
      return result;
    };
    return navigator.locks ? await navigator.locks.request('gari:' + cipher.id, task) : task();
  };
  return { sync, close: cipher.close };
}
