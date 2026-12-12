// SPDX-License-Identifier: AGPL-3.0-or-later
import { clean, collect, date, makeRow, textOf, type Draft, type Parsed } from './migration-common';
import { digits, clippingDate } from './migration-dates';
import { kindleInputs } from './migration-reconcile';
import type { Annotation } from './model';

export type BookEntry = Draft & { title: string };
export function locationOf(value: string) {
  const sections = value.split(/[|｜]/);
  const area =
    sections.length > 2
      ? sections.at(-2)!
      : sections[1] &&
          /(?:location|loc\.|posición|位置|position|posição|позиц|posizione|موقع)/iu.test(sections[1])
        ? sections[1]
        : sections[0]!;
  return digits(area)
    .replace(/(\d)[,٬. ](?=\d{3}(?!\d))/g, '$1')
    .match(/\d+(?=\s*[-–—]|\D*$)/)?.[0];
}

export function books(entries: BookEntry[], out: Parsed) {
  const parents = new Map<string, Annotation>();
  const locations = new Map<string, Annotation>();
  entries.forEach((entry, index) =>
    collect(out, index + 1, () => {
      const key = JSON.stringify([
        entry.source,
        entry.title,
        entry.author,
        entry.source === 'Kindle' ? entry.url : undefined,
      ]);
      const url =
        entry.url ||
        (entry.source === 'Kindle'
          ? 'https://read.amazon.com/notebook?'
          : 'https://books.google.com/books?') +
          new URLSearchParams({
            q: [entry.title, entry.author].filter(Boolean).join(' '),
          });
      const added: Annotation[] = [];
      let parent = parents.get(key);
      if (!parent) {
        parent = makeRow({
          url,
          title: entry.title,
          author: entry.author,
          cover: entry.cover,
          source: entry.source,
          book: entry.title,
        });
        added.push(parent);
        parents.set(key, parent);
      }
      const position = key + '/' + entry.location;
      const prior = entry.location ? locations.get(position) : undefined;
      const quote = entry.quote ?? '';
      const kindleUrl =
        entry.source === 'Kindle'
          ? 'kindle://book?' +
            new URLSearchParams({
              ...(new URL(url).searchParams.has('asin')
                ? { asin: new URL(url).searchParams.get('asin')! }
                : { title: entry.title }),
              ...(entry.location ? { location: entry.location } : {}),
            })
          : undefined;
      if (
        prior &&
        (!quote ||
          !prior.anchor ||
          prior.anchor.quote.exact.startsWith(quote) ||
          quote.startsWith(prior.anchor.quote.exact))
      ) {
        const best =
          quote.length > (prior.anchor?.quote.exact.length ?? 0) ? quote : prior.anchor?.quote.exact;
        const note = [...new Set([prior.note, entry.note].filter(Boolean))].join('\n');
        const merged = makeRow({
          ...entry,
          created: prior.created,
          description: prior.description || entry.description,
          quote: best,
          note,
          url,
          kindleUrl,
          parentId: parent.id,
          book: entry.title,
        });
        Object.assign(prior, merged);
        return added;
      }
      const child = makeRow({
        ...entry,
        url,
        kindleUrl,
        parentId: parent.id,
        book: entry.title,
      });
      if (entry.location) locations.set(position, child);
      added.push(child);
      return added;
    }),
  );
}

export const isNote = (value: string) =>
  /(?:^|[^\p{L}])(?:note|nota|notiz|notitie|notatka|примечание|заметка|ملاحظة)(?!\p{L})|笔记|筆記|メモ|ノート|메모/iu.test(
    value,
  );

export function clippings(raw: string, out: Parsed) {
  const entries: BookEntry[] = [];
  const blocks = raw.replaceAll('\r', '').split(/^\s*={5,}\s*$/m);
  if (blocks.at(-1)?.trim()) out.issues.push('Last clipping may be truncated. Retained available text.');
  for (const [index, block] of blocks.entries()) {
    if (!block.trim()) continue;
    const [heading, metadata, ...lines] = clean(block).split('\n');
    const text = lines.join('\n').trim();
    if (!heading || !metadata || !text) {
      out.issues.push('Clipping ' + (index + 1) + ' · incomplete');
      continue;
    }
    const author = heading.match(/[（(]([^()（）]+)[）)]\s*$/)?.[1];
    const title = author ? heading.replace(/[（(][^()（）]+[）)]\s*$/, '').trim() : heading;
    const note = isNote(metadata.split(/[|｜]/)[0]!);
    const location = locationOf(metadata);
    const parts = metadata.split(/[|｜]/);
    const created = parts.length > 1 ? clippingDate(parts.at(-1)!) : undefined;
    if (!created)
      out.issues.push('Clipping ' + (index + 1) + ' · unreadable or ambiguous date, used import time');
    entries.push({
      title,
      author,
      source: 'Kindle',
      location,
      created,
      description: metadata,
      ...(note ? { note: text } : { quote: text }),
    });
  }
  const start = out.rows.length;
  books(entries, out);
  for (const row of out.rows.slice(start)) if (row.parentId) kindleInputs.set(row, 'clippings');
}

