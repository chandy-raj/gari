// SPDX-License-Identifier: AGPL-3.0-or-later
import {reactionNames, reactionGlyphs} from './marks';
import {colorName} from "./palette";
import type { Annotation } from './model';

export type ColorKey = Record<string, string>;
export const colorKeyId = 'annotation-meanings';
export const pinnedId = 'pinned-searches';
export const symbols = ['?', '!', '★', '↺', '✓', '✗'];
export const fields = [
  'tag',
  'title',
  'url',
  'domain',
  'note',
  'text',
  'color',
  'mark',
  'collection',
  'source',
  'is',
  'before',
  'after',
  'author',
  'book',
] as const;
type Field = (typeof fields)[number];
const states = ['unread', 'later', 'shared', 'orphaned', 'private'] as const;
const marks = ['highlight', 'underline', 'box', 'circle', 'arrow', 'symbol'];
const sources = ['web', 'pdf', 'kindle', 'readwise', 'reader', 'github'];
const colors = ['ochre', 'moss', 'fjord', 'clay'];
const isField = (name: string): name is Field => (fields as readonly string[]).includes(name);
const norm = (value = '') => (typeof value === 'string' ? value.normalize('NFC').toLowerCase() : '');
const clean = (v: string | undefined) => norm(v).replace(/\s+/gu, ' ').trim();
const words = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}_]+/gu, ' ').trim();
function domain(row: Annotation) {
  try {
    return new URL(row.url).hostname;
  } catch {
    return '';
  }
}
function source(row: Annotation) {
  if (row.source) return norm(row.source);
  if (row.pdfPage || /\.pdf(?:$|[?#])/i.test(row.url)) return 'pdf';
  return 'web';
}
function collections(row: Annotation) {
  return [...(row.collections || []), row.collection || ''].filter(Boolean);
}
interface Token {
  start: number;
  value: string;
  quoted: boolean;
  negated: boolean;
  field?: Field;
}
// Walk once, keeping offsets so accepting a suggestion replaces only the active token.
function tokenize(query: string) {
  const result: Token[] = [];
  let i = 0;
  while (i < query.length) {
    if (/\s/u.test(query[i]!)) {
      i++;
      continue;
    }
    const start = i;
    const negated = query[i] === '-';
    if (negated) i++;
    let value = '',
      quoted = false,
      inside = false;
    let field: Field | undefined;
    while (i < query.length) {
      const char = query[i]!;
      if (!inside && /\s/u.test(char)) break;
      i++;
      if (char === '"') {
        quoted = true;
        inside = !inside;
        continue;
      }
      if (char === '\\' && i < query.length && ['"', '\\'].includes(query[i]!)) {
        value += query[i++];
        continue;
      }
      const name = char === ':' && !quoted && !field ? norm(value) : '';
      if (isField(name)) {
        field = name;
        value = '';
        continue;
      }
      value += char;
    }
    result.push({ start, value, quoted, negated, field });
  }
  return result;
}

function indexRow(row: Annotation, key: ColorKey, snapshots: Map<string, { text: string; tokens: string }>) {
  const tag = row.tags.map(clean);
  const collection = collections(row).map(clean);
  const title = clean(row.title),
    note = clean(row.note),
    text = row.destination ? clean([row.anchor?.quote.exact,row.destination.quote.exact,row.arrowLabel].join(' ')) : clean(row.anchor?.quote.exact);
  const book = clean(row.book),
    author = clean(row.author),
    url = norm(row.url);
  const origin = source(row);
  const color = [row.color, clean(colorName(row.color)), clean(key[row.color])];
  const icons = reactionGlyphs(row);
  const mark = [
    row.mark || (row.anchor ? 'highlight' : ''),
    clean(row.symbol),
    clean(row.meaning),
    clean(key[row.symbol || '']),
    ...(icons.length ? ['symbol', ...reactionNames(row), ...icons, ...icons.map(icon => clean(key[icon]))] : []),
  ];
  const all = [
    title,
    note,
    text,
    book,
    author,
    url,
    ...tag,
    ...collection,
    ...mark,
    ...color,
    origin,
    clean(row.description),
    clean(row.reflection),
  ]
    .filter(Boolean)
    .join('\n');
  // A page can have many highlights. Index a shared offline copy only once.
  let snapshot;
  if (row.snapshot) {
    snapshot = snapshots.get(row.snapshot);
    if (!snapshot) {
      const text = clean(row.snapshot);
      snapshot = { text, tokens: ' ' + words(text) };
      snapshots.set(row.snapshot, snapshot);
    }
  }
  return {
    row,
    tag,
    collection,
    title,
    note,
    text,
    book,
    author,
    url,
    domain: domain(row),
    source: origin,
    color,
    mark,
    all,
    tokens: ' ' + words(all),
    date: row.created.slice(0, 10),
    snapshot,
  };
}
type Entry = ReturnType<typeof indexRow>;
function predicate(token: Token): (entry: Entry) => boolean {
  const field = token.field;
  const value = clean(token.value).replace(/\uFE0F/g, '');
  if (!value) return () => false;
  switch (field) {
    case 'is': {
      const flag = states.find((v) => v === value);
      return (entry) => !!flag && !!entry.row[flag];
    }
    case 'before':
    case 'after': {
      const date = Date.parse(value);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(date) ||
        new Date(date).toISOString().slice(0, 10) !== value
      )
        return () => false;
      return (entry) => (field === 'before' ? entry.date < value : entry.date > value);
    }
    case 'color':
    case 'mark':
    case 'tag':
    case 'collection':
      return (entry) => entry[field].includes(value);
    case 'domain':
      return (entry) => entry.domain === value || entry.domain.endsWith('.' + value);
    case 'source':
      return (entry) => entry.source === value;
    case 'note':
    case 'text':
    case 'title':
    case 'url':
    case 'author':
    case 'book':
      return (entry) => entry[field].includes(value);
    default: {
      if (token.quoted) return (entry) => entry.all.includes(value) || !!entry.snapshot?.text.includes(value);
      const emoji = value.match(/\p{Extended_Pictographic}/gu) || [];
      const pieces = words(value)
        .split(' ')
        .filter(Boolean)
        .map((part) => ' ' + part);
      return (entry) =>
        (pieces.length > 0 || emoji.length > 0) &&
        emoji.every(icon => entry.all.includes(icon) || !!entry.snapshot?.text.includes(icon)) &&
        pieces.every((part) => entry.tokens.includes(part) || !!entry.snapshot?.tokens.includes(part));
    }
  }
}

export function filterIndex(rows: Annotation[], key: ColorKey) {
  const snapshots = new Map<string, { text: string; tokens: string }>();
  const entries = rows.map((row) => indexRow(row, key, snapshots));
  return (query: string) => {
    const groups: ((entry: Entry) => boolean)[][] = [[]];
    for (const token of tokenize(query)) {
      if (!token.quoted && !token.negated && !token.field && token.value === 'OR') {
        if (groups.at(-1)!.length) groups.push([]);
      } else {
        const test = predicate(token);
        groups.at(-1)!.push(token.negated ? (entry) => !test(entry) : test);
      }
    }
    const nonempty = groups.filter((group) => group.length);
    return entries
      .filter((entry) => nonempty.some((group) => group.every((test) => test(entry))))
      .map((entry) => entry.row);
  };
}

function possibleValues(field: Field, rows: Annotation[], key: ColorKey) {
  switch (field) {
    case 'is':
      return [...states];
    case 'source':
      return [...sources, ...rows.map(source)];
    case 'color':
      return [...colors.map(colorName), ...colors.map((name) => key[name])];
    case 'mark':
      return [
        ...marks,
        ...Object.entries(key)
          .filter(([name]) => !colors.includes(name))
          .flat(),
        ...rows.map((row) => row.symbol),
        ...rows.flatMap(reactionNames),
        ...rows.flatMap(reactionGlyphs),
      ];
    case 'domain':
      return rows.map(domain);
    case 'tag':
      return rows.flatMap((row) => row.tags);
    case 'collection':
      return rows.flatMap(collections);
    case 'text':
      return rows.map((row) => row.anchor?.quote.exact?.slice(0, 72));
    case 'after':
    case 'before':
      return rows.map((row) => row.created.slice(0, 10));
    case 'url':
      return rows.map((row) => row.url.split(/[?#]/)[0]);
    case 'book':
    case 'author':
    case 'note':
    case 'title':
      return rows.map((row) => row[field]?.slice(0, 72));
  }
}
export function quoteValue(text: string) {
  return /[\s"\\]/u.test(text) ? JSON.stringify(text) : text;
}
export function suggestions(query: string, rows: Annotation[], key: ColorKey) {
  const active = tokenize(query).at(-1);
  if (!active || (/\s$/.test(query) && !active.quoted)) return [];
  const { field, start, value, negated } = active;
  const prefix = query.slice(0, start) + (negated ? '-' : '');
  const fragment = norm(value);
  const matches = new Set<string>();
  const options = field ? possibleValues(field, rows, key) : fields;
  for (const entry of options) {
    if (!entry || !norm(entry).startsWith(fragment)) continue;
    const completion = prefix + (field ? field + ':' + quoteValue(entry) : entry + ':');
    if (completion !== query) matches.add(completion);
    if (matches.size >= 6) break;
  }
  return [...matches];
}
