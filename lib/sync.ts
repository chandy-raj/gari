// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1AuthPrefix } from './v1-compat';
import * as Y from 'yjs';
import { colors, type Annotation } from './model';

export function validateServer(input: string) {
  const url = new URL(input);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('Use HTTPS or a local server.');
  }
  return url.href.replace(/\/$/, '');
}

function base64(input: Uint8Array) {
  let text = '';
  for (let i = 0; i < input.length; i += 8192) {
    text += String.fromCharCode(...input.subarray(i, i + 8192));
  }
  return btoa(text);
}

export function generateSecret() {
  return base64(crypto.getRandomValues(new Uint8Array(32)));
}

export async function importSecret(value: string) {
  const raw = Uint8Array.from(atob(value.trim()), char => char.charCodeAt(0));
  if (raw.length !== 32) throw new Error('Enter your 32-byte sync key.');
  const verifier = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, verifier };
}

const aad = (scope: string) => new TextEncoder().encode(v1AuthPrefix + scope);
export async function encrypt(key: CryptoKey, scope: string, bytes: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: aad(scope)}, key, bytes.slice());
  return base64(iv) + base64(new Uint8Array(body));
}

export async function decrypt(key: CryptoKey, scope: string, value: string) {
  const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: aad(scope),
  }, key, bytes.slice(12));
  return new Uint8Array(plain);
}

// Only explicitly selected text and metadata are eligible for sync.
const fields = ['url', 'title', 'color', 'created', 'anchor', 'collection', 'later', 'source',
  'author', 'location', 'description', 'collections', 'book', 'kindleUrl', 'parentId',
  'unread', 'pin', 'updated', 'private', 'mark', 'destination', 'arrowLabel', 'symbol', 'meaning', 'reflection', 'sticky', 'pdfPage', 'pdfQuads'] as const;

function replaceText(text: Y.Text, value: string) {
  const previous = text.toString();
  if (previous === value) return;
  // Retain existing CRDT identities outside the edited span, including astral characters.
  const left = Array.from(previous);
  const right = Array.from(value);
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  let suffix = 0;
  while (suffix < Math.min(left.length, right.length) - start &&
    left[left.length - suffix - 1] === right[right.length - suffix - 1]) suffix++;
  const offset = left.slice(0, start).join('').length;
  const count = left.slice(start, left.length - suffix).join('').length;
  if (count) text.delete(offset, count);
  const inserted = right.slice(start, right.length - suffix).join('');
  if (inserted) text.insert(offset, inserted);
}

function write(doc: Y.Doc, row: Annotation) {
  const ids = doc.getMap<boolean>('ids');
  if (!ids.has(row.id)) ids.set(row.id, true);
  const map = doc.getMap('item:' + row.id);
  for (const field of fields) {
    if (JSON.stringify(map.get(field)) === JSON.stringify(row[field])) continue;
    if (row[field] === undefined) map.delete(field);
    else map.set(field, row[field]);
  }
  const tags = doc.getMap<boolean>('tags:' + row.id);
  for (const tag of tags.keys()) if (!row.tags.includes(tag)) tags.delete(tag);
  for (const tag of row.tags) if (!tags.has(tag)) tags.set(tag, true);
  replaceText(doc.getText('note:' + row.id), row.note);
}

function materialize(doc: Y.Doc, local: Map<string, Annotation>) {
  const rows: Annotation[] = [];
  for (const id of doc.getMap<boolean>('ids').keys()) {
    const map = doc.getMap('item:' + id);
    const row = { ...local.get(id), id, note: doc.getText('note:' + id).toString(),
      tags: [...doc.getMap('tags:' + id).keys()].sort() } as Annotation;
    for (const field of fields) {
      if (map.has(field)) Object.assign(row, { [field]: map.get(field) });
      else delete row[field];
    }
    if (!id || typeof row.title !== 'string' || typeof row.created !== 'string' ||
      !colors.includes(row.color) || !/^https?:\/\//i.test(row.url)) {
      throw new Error('Invalid synced annotation. Sync paused.');
    }
    rows.push(row);
  }
  return rows;
}

function sameRecord(a: Annotation, b: Annotation) {
  return a.note === b.note && JSON.stringify([...a.tags].sort()) === JSON.stringify(b.tags) &&
    fields.every(field => JSON.stringify(a[field]) === JSON.stringify(b[field]));
}

// The previous local document is the common ancestor. Translate local offline edits
// before merging remote updates, or stale local fields could revert a remote change.
export function reconcile(previous: Uint8Array | undefined, rows: Annotation[], remote: Uint8Array[]) {
  const doc = new Y.Doc();
  if (previous) Y.applyUpdate(doc, previous);
  else for (const update of remote) Y.applyUpdate(doc, update);
  const local = new Map(rows.map(row => [row.id, row]));
  const first = previous ? new Map<string, Annotation>() :
    new Map(materialize(doc, new Map()).map(row => [row.id, row]));
  const patches: Uint8Array[] = [];
  const collect = (update: Uint8Array) => patches.push(update);
  doc.on('update', collect);
  doc.transact(() => {
    const ids = doc.getMap<boolean>('ids');
    if (previous) for (const id of ids.keys()) if (!local.has(id)) ids.delete(id);
    for (const row of rows) {
      const existing = first.get(row.id);
      if (!existing) write(doc, row);
      else if (!sameRecord(row, existing)) {
        const copy = { ...row, id: crypto.randomUUID() };
        local.delete(row.id);
        local.set(copy.id, copy);
        write(doc, copy);
      }
    }
  });
  doc.off('update', collect);
  if (previous) for (const update of remote) Y.applyUpdate(doc, update);
  const result = {
    rows: materialize(doc, local),
    update: Y.encodeStateAsUpdate(doc),
    patch: patches.length ? Y.mergeUpdates(patches) : undefined,
  };
  doc.destroy();
  return result;
}
