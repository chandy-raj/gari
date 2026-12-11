// @vitest-environment jsdom
import { originalVault, v1Namespace } from '../lib/v1-compat';
// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { db } from '../lib/db';
import { parseImport, saveImport, exportLibrary, parseKobo } from '../lib/migration';
import type { Annotation } from '../lib/model';

const fixture = (name: string) => readFileSync(join('tests/fixtures/migration', name), 'utf8');
const parse = (name: string) => parseImport(name, fixture(name));

describe('migration', () => {
  beforeEach(async () => {
    await db.annotations.clear();
  });
  it('splits packed Diigo annotations and exposes every rejected row', async () => {
    const parsed = await parse('diigo.csv');
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.rows).toHaveLength(4);
    expect(parsed.rows[0]).toMatchObject({
      title: 'Title, with comma',
      description: 'Description\ncontinues',
      tags: ['one', 'two'],
    });
    expect(parsed.rows[1]).toMatchObject({ anchor: { quote: { exact: 'A quote' } }, note: 'First note' });
    expect(parsed.rows[2]).toMatchObject({
      anchor: { quote: { exact: 'Another quote' } },
      note: 'Second note',
    });
    expect(parsed.rows[3]?.note).toBe('Loose note');
    expect(await saveImport(parsed)).toMatchObject({ bookmarks: 1, highlights: 2, added: 4 });
    expect(await saveImport(parsed)).toMatchObject({ added: 0, duplicates: 4 });
  });
  it.each([
    ['diigo.rdf', 'Paper', 'Useful result'],
    ['diigo.html', 'Example', 'Excerpt'],
    ['raindrop.csv', 'Guide', 'Quoted text'],
    ['readwise.csv', 'A Book', 'Passage'],
    ['apple.csv', 'Biography', 'Passage'],
    ['kindle.csv', 'A novel', 'Line'],
    ['kindle.html', 'A novel', 'Words'],
    ['notebook.html', 'A novel', 'Words'],
    ['google.html', 'A novel', 'Quote'],
  ])('preserves highlights from %s', async (file, title, quote) => {
    const parsed = await parse(file);
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows.find((row) => row.anchor)).toMatchObject({
      title,
      anchor: { quote: { exact: quote } },
    });
  });
  it('keeps the original selector context in Hypothesis exports', async () => {
    const parsed = await parse('hypothesis.json');
    expect(parsed.rows[0]).toMatchObject({
      note: 'My note',
      tags: ['research'],
      anchor: { quote: { exact: 'Quote', prefix: 'a ', suffix: ' b' }, position: { start: 2, end: 7 } },
    });
  });
  it('deduplicates overlapping Kindle clippings, attaches notes and reports truncation', async () => {
    const parsed = await parse('clippings.txt');
    expect(parsed.rows.filter((row) => row.anchor)).toHaveLength(2);
    expect(parsed.rows.find((row) => row.location === '76')).toMatchObject({
      author: 'A Writer',
      anchor: { quote: { exact: 'one line with more' } },
      note: 'A thought',
    });
    expect(parsed.rows.find((row) => row.location === '99')?.anchor?.quote.exact).toBe('最後の行');
    expect(parsed.issues.join(' ')).toMatch(/truncat/i);
  });
  it('retains the nested folder and exits it for the next sibling', async () => {
    const parsed = await parse('bookmarks.html');
    expect(parsed.rows.map((row) => row.collection)).toEqual(['Reading/Design', 'Reading']);
  });
  it('retains unread state, RSS categories, plain links and invalid line counts', async () => {
    expect((await parse('pocket.html')).rows.map((row) => !!row.later)).toEqual([true, false]);
    expect((await parse('rss.xml')).rows[0]).toMatchObject({
      title: 'Article',
      tags: ['science'],
      description: 'Summary',
    });
    const links = await parse('urls.txt');
    expect(links.issues).toHaveLength(1);
    expect(await saveImport(links)).toMatchObject({ added: 1, duplicates: 1 });
  });
  it('reads Kobo bookmarks without changing the database', async () => {
    const SQL = await initSqlJs();
    const database = new SQL.Database();
    database.run(fixture('kobo.sql'));
    const result = await parseKobo(database.export());
    const repeated = await parseKobo(database.export());
    database.close();
    expect(await saveImport(result)).toMatchObject({ added: result.rows.length });
    expect(await saveImport(repeated)).toMatchObject({ added: 0, duplicates: result.rows.length });
    expect(result.rows.find((row) => row.anchor)).toMatchObject({
      title: 'The Book',
      author: 'Somebody',
      note: 'Comment',
      anchor: { quote: { exact: 'Excerpt' } },
    });
  });
  it('rejects corrupted native backups without clobbering local changes', async () => {
    const row = (await parse('bookmarks.html')).rows[0]!;
    await db.annotations.add({ ...row, note: 'local edit' });
    const imported = await parseImport('backup.json', exportLibrary([row], 'json'));
    const result = await saveImport(imported);
    expect(result.issues.join(' ')).toContain('conflict');
    expect((await db.annotations.get(row.id))?.note).toBe('local edit');
    const invalid = await parseImport(
      'backup.json',
      exportLibrary([{ ...row, url: 'javascript:alert(1)' }], 'json'),
    );
    expect(invalid.rows).toEqual([]);
    expect(invalid.issues).toHaveLength(1);
  });
  it.each(['json', 'csv', 'html', 'md'] as const)(
    'round-trips %s with IDs, full selectors, Unicode and conflicting punctuation',
    async (format) => {
      const row: Annotation = {
        ...(await parse('hypothesis.json')).rows[0]!,
        title: '<script>alert(1)</script>',
        note: '=formula,\n日本語 -- "quotes" & <iframe>',
        snapshot: 'An offline copy',
      };
      const encoded = exportLibrary([row], format);
      if (format === 'html') expect(encoded).not.toContain('<script>');
      if (format === 'json') expect(JSON.parse(encoded).items[0].target.selector[0].exact).toBe('Quote');
      const decoded = await parseImport('backup.' + format, encoded);
      expect(decoded.issues).toEqual([]);
      expect(decoded.rows).toEqual([row]);
      const legacy = encoded.replaceAll('gari-record',v1Namespace+'-record').replaceAll('data-gari','data-'+v1Namespace).replaceAll('Gari record',originalVault+' record').replaceAll('urn:gari:','urn:'+v1Namespace+':');
      expect(parseImport('backup.'+format,legacy).rows).toEqual([row]);
    },
  );
});
