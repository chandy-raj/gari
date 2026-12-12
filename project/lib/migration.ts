// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1CsvField, v1HtmlField, v1Namespace, v1Record } from './v1-compat';
import Papa from 'papaparse';
import { revisions, reconcileKindle } from './migration-reconcile';
import { db } from './db';
import { attachments, matchPdf, getPdf } from './migration-pdf';
import { books, bookHtml, clippings, isNote, locationOf, type BookEntry } from './migration-books';
import {
  clean,
  collect,
  date,
  makeRow,
  splitTags,
  textOf,
  validateBackup,
  type Draft,
  type Parsed,
} from './migration-common';
import type { Annotation } from './model';
export { parseKobo } from './migration-books';
export { exportLibrary, formats, readingCopy } from './migration-exports';

function packed(text = ''): string[] {
  const trimmed = clean(text);
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const values = JSON.parse(trimmed);
      if (Array.isArray(values) && values.every((value) => typeof value === 'string')) return values;
    } catch {
      /* A literal bracket can begin a highlight. */
    }
  }
  return trimmed
    .split(/\r?\n|(?:\s*\|\|\s*)|<br\s*\/?>/i)
    .map(clean)
    .filter(Boolean);
}

function bookmark(base: Draft, highlights: string[] = [], notes: string[] = []) {
  const page = makeRow(base);
  const rows = [page];
  for (let i = 0; i < Math.max(highlights.length, notes.length); i++) {
    rows.push(
      makeRow({
        ...base,
        quote: highlights[i],
        note: notes[i] ?? '',
        parentId: page.id,
      }),
    );
  }
  return rows;
}

function csv(raw: string, out: Parsed) {
  const normalized = raw.replaceAll('\r\n', '\n');
  const lines = normalized.split('\n');
  const header = lines.findIndex((line) => /annotation type|annotationtype/i.test(line));
  const kindle = header >= 0;
  const preface = lines
    .slice(0, header)
    .map((line) => line.replace(/^[";,\s]+|[";,\s]+$/g, ''))
    .filter(Boolean);
  const result = Papa.parse<Record<string, string>>(kindle ? lines.slice(header).join('\n') : normalized, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (value) =>
      clean(value)
        .toLowerCase()
        .replace(/[\s_-]+/g, ''),
  });
  for (const error of result.errors)
    out.issues.push('CSV record ' + ((error.row ?? 0) + 1) + ' · ' + error.message);
  const entries: BookEntry[] = [];
  const known = new Set([
    'url',
    'title',
    'description',
    'tags',
    'highlights',
    'stickynotes',
    'id',
    'note',
    'excerpt',
    'folder',
    'created',
    'createdat',
    'highlight',
    'highlightedat',
    'highlighttags',
    'author',
    'location',
    'selectedtext',
    'booktitle',
    'page',
    'annotationtype',
    'annotation',
    'starred?',
    'color',
    'colorkey',
    'collection',
    'garirecord',
    v1CsvField,
    'timeadded',
    'status',
    'urlorasin',
    'bookauthor',
    'text',
    'content',
    'book',
    'comment',
    'comments',
    'link',
    'time',
    'updated',
    'favorite',
    'type',
  ]);
  const unknown = result.meta.fields?.filter((f) => !known.has(f));
  if (unknown?.length) out.issues.push('Unmapped columns · ' + unknown.join(', '));
  result.data.forEach((r, i) =>
    collect(out, i + 1, () => {
      if (r.garirecord || r[v1CsvField])
        return [validateBackup(JSON.parse((r.garirecord || r[v1CsvField])!))];
      const title = r.title || r.booktitle || r.book || '';
      const url = r.url || r.link || r.urlorasin || undefined;
      const tags = splitTags(r.tags || r.highlighttags);
      const created = date(r.created || r.createdat || r.highlightedat || r.timeadded);
      const collection = r.folder || r.collection;
      if (kindle || r.booktitle || r.selectedtext || r.highlight || (r.book && r.text)) {
        const asin = url && /^[A-Z0-9]{10}$/i.test(url) ? url : undefined;
        const source = kindle ? 'Kindle' : r.selectedtext || r.booktitle ? 'Apple Books' : 'Readwise';
        const note = isNote(r.annotationtype ?? '');
        const author =
          r.author || r.bookauthor || preface.find((s) => /^By\s+/i.test(s))?.replace(/^By\s+/i, '');
        const book = title || preface.find((s) => !/^By\s+|kindle notes|notebook|^notes for/i.test(s));
        if (!book) throw new Error('Missing book title');
        entries.push({
          source,
          title: book,
          author,
          created,
          tags,
          location: locationOf(r.location || r.page || ''),
          url: asin ? 'https://read.amazon.com/?asin=' + asin : url,
          quote: note ? undefined : r.highlight || r.selectedtext || r.annotation || r.text,
          note: note ? r.annotation : r.note || r.comment,
        });
        return [];
      }
      const source = r.folder !== undefined ? 'Raindrop' : r.timeadded !== undefined ? 'Pocket' : 'Diigo';
      return bookmark(
        {
          title,
          url,
          source,
          created,
          tags,
          collection,
          description: r.description || r.excerpt,
          note: r.note,
          later: source === 'Pocket' ? r.status !== 'archive' : undefined,
        },
        packed(r.highlights),
        packed(r.stickynotes),
      );
    }),
  );
  books(entries, out);
}

