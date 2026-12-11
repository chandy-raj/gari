// SPDX-License-Identifier: AGPL-3.0-or-later
import { singleWord } from './study-word';
export interface WordEntry {
  word: string;
  meaning: string;
  part?: string;
  pronunciation?: string;
  example?: string;
  synonyms?: string[];
  forms?: string[];
}
export interface Pack {
  id: string;
  name: string;
  language: string;
  source: string;
  edition: number;
  license: string;
  attribution: string;
  notices?: string;
  entries: WordEntry[];
}
// Original, deliberately small reader examples, distributed with the application.
// No third-party dictionary data, remotely supplied code or provider URLs.
const own = {
  edition: 1,
  license: 'AGPL-3.0-or-later',
  attribution: 'Gari contributors',
  source: 'Gari field glossary',
};
export const bundled: Pack[] = [
  {
    ...own,
    id: 'gari-en',
    name: 'English · Field notes',
    language: 'en',
    entries: [
      {
        word: 'moss',
        part: 'noun',
        pronunciation: '/mɒs/',
        meaning: 'A small green plant that grows in soft patches and has no true roots.',
        forms: ['mosses'],
        example: 'Moss covers the shaded stone.',
      },
      {
        word: 'shade',
        part: 'noun',
        pronunciation: '/ʃeɪd/',
        meaning: 'An area screened from direct light.',
        synonyms: ['shadow'],
        forms: ['shades'],
        example: 'The leaves cast a patch of shade.',
      },
      {
        word: 'leaf',
        part: 'noun',
        pronunciation: '/liːf/',
        meaning: 'A part of a plant that usually gathers light to make food.',
        forms: ['leaves'],
        example: 'A beetle crossed the leaf.',
      },
      {
        word: 'water',
        part: 'noun',
        pronunciation: '/ˈwɔːtə/',
        meaning: 'The liquid that falls as rain and fills rivers and lakes.',
      },
      {
        word: 'water',
        part: 'verb',
        meaning: 'To supply a plant with moisture.',
        forms: ['waters', 'watered', 'watering'],
        example: 'Water the seedlings before noon.',
      },
      {
        word: 'forest',
        part: 'noun',
        meaning: 'An area covered mainly by trees.',
        forms: ['forests'],
        synonyms: ['woodland'],
      },
      { word: 'garden', part: 'noun', meaning: 'A place where people grow plants.', forms: ['gardens'] },
      {
        word: 'lens',
        part: 'noun',
        meaning: 'A shaped transparent object that bends light to form an image.',
        forms: ['lenses'],
      },
      {
        word: 'deep',
        part: 'adjective',
        meaning: 'Extending a long way below a surface or inward from an edge.',
        forms: ['deeper', 'deepest'],
      },
      {
        word: 'hold',
        part: 'verb',
        meaning: 'To keep something in place or retain it.',
        forms: ['holds', 'held', 'holding'],
        synonyms: ['retain', 'keep'],
      },
      {
        word: 'tree',
        part: 'noun',
        meaning: 'A tall woody plant with a trunk and branches.',
        forms: ['trees'],
      },
      {
        word: 'fern',
        part: 'noun',
        meaning: 'A plant with divided leaves that reproduces by spores.',
        forms: ['ferns'],
      },
      {
        word: 'feather',
        part: 'noun',
        meaning: 'A light covering that grows from a bird’s skin.',
        forms: ['feathers'],
      },
      { word: 'quill', part: 'noun', meaning: 'A large feather, or a pen made from one.', forms: ['quills'] },
      {
        word: 'reading',
        part: 'noun',
        meaning: 'The act of making sense of written words.',
        forms: ['readings'],
      },
      {
        word: 'highlight',
        part: 'verb',
        meaning: 'To draw attention to something by marking it.',
        forms: ['highlights', 'highlighted', 'highlighting'],
        synonyms: ['emphasize'],
      },
      {
        word: 'evidence',
        part: 'noun',
        meaning: 'Information that helps establish whether a claim is true.',
      },
      {
        word: 'passage',
        part: 'noun',
        meaning: 'A short section of a written work.',
        forms: ['passages'],
        synonyms: ['excerpt'],
      },
      {
        word: 'annotation',
        part: 'noun',
        meaning: 'A comment added to a particular part of a text or image.',
        forms: ['annotations'],
      },
      {
        word: 'example',
        part: 'noun',
        meaning: 'An individual case that illustrates an idea.',
        forms: ['examples'],
      },
      { word: 'word', part: 'noun', meaning: 'A unit of language that carries meaning.', forms: ['words'] },
    ],
  },
  {
    ...own,
    id: 'gari-kn',
    name: 'Kannada → English · Field notes',
    language: 'kn',
    entries: [
      { word: 'ಗರಿ', part: 'noun', meaning: 'Feather.', pronunciation: 'gari' },
      { word: 'ನೀರು', part: 'noun', meaning: 'Water.', pronunciation: 'nīru' },
      { word: 'ಮರ', part: 'noun', meaning: 'Tree.', pronunciation: 'mara', forms: ['ಮರಗಳು'] },
      { word: 'ಕಾಡು', part: 'noun', meaning: 'Forest.', pronunciation: 'kāḍu' },
      { word: 'ಹೂವು', part: 'noun', meaning: 'Flower.', pronunciation: 'hūvu' },
      { word: 'ಎಲೆ', part: 'noun', meaning: 'Leaf.', pronunciation: 'ele', forms: ['ಎಲೆಗಳು'] },
      { word: 'ಮಳೆ', part: 'noun', meaning: 'Rain.', pronunciation: 'maḷe' },
      { word: 'ನೆರಳು', part: 'noun', meaning: 'Shadow or shade.', pronunciation: 'neraḷu' },
      { word: 'ಪುಸ್ತಕ', part: 'noun', meaning: 'Book.', pronunciation: 'pustaka' },
      { word: 'ಪದ', part: 'noun', meaning: 'Word.', pronunciation: 'pada' },
    ],
  },
];
const limit = 8 * 1024 * 1024;
const format = 'gari-dictionary/1';
const bytes = (text: string) => new TextEncoder().encode(text);
export function sizeOf(pack: Pack) {
  return bytes(JSON.stringify(pack)).byteLength;
}
function text(value: unknown, max = 240): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    !/[\p{Cc}\p{Cf}<>]/u.test(value)
  );
}
function shape(value: unknown, fields: string[]) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => fields.includes(key))
  );
}
export function verify(candidate: unknown): Pack {
  const bad = () => {
    throw Error('Invalid dictionary format, size or license.');
  };
  const pack = candidate as Pack;
  if (
    !shape(pack, [
      'id',
      'name',
      'language',
      'source',
      'edition',
      'license',
      'attribution',
      'notices',
      'entries',
    ]) ||
    (pack.notices !== undefined &&
      (typeof pack.notices !== 'string' ||
        !pack.notices.trim() ||
        pack.notices.length > 65536 ||
        /[\p{Cc}\p{Cf}<>]/u.test(pack.notices.replace(/[\r\n\t]/g, '')))) ||
    !text(pack.id, 64) ||
    !/^[a-z][a-z0-9-]*$/.test(pack.id) ||
    !text(pack.name, 100) ||
    !text(pack.source, 300) ||
    !text(pack.language, 30) ||
    !/^[a-z]{2,3}(-[a-zA-Z]{2,8})*$/.test(pack.language) ||
    !Number.isSafeInteger(pack.edition) ||
    pack.edition < 1 ||
    !['CC0-1.0', 'CC-BY-4.0', 'AGPL-3.0-or-later'].includes(pack.license) ||
    !text(pack.attribution, 500) ||
    !Array.isArray(pack.entries) ||
    !pack.entries.length ||
    pack.entries.length > 25000
  )
    bad();
  for (const entry of pack.entries) {
    if (
      !shape(entry, ['word', 'part', 'pronunciation', 'meaning', 'example', 'synonyms', 'forms']) ||
      !text(entry.word, 100) ||
      !singleWord(entry.word) ||
      !text(entry.meaning, 1600) ||
      [entry.part, entry.pronunciation, entry.example].some((v) => v !== undefined && !text(v, 600))
    )
      bad();
    for (const values of [entry.forms, entry.synonyms]) {
      if (
        values !== undefined &&
        (!Array.isArray(values) ||
          values.length > 80 ||
          values.some((v) => !text(v, 100) || (values === entry.forms && !singleWord(v))))
      )
        bad();
    }
  }
  if (sizeOf(pack) > limit) bad();
  // The names of built-in packs are reserved. An import may not impersonate an official update.
  if (pack.id.startsWith('gari-') && !bundled.some((item) => JSON.stringify(item) === JSON.stringify(pack)))
    bad();
  return pack;
}
const indexes = new WeakMap<Pack, Map<string, WordEntry[]>>();
export function lookup(pack: Pack, raw: string) {
  const word = singleWord(raw);
  if (!word) return [];
  let index = indexes.get(pack);
  if (!index) {
    index = new Map();
    for (const entry of pack.entries) {
      for (const term of new Set([entry.word, ...(entry.forms ?? [])].map(singleWord))) {
        const matches = index.get(term) ?? [];
        matches.push(entry);
        index.set(term, matches);
      }
    }
    indexes.set(pack, index);
  }
  const exact = index.get(word);
  if (exact || !/^en(?:-|$)/.test(pack.language)) return exact ?? [];
  // Prefer explicitly listed irregular forms over ordinary English endings.
  const forms = [word.replace(/ies$/, 'y'), word.replace(/(s|x|z|ch|sh)es$/, '$1'), word.replace(/s$/, '')];
  if (/(ing|ed)$/.test(word)) {
    const stem = word.replace(/(ing|ed)$/, '');
    forms.push(stem, stem + 'e', stem.replace(/([^aeiou])\1$/, '$1'));
  }
  return forms.map((form) => index.get(form)).find((value) => value?.length) ?? [];
}
export async function digest(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', bytes(text));
  return [...new Uint8Array(hash)].map((value) => value.toString(16).padStart(2, '0')).join('');
}
export async function downloadPack(pack: Pack) {
  const sha256 = await digest(JSON.stringify(verify(pack)));
  return new Blob([JSON.stringify({ format, sha256, pack })], { type: 'application/json' });
}
export async function readPack(file: Blob) {
  if (!file.size || file.size > limit) throw Error('Check file size. Packs must be under 8 MiB.');
  let body;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
  } catch {
    throw Error('Choose a complete UTF-8 dictionary JSON file.');
  }
  if (
    !shape(body, ['format', 'sha256', 'pack']) ||
    body.format !== format ||
    typeof body.sha256 !== 'string' ||
    !body.pack
  )
    throw Error('Unrecognized dictionary format.');
  if (body.sha256 !== (await digest(JSON.stringify(body.pack))))
    throw Error('Dictionary checksum mismatch. Keep the current version and try another file.');
  return verify(body.pack);
}
