// SPDX-License-Identifier: AGPL-3.0-or-later
import {markTitle,markedPassage,reactionGlyphs} from './marks';
import Papa from 'papaparse';
import type { ColorKey } from './query';
import type { Annotation } from './model';
import { safeUrl } from './migration-common';

export const formats = { json: 'JSON', csv: 'CSV', html: 'HTML', md: 'Markdown' };
export type Format = keyof typeof formats;
const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const encode = (row: Annotation) => encodeURIComponent(JSON.stringify(row)).replaceAll('-', '%2D');
const palette = { ochre: '#e8cd87', moss: '#c7d4a7', fjord: '#b4d2e1', clay: '#e7bdb2' };

export function webAnnotation(row: Annotation) {
  const selector = row.anchor ? [row.anchor.quote, row.anchor.position, row.anchor.path].filter(Boolean) : [];
  return {
    type: 'Annotation',
    id: 'urn:gari:' + encodeURIComponent(row.id),
    created: row.created,
    motivation: row.anchor ? 'highlighting' : 'bookmarking',
    body: [
      ...(row.note
        ? [{ type: 'TextualBody', purpose: 'commenting', value: row.note, format: 'text/markdown' }]
        : []),
      ...row.tags.map((value) => ({ type: 'TextualBody', purpose: 'tagging', value })),
    ],
    target: selector.length ? { type: 'SpecificResource', source: row.url, selector } : row.url,
    'urn:gari:record': row,
  };
}

function markdown(row: Annotation) {
  const plain = (v: string) => v.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const title = plain(row.title).replace(/([[\]\\])/g, '\\$1');
  return [
    '## [' + title + '](<' + safeUrl(row.url) + '>)',
    plain(markTitle(row)),
    plain(row.description ?? ''),
    row.anchor ? '> [' + row.color + '] ' + plain(markedPassage(row)).replaceAll('\n', '\n> ') : '',
    plain(row.note),
    plain(row.tags.map((t) => '#' + t).join(' ')),
    '<!--gari-record ' + encode(row) + '-->',
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Bookmarks HTML doubles as a self-contained, script-free reading copy.
export function readingCopy(rows: Annotation[], backup = false, key: ColorKey = {}) {
  const used = new Set(rows.flatMap((row) => [row.color, row.symbol, ...reactionGlyphs(row)]));
  const meanings = Object.entries(key).filter(([id]) => backup || used.has(id));
  const legend = meanings.length
    ? '<aside aria-label="Color key"><h2>Color key</h2><ul>' +
      meanings.map(([id, label]) => '<li>' + escape(id) + ' · ' + escape(label) + '</li>').join('') +
      '</ul></aside>'
    : '';
  const entries = rows.map((row) => {
    const record = backup ? ' data-gari="' + encode(row) + '"' : '';
    const highlight = row.anchor
      ? (markTitle(row)?'<strong>'+escape(markTitle(row))+'</strong>':'')+'<blockquote><mark style="background:' +
        palette[row.color] +
        ';color:#1f1f1f">' +
        escape(markedPassage(row)) +
        '</mark></blockquote>'
      : '';
    const snapshot = row.snapshot
      ? '<details><summary>Offline copy</summary><pre>' + escape(row.snapshot) + '</pre></details>'
      : '';
    return (
      '<dt><a href="' +
      escape(safeUrl(row.url)) +
      '" tags="' +
      escape(row.tags.join(',')) +
      '"' +
      record +
      '>' +
      escape(row.title) +
      '</a></dt>' +
      '<dd>' +
      escape(row.description ?? '') +
      highlight +
      '<p>' +
      escape(row.note) +
      '</p>' +
      snapshot +
      '</dd>'
    );
  });
  return (
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gari</title><style>body{margin:3rem auto;max-width:44rem;padding:1rem;color:#1f1f1f;background:#f7f5f2;font:1.1rem/1.6 Nunito,sans-serif;overflow-wrap:anywhere}dt{font:600 1.2rem Montserrat,sans-serif}dd{margin:1rem 0 3rem}pre,p,blockquote{white-space:pre-wrap}</style><h1>Gari</h1>' +
    legend +
    '<dl>' +
    entries.join('\n') +
    '</dl></html>'
  );
}

export function exportLibrary(rows: Annotation[], format: Format, key: ColorKey = {}) {
  const hasKey = Object.keys(key).length > 0;
  switch (format) {
    case 'html':
      return readingCopy(rows, true, key);
    case 'md':
      return (
        (hasKey
          ? '## Color key\n\n' +
            Object.entries(key)
              .map(([id, label]) => '- ' + escape(id) + ' · ' + escape(label))
              .join('\n') +
            '\n\n'
          : '') + rows.map(markdown).join('\n\n')
      );
    case 'csv':
      return Papa.unparse(
        rows.map((row) => ({
          URL: row.url,
          Title: row.title,
          Description: row.description,
          Tags: row.tags.join(', '),
          Highlights: row.anchor?.quote.exact,
          'Sticky notes': row.note,
          Color: row.color,
          ...(hasKey ? { 'Color key': JSON.stringify(key) } : {}),
          Collection: row.collection,
          'Gari record': JSON.stringify(row),
        })),
        { escapeFormulae: true },
      );
    case 'json':
      return JSON.stringify(
        {
          '@context': 'http://www.w3.org/ns/anno.jsonld',
          type: 'AnnotationPage',
          ...(hasKey ? { 'urn:gari:color-key': key } : {}),
          items: rows.map(webAnnotation),
        },
        null,
        2,
      );
  }
}