function folder(link: Element) {
  const names: string[] = [];
  for (let list = link.closest('dl'); list; list = list.parentElement?.closest('dl') ?? null) {
    const sibling = list.previousElementSibling;
    const heading = sibling?.matches('h3') ? sibling : sibling?.querySelector('h3');
    const name = textOf(heading);
    if (name) names.unshift(name);
  }
  return names.join('/') || undefined;
}

function html(raw: string, out: Parsed) {
  // Template contents are inert, including remote images and embedded frames.
  const template = document.createElement('template');
  template.innerHTML = raw;
  const doc = document.implementation.createHTMLDocument();
  doc.body.replaceChildren(template.content);
  if (doc.querySelector('.noteHeading,#kp-notebook-annotations,a[href*="play.google.com/books/reader"]')) {
    bookHtml(doc, out);
    return;
  }
  const selector = 'a[data-gari],a[' + v1HtmlField + ']';
  const native = doc.querySelector(selector);
  const links = doc.querySelectorAll(native ? selector : 'a[href]');
  links.forEach((link, i) =>
    collect(out, i + 1, () => {
      const record = link.getAttribute('data-gari') ?? link.getAttribute(v1HtmlField);
      if (record) return [validateBackup(JSON.parse(decodeURIComponent(record)))];
      const next = link.closest('dt')?.nextElementSibling;
      const description = next?.matches('dd') ? next : undefined;
      const quote = Array.from(description?.querySelectorAll('blockquote,.highlight') ?? [], textOf);
      const notes = Array.from(description?.querySelectorAll('.note,.sticky-note') ?? [], textOf);
      const copied = description?.cloneNode(true) as Element | undefined;
      copied?.querySelectorAll('blockquote,.highlight,.note,.sticky-note').forEach((el) => el.remove());
      const section = textOf(link.closest('ul')?.previousElementSibling);
      const collection = folder(link);
      const source = /Unread|Read Archive/i.test(section) ? 'Pocket' : 'Bookmarks';
      return bookmark(
        {
          url: link.getAttribute('href')!,
          title: textOf(link),
          tags: splitTags(link.getAttribute('tags') ?? ''),
          source,
          collection,
          description: textOf(copied),
          created: date(link.getAttribute('add_date') ?? link.getAttribute('time_added') ?? ''),
          later: source === 'Pocket' ? /unread/i.test(section) : undefined,
        },
        quote,
        notes,
      );
    }),
  );
}

