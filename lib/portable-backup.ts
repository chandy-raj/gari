// SPDX-License-Identifier: AGPL-3.0-or-later
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import type { createVault } from './vault';
import { pack, primary, unpack } from './vault-codec';
import { validateBackup, safeUrl } from './migration-common';
import { verify, type Pack } from './study-dictionary';

type Library = ReturnType<typeof createVault>;
const stores = ['annotations', 'captures', 'pdfs', 'outlines', 'settings'] as const;
type Name = (typeof stores)[number];
const settings = new Set([
  'collections',
  'library-tags',
  'annotation-meanings',
  'pinned-searches',
  'study-words-v1',
  'study-packs-v1',
  'reader-lenses-v1',
  'reader-lens-choice',
]);
const include = (id: string) => settings.has(id) || /^synthesis-[0-9a-f]{64}$/.test(id);
const recordLimit = 250000;
const magic = new TextEncoder().encode('GARI-BACKUP-1\n');
export const archiveLimit = 128 * 1024 * 1024;
const bad = () => Error('This backup is damaged or the passphrase is incorrect.');
const tooBig = () => Error('This backup exceeds 128 MB. Keep the original profile and export separately.');
async function keyFor(password: string, salt: Uint8Array) {
  if (password.trim().length < 12) throw Error('Use a passphrase of at least 12 characters.');
  const bytes = new TextEncoder().encode(password.normalize('NFC'));
  try {
    return await argon2idAsync(bytes, salt, { m: 65536, t: 3, p: 1, dkLen: 32, asyncTick: 8 });
  } finally {
    bytes.fill(0);
  }
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}
function checkSetting(id: string, value: unknown) {
  if (!include(id)) throw bad();
  switch (id) {
    case 'pinned-searches':
    case 'library-tags':
    case 'collections':
      if (!strings(value)) throw bad();
      break;
    case 'annotation-meanings':
      if (!value || typeof value !== 'object' || Array.isArray(value) || !strings(Object.values(value)))
        throw bad();
      break;
    case 'study-packs-v1':
      if (!Array.isArray(value) || value.length > 12) throw bad();
      for (const item of value) verify(item as Pack);
      break;
    case 'reader-lenses-v1':
      if (
        !Array.isArray(value) ||
        !value.every(
          (l) =>
            l &&
            typeof l.name === 'string' &&
            Array.isArray(l.questions) &&
            l.questions.length >= 3 &&
            l.questions.length <= 5 &&
            l.questions.every((p: unknown) => strings(p) && p.length === 2),
        )
      )
        throw bad();
      break;
    case 'study-words-v1':
      if (
        !Array.isArray(value) ||
        !value.every(
          (w) =>
            w &&
            typeof w.word === 'string' &&
            typeof w.title === 'string' &&
            typeof w.url === 'string' &&
            safeUrl(w.url) &&
            (!w.entry ||
              (typeof w.entry.meaning === 'string' && (!w.entry.synonyms || strings(w.entry.synonyms)))),
        )
      )
        throw bad();
      break;
    default:
      if (typeof value !== 'string') throw bad();
  }
}
function check(name: Name, row: object) {
  const id = primary(name, row);
  const data = row as Record<string, unknown>;
  if (!id) throw bad();
  if (name === 'annotations') {
    const entry = validateBackup(row);
    // Possession of an archive never enables scheduled visits or publishing.
    delete entry.watch;
    delete entry.shared;
  }
  if (
    name === 'captures' &&
    (!safeUrl(String(data.url)) || !/^data:image\/(webp|png|jpeg);base64,/i.test(String(data.image)))
  )
    throw bad();
  if (name === 'pdfs' && (!safeUrl(id) || !(data.blob instanceof Blob))) throw bad();
  if (name === 'outlines') {
    if (
      typeof data.title !== 'string' ||
      !Number.isSafeInteger(data.revision) ||
      !Array.isArray(data.items) ||
      !data.items.every(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.text === 'string' &&
          ['heading', 'text', 'page', 'highlight', 'note'].includes(item.kind) &&
          Number.isSafeInteger(item.depth) &&
          item.depth >= 0 &&
          (!item.source ||
            (safeUrl(item.source.url) &&
              typeof item.source.title === 'string' &&
              typeof item.source.note === 'string' &&
              (item.source.author == null || typeof item.source.author === 'string'))),
      )
    )
      throw bad();
  }
  if (name === 'settings') checkSetting(id, data.value);
}
export async function saveLibrary(vault: Library, password: string) {
  const tables = stores.map((name) => vault.table(name));
  const groups = await vault.transaction('r', ...tables, async () => {
    const data: object[][] = [];
    for (const t of tables) data.push(await t.toArray());
    return data;
  });
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  for (const [index, name] of stores.entries())
    for (const row of groups[index]!) {
      if (name === 'settings' && !include(primary(name, row))) continue;
      if (pieces.length / 2 >= recordLimit)
        throw Error('This backup exceeds 250,000 records. Keep the original profile.');
      check(name, row);
      const bytes = await pack(name, row);
      const header = new Uint8Array(5);
      header[0] = index;
      new DataView(header.buffer).setUint32(1, bytes.length);
      total += 5 + bytes.length;
      if (total + magic.length + 56 > archiveLimit) throw tooBig();
      pieces.push(header, bytes);
    }
  if (!total) throw Error('Save an item before creating a backup.');
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    nonce = crypto.getRandomValues(new Uint8Array(24));
  const key = await keyFor(password, salt);
  const plain = new Uint8Array(total);
  let at = 0;
  try {
    for (const piece of pieces) {
      plain.set(piece, at);
      at += piece.length;
      piece.fill(0);
    }
    const encrypted = xchacha20poly1305(key, nonce, magic).encrypt(plain);
    const file = new Uint8Array(magic.length + 40 + encrypted.length);
    file.set(magic);
    file.set(salt, magic.length);
    file.set(nonce, magic.length + 16);
    file.set(encrypted, magic.length + 40);
    return file;
  } finally {
    key.fill(0);
    plain.fill(0);
  }
}
export async function restoreLibrary(
  vault: Library,
  file: Uint8Array,
  password: string,
  eligible: () => boolean = () => true,
) {
  if (file.length > archiveLimit) throw tooBig();
  if (file.length <= magic.length + 56 || !magic.every((b, i) => file[i] === b)) throw bad();
  const key = await keyFor(password, file.slice(magic.length, magic.length + 16));
  const groups = stores.map(() => [] as object[]);
  let plain: Uint8Array | undefined,
    count = 0;
  try {
    plain = xchacha20poly1305(key, file.slice(magic.length + 16, magic.length + 40), magic).decrypt(
      file.subarray(magic.length + 40),
    );
    const view = new DataView(plain.buffer, plain.byteOffset, plain.length);
    for (let at = 0; at < plain.length;) {
      const ix = plain[at]!,
        name = stores[ix],
        size = view.getUint32(at + 1);
      at += 5;
      if (!name || size === 0 || at + size > plain.length || ++count > recordLimit) throw bad();
      const row = unpack(name, plain.slice(at, at + size).buffer);
      check(name, row);
      groups[ix]!.push(row);
      at += size;
    }
    if (!count) throw bad();
  } catch {
    throw bad();
  } finally {
    key.fill(0);
    plain?.fill(0);
  }
  const tables = stores.map((name) => vault.table(name));
  // Empty annotations alone do not imply an unused profile. A prior account,
  // integration or pending journal must never receive restored content.
  const guards = (['syncState', 'backups', 'readings', 'members', 'drafts'] as const).map((name) =>
    vault.table(name),
  );
  return vault.transaction('rw', ...tables, ...guards, async () => {
    for (const table of [...tables, ...guards]) {
      if (await table.count())
        throw Error(
          'Restore offline to an empty library in a new profile without accounts or integrations. Your existing data is unchanged.',
        );
    }
    for (const [ix, table] of tables.entries()) {
      const rows = groups[ix]!;
      for (let i = 0; i < rows.length; i += 256) {
        if (!eligible()) throw Error('Stay offline and keep Restore open. Your library is unchanged.');
        await table.bulkAdd(rows.slice(i, i + 256));
      }
    }
    if (!eligible()) throw Error('Stay offline and keep Restore open. Your library is unchanged.');
    return count;
  });
}