export function bookHtml(document: Document, out: Parsed) {
  const notebook = document.querySelector('#kp-notebook-annotations');
  const google = !!document.querySelector('a[href*="play.google.com/books"]');
  const title = textOf(document.querySelector('.bookTitle, #kp-notebook-annotations h3, h1, title')).replace(
    /^Notes from\s+/i,
    '',
  );
  const author = textOf(
    document.querySelector('.authors, #kp-notebook-annotations .a-spacing-none, h1 + p'),
  ).replace(/^by\s+/i, '');
  const entries: BookEntry[] = [];
  if (google) {
    for (const link of document.querySelectorAll('a[href*="play.google.com/books"]')) {
      const paragraph = link.closest('p') ?? link;
      const quote = textOf(paragraph.nextElementSibling);
      const next = paragraph.nextElementSibling?.nextElementSibling;
      const note = next?.querySelector('a') ? '' : textOf(next);
      entries.push({
        title,
        author,
        url: link.getAttribute('href')!,
        location: locationOf(textOf(link)),
        source: 'Google Play Books',
        quote,
        note,
      });
    }
  } else if (notebook) {
    const asin = document
      .querySelector('input[name="asin"], #kp-notebook-annotations-asin')
      ?.getAttribute('value');
    const url =
      asin && /^[A-Z0-9]{10}$/i.test(asin)
        ? 'https://read.amazon.com/?asin=' + encodeURIComponent(asin)
        : undefined;
    for (const el of notebook.querySelectorAll('[id="highlight"], [id="note"]')) {
      const block = el.closest('.a-spacing-base, .kp-notebook-row-separator') ?? el.parentElement;
      const metadata = textOf(
        block?.querySelector('[id="annotationHighlightHeader"], [id="annotationNoteHeader"]'),
      );
      const text = textOf(el);
      if (text)
        entries.push({
          title,
          author,
          url,
          source: 'Kindle',
          location: locationOf(metadata),
          ...(el.id === 'note' ? { note: text } : { quote: text }),
        });
    }
  } else {
    for (const el of document.querySelectorAll('.noteHeading')) {
      const label = textOf(el);
      const text = textOf(el.nextElementSibling);
      entries.push({
        title,
        author,
        source: 'Kindle',
        location: locationOf(label),
        ...(isNote(label) ? { note: text } : { quote: text }),
      });
    }
  }
  // Preserve embedded raster covers only. Remote and active image sources are ignored.
  const cover = document
    .querySelector('.bookCover img, img.bookCover, img.kp-notebook-cover-image')
    ?.getAttribute('src');
  if (
    cover &&
    cover.length < 400000 &&
    /^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/|webp;base64,UklGR)[A-Za-z0-9+/=]+$/.test(cover)
  )
    for (const entry of entries) entry.cover = cover;
  const start = out.rows.length;
  books(entries, out);
  if (notebook) for (const row of out.rows.slice(start)) if (row.parentId) kindleInputs.set(row, 'notebook');
}

export async function parseKobo(bytes: Uint8Array) {
  const { default: initSqlJs } = await import('sql.js/dist/sql-asm.js');
  const SQL = await initSqlJs();
  const database = new SQL.Database(bytes);
  const out: Parsed = { rows: [], issues: [] };
  try {
    database.run('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;');
    const results = database.exec(
      'SELECT b.VolumeID,c.Title,c.Attribution,b.Text,b.Annotation,b.DateCreated,b.ChapterProgress FROM Bookmark b LEFT JOIN content c ON c.ContentID=b.VolumeID',
    );
    const entries: BookEntry[] = [];
    for (const row of results[0]?.values ?? []) {
      const [volume, title, author, quote, note, created, progress] = row.map((v) => String(v ?? ''));
      entries.push({
        title: title || volume || 'Unknown book',
        author,
        quote,
        note,
        created: date(created),
        location: progress,
        source: 'Kobo',
      });
    }
    books(entries, out);
    if (!out.rows.length) out.issues.push('No Kobo bookmarks found.');
    return out;
  } finally {
    database.close();
  }
}