function xml(raw: string, out: Parsed) {
  const doc = new DOMParser().parseFromString(raw, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Malformed XML.');
  const items = Array.from(doc.getElementsByTagName('*')).filter((el) =>
    ['item', 'entry', 'Description', 'Bookmark'].includes(el.localName),
  );
  items.forEach((item, i) =>
    collect(out, i + 1, () => {
      const children = Array.from(item.children);
      const find = (...names: string[]) =>
        children.filter((child) => names.includes(child.localName.toLowerCase()));
      const link = find('link', 'url', 'identifier')[0];
      const url =
        link?.getAttribute('href') ||
        textOf(link) ||
        item.getAttributeNS('http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'about') ||
        '';
      const tags = find('subject', 'tag', 'category').map(
        (node) => node.getAttribute('term') || textOf(node),
      );
      return bookmark(
        {
          url,
          title: textOf(find('title')[0]),
          tags,
          description: textOf(find('description', 'summary')[0]),
          source: item.localName === 'Description' ? 'Diigo' : 'RSS',
          created: date(textOf(find('updated', 'pubdate')[0])),
        },
        find('highlight', 'quote').map(textOf),
        find('note', 'stickynote').map(textOf),
      );
    }),
  );
}

function json(raw: string, out: Parsed) {
  const data = JSON.parse(raw);
  const items = Array.isArray(data) ? data : (data.rows ?? data.items ?? [data]);
  if (!Array.isArray(items)) throw new Error('Expected an array of annotations.');
  items.forEach((item, i) =>
    collect(out, i + 1, () => {
      const native = item['urn:gari:record'] ?? item[v1Record];
      if (native) return [validateBackup(native)];
      if (item.id && item.url && item.color) return [validateBackup(item)];
      const target = Array.isArray(item.target) ? item.target[0] : item.target;
      const url = item.uri || (typeof target === 'string' ? target : target?.source);
      const selectors = [target?.selector ?? []].flat();
      const quote = selectors.find((el) => el?.type === 'TextQuoteSelector');
      const position = selectors.find((el) => el?.type === 'TextPositionSelector');
      const body = [item.body ?? []].flat();
      const tags = item.tags ?? body.filter((b) => b?.purpose === 'tagging').map((b) => b.value);
      const note = item.text || body.find((b) => b?.purpose === 'commenting')?.value;
      const anchor = quote
        ? {
            quote: {
              type: 'TextQuoteSelector' as const,
              exact: quote.exact,
              prefix: quote.prefix ?? '',
              suffix: quote.suffix ?? '',
            },
            position: position ?? {
              type: 'TextPositionSelector',
              start: 0,
              end: quote.exact.length,
            },
          }
        : undefined;
      const row = makeRow({
        source: item.uri ? 'Hypothesis' : 'Web Annotation',
        url,
        title: item.document?.title?.[0],
        tags,
        note,
        created: date(item.created),
        anchor,
      });
      return [validateBackup(row)];
    }),
  );
}

export function parseImport(name: string, raw: string): Parsed {
  const out: Parsed = { rows: [], issues: [] };
  const input = clean(raw);
  if (/\.csv$/i.test(name)) csv(input, out);
  else if (/\.json(ld)?$/i.test(name)) json(input, out);
  else if (/\.(rdf|xml|rss|atom)$/i.test(name)) xml(input, out);
  else if (/\.(html?|xhtml)$/i.test(name)) html(input, out);
  else if (/\.md$/i.test(name)) {
    const records = new RegExp('<!--(?:gari|' + v1Namespace + ')-record (\\S+?)-->', 'g');
    for (const [i, match] of [...input.matchAll(records)].entries()) {
      collect(out, i + 1, () => [validateBackup(JSON.parse(decodeURIComponent(match[1]!)))]);
    }
  } else if (/={5,}/.test(input) || /clippings/i.test(name)) clippings(input, out);
  else
    input.split(/\r?\n/).forEach((line, i) => {
      if (line.trim()) collect(out, i + 1, () => [makeRow({ url: clean(line), source: 'URL' })]);
    });
  if (!out.rows.length && !out.issues.length) out.issues.push('No supported records found.');
  return out;
}

type Review = { ids: string[]; pdfs: string[]; added: number; updated: number };
export function previewImport(parsed: Parsed, files: File[] = []) {
  return importBatch(parsed, files, false);
}
export function saveImport(parsed: Parsed, files: File[] = [], review?: Review) {
  return importBatch(parsed, files, true, review);
}
// The preview is a read-only transaction. Recompute the plan at commit time
// so another tab's local edits cannot be overwritten by a stale preview.
function importBatch(parsed: Parsed, files: File[], apply: boolean, review?: Review) {
  return db.transaction(apply ? 'rw' : 'r', db.annotations, revisions, attachments.pdfs, async () => {
    const issues = [...parsed.issues];
    const seen = new Map<string, Annotation>();
    const additions: Annotation[] = [];
    const resync = await reconcileKindle(parsed.rows, issues, apply);
    let duplicates = resync.duplicates;
    const existing = await db.annotations.bulkGet(parsed.rows.map((row) => row.id));
    parsed.rows.forEach((row, i) => {
      if (resync.handled.has(row)) return;
      const prior = existing[i] ?? seen.get(row.id);
      if (!prior) {
        seen.set(row.id, row);
        additions.push(row);
      } else {
        const comparable = (entry: Annotation) => JSON.stringify({ ...entry, created: undefined });
        if (comparable(prior) === comparable(row)) duplicates++;
        else issues.push('Record ' + (i + 1) + ' · conflict with ' + prior.title + ' kept local copy');
      }
    });
    const written = [...additions, ...resync.changes];
    const ids = written.map((row) => row.id);
    const pdfs: string[] = [];
    const copies: { url: string; blob: Blob }[] = [];
    for (const file of files) {
      try {
        const url = await matchPdf(file.name, written);
        if (pdfs.includes(url) || (await getPdf(url))) {
          duplicates++;
          continue;
        }
        pdfs.push(url);
        copies.push({ url, blob: file });
      } catch (error) {
        issues.push(file.name + ' · ' + (error instanceof Error ? error.message : 'Cannot attach PDF.'));
      }
    }
    if (apply) {
      if (
        review &&
        (review.added !== additions.length ||
          review.updated !== resync.changes.length ||
          JSON.stringify([ids, pdfs]) !== JSON.stringify([review.ids, review.pdfs]))
      ) {
        throw Error('Your library changed. Review these files again.');
      }
      if (copies.length) await attachments.pdfs.bulkAdd(copies);
      if (additions.length) await db.annotations.bulkAdd(additions);
      const verified = await db.annotations.bulkGet(ids);
      if (verified.some((row, i) => row?.id !== written[i]?.id))
        throw new Error('Import verification failed.');
    }
    const bookmarks = additions.filter((row) => !row.anchor && !row.parentId).length;
    const highlights = additions.filter((row) => row.anchor).length;
    return {
      ids,
      pdfs,
      added: additions.length,
      updated: resync.changes.length,
      duplicates,
      bookmarks,
      highlights,
      issues,
    };
  });
}
