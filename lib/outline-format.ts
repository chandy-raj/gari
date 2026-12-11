// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Annotation } from './model';

export type Citation = Pick<Annotation, 'url' | 'title' | 'author' | 'note'>;
export type OutlineItem = {
  id: string;
  text: string;
  kind: 'heading' | 'text' | 'page' | 'highlight' | 'note';
  depth: number;
  source?: Citation;
};
export type OutlineFormat = 'markdown' | 'obsidian' | 'html' | 'text';
export type Direction = 'in' | 'out' | 'up' | 'down' | 'remove';
export type Style = 'APA' | 'MLA' | 'Chicago';

function branchEnd(rows: OutlineItem[], start: number) {
  const depth = rows[start]!.depth;
  let end = start + 1;
  while (end < rows.length && rows[end]!.depth > depth) end++;
  return end;
}

export function reorganize(rows: OutlineItem[], index: number, action: Direction) {
  const node = rows[index];
  if (!node) return rows;
  const after = branchEnd(rows, index);
  const before = rows.slice(0, index);
  const rest = rows.slice(after);
  const branch = rows.slice(index, after);
  if (action === 'remove') return [...before, ...rest];
  if (action === 'in' || action === 'out') {
    if (action === 'out' && !node.depth) return rows;
    if (action === 'in' && (!index || rows[index - 1]!.depth < node.depth)) return rows;
    const delta = action === 'in' ? 1 : -1;
    return [...before, ...branch.map((row) => ({ ...row, depth: row.depth + delta })), ...rest];
  }
  if (action === 'up') {
    let previous = index - 1;
    while (previous >= 0 && rows[previous]!.depth > node.depth) previous--;
    if (rows[previous]?.depth !== node.depth) return rows;
    return [...rows.slice(0, previous), ...branch, ...rows.slice(previous, index), ...rest];
  }
  if (rows[after]?.depth !== node.depth) return rows;
  const next = branchEnd(rows, after);
  return [...before, ...rows.slice(after, next), ...branch, ...rows.slice(next)];
}

const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function formatOutline(title: string, rows: OutlineItem[], format: OutlineFormat) {
  if (format === 'html') {
    let html =
      '<!doctype html><html lang="en"><meta charset="utf-8"><title>' +
      escape(title) +
      '</title><h1>' +
      escape(title) +
      '</h1>';
    let depth = -1;
    for (const row of rows) {
      if (row.depth > depth) html += '<ol>';
      else html += '</li>' + '</ol></li>'.repeat(depth - row.depth);
      const content = escape(row.text);
      const link = row.source ? '<a href="' + escape(row.source.url) + '">' + content + '</a>' : content;
      html += '<li>' + (row.kind === 'heading' ? '<strong>' + link + '</strong>' : link);
      depth = row.depth;
    }
    return html + '</li></ol>'.repeat(depth + 1) + '</html>';
  }
  const plain = format === 'text';
  const heading = plain ? title : '# ' + escape(title);
  return (
    heading +
    '\n\n' +
    rows
      .map((row) => {
        const indent = (plain ? '\t' : '    ').repeat(row.depth);
        const safe = escape(row.text).replaceAll('[', '\\[').replaceAll(']', '\\]');
        let line = plain ? '• ' + row.text : '- ' + (row.kind === 'heading' ? '**' + safe + '**' : safe);
        if (row.source) {
          const url = row.source.url.replaceAll('>', '%3E').replaceAll('<', '%3C');
          line += plain ? ' (' + url + ')' : ' [Source](<' + url + '>)';
        }
        if (format === 'obsidian') line += ' ^' + row.id;
        return indent + line.replaceAll('\n', '\n' + indent + '  ');
      })
      .join('\n')
  );
}

function citation(row: Citation, style: Style) {
  const parts = row.author?.trim().split(/\s+/) ?? [];
  const family = parts.pop() ?? '';
  const given = style === 'APA' ? parts.map((s) => s[0] + '.').join(' ') : parts.join(' ');
  const author = family ? (family + (given ? ', ' + given : '')).replace(/\.$/, '') + '. ' : '';
  const title = row.title.replace(/\.$/, '');
  const website = new URL(row.url).hostname;
  const now = new Date();
  if (style === 'APA')
    return author ? author + '(n.d.). ' + title + '. ' + row.url : title + '. (n.d.). ' + row.url;
  if (style === 'MLA')
    return (
      author +
      '“' +
      title +
      '.” ' +
      website +
      ', ' +
      row.url +
      '. Accessed ' +
      now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) +
      '.'
    );
  return (
    author +
    '“' +
    title +
    '.” ' +
    website +
    '. Accessed ' +
    now.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' }) +
    '. ' +
    row.url +
    '.'
  );
}

export function bibliography(rows: Citation[], style: Style) {
  const grouped = new Map<string, { source: Citation; notes: Set<string> }>();
  for (const row of rows) {
    const item = grouped.get(row.url) ?? { source: row, notes: new Set<string>() };
    if (row.note) item.notes.add(row.note);
    grouped.set(row.url, item);
  }
  return [...grouped.values()]
    .map(({ source, notes }) =>
      [citation(source, style), ...[...notes].map((note) => '    ' + note.replaceAll('\n', '\n    '))].join(
        '\n',
      ),
    )
    .sort((a, b) => a.localeCompare(b))
    .join('\n\n');
}
