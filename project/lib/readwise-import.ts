// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from './db';
import { pageUrl, type Annotation, type Color } from './model';

export const locations = ['new', 'later', 'shortlist', 'archive', 'feed'] as const;
export type Location = (typeof locations)[number];
export type ImportedState = {
  imported: Record<string, string>;
  fingerprints: Record<string, string>;
  readerParents: Record<string, { id: string; location: Location }>;
  waiting: Record<string, Remote[]>;
};
type Remote = Record<string, unknown>;
const isObject = (v: unknown): v is Remote => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const id = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v)
    ? String(v)
    : typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v)
      ? v
      : '';
function names(v: unknown) {
  const values = Array.isArray(v)
    ? v
    : isObject(v)
      ? Object.entries(v).map(([k, item]) => (isObject(item) ? item.name || k : k))
      : [];
  return [...new Set(values.map((item) => (isObject(item) ? str(item.name) : str(item))).filter(Boolean))];
}
export async function hash(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
}
export function matchKey(row: Annotation) {
  return hash(
    JSON.stringify([
      pageUrl(row.url),
      row.anchor?.quote.exact.normalize('NFKC').trim().replace(/\s+/gu, ' ') ?? '',
    ]),
  );
}
const colors: Record<string, Color> = {
  yellow: 'ochre',
  orange: 'clay',
  pink: 'clay',
  green: 'moss',
  blue: 'fjord',
  purple: 'fjord',
};
function anchor(text: string, offset: number): Annotation['anchor'] {
  return {
    quote: { type: 'TextQuoteSelector', exact: text, prefix: '', suffix: '' },
    position: { type: 'TextPositionSelector', start: offset, end: offset + text.length },
  };
}
function firstUrl(...candidates: unknown[]) {
  for (const value of candidates) {
    if (typeof value !== 'string' || !value) continue;
    try {
      return pageUrl(value);
    } catch {
      continue;
    }
  }
  return '';
}
function date(...values: unknown[]) {
  for (const v of values)
    if (typeof v === 'string' && Number.isFinite(Date.parse(v))) return new Date(v).toISOString();
  return new Date().toISOString();
}
export function parsePage(value: unknown) {
  if (
    !isObject(value) ||
    !Array.isArray(value.results) ||
    !value.results.every(isObject) ||
    (value.nextPageCursor != null && typeof value.nextPageCursor !== 'string')
  )
    throw Error('Unexpected response');
  return { results: value.results as Remote[], cursor: str(value.nextPageCursor) };
}
export async function mergePage(
  state: ImportedState,
  results: Remote[],
  location: Location | undefined,
  checkpoint: (count: number) => Promise<void>,
) {
  const existing = await db.annotations.toArray();
  const byId = new Map(existing.map((row) => [row.id, row]));
  const byHash = new Map<string, Annotation>();
  for (const row of existing) {
    if (!/^https?:/i.test(row.url)) continue;
    try {
      byHash.set(await matchKey(row), row);
    } catch {
      continue;
    }
  }
  const changed = new Map<string, Annotation>();
  async function add(row: Annotation) {
    const key = await matchKey(row);
    const prior = byId.get(state.imported[row.id] ?? row.id) ?? byHash.get(key);
    const uid = row.id;
    state.imported[uid] = prior?.id ?? uid;
    if (prior?.private) return undefined;
    if (prior) {
      // Never replace an independently saved note or an edit made since the previous import.
      if (prior.id !== uid || !['Reader', 'Readwise'].includes(prior.source ?? '')) return prior;
      const last = state.fingerprints[uid];
      if (last && last !== (await hash(JSON.stringify(prior)))) return prior;
      row = { ...prior, ...row, created: prior.created };
      if (JSON.stringify(prior) === JSON.stringify(row)) return prior;
    }
    state.fingerprints[uid] = await hash(JSON.stringify(row));
    byHash.set(key, row);
    byId.set(uid, row);
    changed.set(uid, row);
    return row;
  }
  if (!location) {
    for (const book of results) {
      if (book.is_deleted) continue;
      const bookId = id(book.user_book_id);
      const url = firstUrl(
        book.source_url,
        book.readwise_url,
        bookId ? 'https://readwise.io/bookreview/' + bookId : '',
      );
      if (!url) continue;
      const title = str(book.title) || str(book.readable_title) || url;
      for (const item of list(book.highlights)) {
        const text = str(item.text);
        if (!text || !id(item.id) || item.is_deleted || item.is_discard) continue;
        const color = colors[str(item.color)] ?? 'ochre';
        const offset =
          item.location_type === 'offset' && typeof item.location === 'number'
            ? Math.max(0, item.location)
            : 0;
        await add({
          id: 'readwise-' + id(item.id),
          source: 'Readwise',
          url,
          title,
          author: str(book.author),
          note: str(item.note),
          book: book.category === 'books' || book.source === 'kindle' ? title : undefined,
          created: date(item.highlighted_at, item.created_at),
          tags: [...new Set([...names(book.book_tags), ...names(item.tags)])],
          color,
          location: item.location == null ? undefined : String(item.location),
          anchor: anchor(text, offset),
        });
      }
    }
  } else {
    for (const item of results) {
      if (item.location && item.location !== location) continue;
      const uid = id(item.id);
      if (!uid) continue;
      if (item.category === 'highlight' && id(item.parent_id)) {
        const key = 'doc-' + id(item.parent_id);
        const waiting = (state.waiting[key] ??= []);
        const child = {
          id: uid,
          content: str(item.content) || str(item.text) || str(item.title),
          highlight_offset: item.highlight_offset,
          notes: str(item.notes),
          tags: names(item.tags),
          created_at: str(item.created_at),
          location,
        };
        const index = waiting.findIndex((v) => v.id === uid);
        if (index < 0) waiting.push(child);
        else waiting[index] = child;
        continue;
      }
      if (item.parent_id || item.category === 'note') continue;
      const url = firstUrl(item.source_url, item.url);
      if (!url) continue;
      const title = str(item.title) || url;
      const parent = await add({
        id: 'reader-' + uid,
        source: 'Reader',
        title,
        url,
        author: str(item.author),
        note: str(item.notes),
        tags: names(item.tags),
        color: 'ochre',
        book: item.category === 'epub' ? title : undefined,
        created: date(item.saved_at, item.created_at),
        later: location === 'later',
        unread: location === 'new',
        location,
      });
      if (parent) state.readerParents['doc-' + uid] = { id: parent.id, location };
    }
    for (const [key, children] of Object.entries(state.waiting)) {
      const ref = state.readerParents[key];
      if (!ref || ref.location !== location) continue;
      const parent = byId.get(ref.id);
      if (!parent || parent.private) continue;
      for (const child of children) {
        const exact = str(child.content);
        if (!exact || child.location !== location) continue;
        const start = typeof child.highlight_offset === 'number' ? Math.max(0, child.highlight_offset) : 0;
        await add({
          id: 'reader-' + id(child.id),
          url: parent.url,
          title: parent.title,
          author: parent.author,
          book: parent.book,
          source: 'Reader',
          parentId: parent.id,
          tags: names(child.tags),
          created: date(child.created_at),
          note: str(child.notes),
          color: 'ochre',
          anchor: anchor(exact, start),
        });
      }
      delete state.waiting[key];
    }
  }
  if (!changed.size) return checkpoint(0);
  const originals = new Map(existing.map((row) => [row.id, row]));
  // Persist the page and cursor together. A worker can disappear at any await.
  await db.transaction('rw', db.annotations, db.table('settings'), async () => {
    const ids = [...changed.keys()];
    const current = await db.annotations.bulkGet(ids);
    const safe = ids.flatMap((key, index) =>
      JSON.stringify(current[index]) === JSON.stringify(originals.get(key)) ? [changed.get(key)!] : [],
    );
    await db.annotations.bulkPut(safe);
    await checkpoint(safe.length);
  });
}
