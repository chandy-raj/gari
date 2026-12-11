// SPDX-License-Identifier: AGPL-3.0-or-later
import { db, getSetting, setSetting } from './db';
import { type Annotation, pageUrl } from './model';
import { type Pack, type WordEntry, lookup, verify } from './study-dictionary';
import { singleWord } from './study-word';
const catalog = 'study-packs-v1',
  wordList = 'study-words-v1';
const settings = db.table<{ id: string; value: unknown }>('settings');
function change<T>(key: string, update: (items: T[]) => T[]) {
  return db.transaction('rw', settings, async () => {
    const next = update((await getSetting<T[]>(key)) ?? []);
    await setSetting(key, next);
    return next;
  });
}
export async function installed() {
  return (await getSetting<Pack[]>(catalog)) ?? [];
}
export async function install(pack: Pack) {
  verify(pack);
  return change<Pack>(catalog, (list) => {
    const current = list.find((item) => item.id === pack.id);
    if (current) {
      if (current.edition >= pack.edition) throw Error('This edition or a newer one is already installed.');
      if (
        ['source', 'language', 'attribution', 'license'].some(
          (key) => current[key as keyof Pack] !== pack[key as keyof Pack],
        )
      )
        throw Error('The source, language or rights changed. Keep the current pack.');
    }
    const next = current ? list.map((item) => (item.id === pack.id ? pack : item)) : [...list, pack];
    if (next.length > 12 || new TextEncoder().encode(JSON.stringify(next)).length > 24 * 1024 * 1024)
      throw Error('Pack storage limit reached. Remove an unused pack.');
    return next;
  });
}
export async function sortPacks(id: string, delta: number) {
  return change<Pack>(catalog, (list) => {
    const at = list.findIndex((item) => item.id === id);
    if (at >= 0) {
      const [item] = list.splice(at, 1);
      list.splice(Math.max(0, at + delta), 0, item!);
    }
    return list;
  });
}
export async function removePack(id: string) {
  return change<Pack>(catalog, (list) => list.filter((pack) => pack.id !== id));
}
export interface SavedWord {
  url: string;
  title: string;
  word: string;
  entry?: WordEntry;
  source?: string;
  edition?: number;
  license?: string;
  attribution?: string;
  language?: string;
}
export async function words(url?: string) {
  const list = (await getSetting<SavedWord[]>(wordList)) ?? [];
  return url ? list.filter((item) => item.url === pageUrl(url)) : list;
}
export async function saveWord(input: SavedWord) {
  const word = singleWord(input.word);
  if (!word) throw Error('Choose one word.');
  const next = { ...input, word, url: pageUrl(input.url) };
  return change<SavedWord>(wordList, (list) => [
    next,
    ...list.filter((row) => row.word !== word || row.url !== next.url),
  ]);
}
export async function removeWord(word: SavedWord) {
  return change<SavedWord>(wordList, (list) =>
    list.filter((row) => row.word !== word.word || row.url !== word.url),
  );
}
export async function saveBoxedWord(row: Annotation) {
  if (row.mark !== 'box') return;
  const word = singleWord(row.anchor?.quote.exact ?? '');
  if (!word) return;
  const packs = await installed();
  const pack = packs.find((item) => lookup(item, word).length);
  const entry = pack && lookup(pack, word)[0];
  const next = {
    word,
    url: pageUrl(row.url),
    title: row.title,
    entry,
    source: pack?.source,
    language: pack?.language,
    edition: pack?.edition,
    license: pack?.license,
    attribution: pack?.attribution,
  };
  await change<SavedWord>(wordList, (list) =>
    list.some((item) => item.url === next.url && item.word === word) ? list : [next, ...list],
  );
}
