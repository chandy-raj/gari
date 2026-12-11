// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../lib/db';
import { parseImport, saveImport } from '../lib/migration';
const fixture = (name: string) => readFileSync('tests/fixtures/migration/' + name, 'utf8');
const clip = (metadata: string, text: string) =>
  'Book (Writer)\r\n- ' + metadata + '\r\n\r\n' + text + '\r\n==========\r\n';
beforeEach(async () => {
  await db.annotations.clear();
  await db.table('settings').clear();
});
it.each([
  ['Añadido el martes, 27 de junio de 2023 17:05:02', '2023-06-27T17:05:02.000Z'],
  ['Hinzugefügt am Freitag, 3. März 2023', '2023-03-03T00:00:00.000Z'],
  ['追加日: ２０２４年２月２９日 午後 ３:０１', '2024-02-29T15:01:00.000Z'],
  ['Добавлено 21 сентября 2025 г.', '2025-09-21T00:00:00.000Z'],
  ['Added on Friday, May 3, 2024 12:34 AM', '2024-05-03T00:34:00.000Z'],
  ['١٨/٠٤/٢٠٢٤', '2024-04-18T00:00:00.000Z'],
])('reads international date %s without guessing the device time zone', (when, iso) => {
  const out = parseImport('My Clippings.txt', clip('Highlight | Location ١٬٢٣٤–١٬٢٣٥ | ' + when, 'Quote'));
  expect(out.rows[1]).toMatchObject({ created: iso, location: '1234' });
  expect(out.issues).toEqual([]);
});
it.each(['01/02/2024', '2023年2月29日', 'Jan 2', '2024-14-17'])(
  'flags ambiguous or invalid %s and keeps original metadata',
  (when) => {
    const out = parseImport('Clippings.txt', clip('Заметка | Позиция 7 | ' + when, 'мысль'));
    expect(out.issues.join(' ')).toMatch(/date/i);
    expect(out.rows[1]).toMatchObject({
      note: 'мысль',
      description: expect.stringContaining(when),
    });
  },
);
it('retains the first reliable time and expands a partial clipping once, even across files', async () => {
  const partial = clip('Your Highlight | Location 17 | 2023-07-23', 'Short').split('==========')[0]!;
  const whole = clip('Highlight | Location 17 | 2023-07-24', 'Short and complete');
  const note = clip('Note | Location 17 | Added on Monday', 'Annotation');
  const first = parseImport('Clippings.txt', partial);
  expect(first.issues.join(' ')).toMatch(/truncated/);
  await saveImport(first);
  const more = parseImport('Clippings.txt', whole + note + note);
  expect(more.rows[1]).toMatchObject({
    created: '2023-07-24T00:00:00.000Z',
    note: 'Annotation',
  });
  expect(await saveImport(more)).toMatchObject({ added: 0, updated: 1 });
  expect(await saveImport(first)).toMatchObject({ added: 0, updated: 0 });
  expect(await db.annotations.get(first.rows[1]!.id)).toMatchObject({
    created: '2023-07-23T00:00:00.000Z',
    note: 'Annotation',
    anchor: { quote: { exact: 'Short and complete' } },
  });
});
it('updates a loaded notebook in place, keeps local data and never erases a missing note', async () => {
  const load = (note: string, quote = 'Words') =>
    parseImport('Notebook.html', fixture('notebook.html').replace('Thought', note).replace('Words', quote));
  const original = load('first');
  await saveImport(original);
  const row = original.rows[1]!;
  await db.annotations.put({
    ...row,
    tags: ['mine'],
    color: 'moss',
    private: true,
  });
  expect(await saveImport(load('second', 'Edited'))).toMatchObject({
    added: 0,
    updated: 1,
  });
  expect(await saveImport(load('second', 'Edited'))).toMatchObject({
    added: 0,
    updated: 0,
    duplicates: 2,
  });
  expect(await saveImport(load('', 'Edited'))).toMatchObject({
    added: 0,
    updated: 0,
  });
  const saved = await db.annotations.get(row.id);
  expect(saved).toMatchObject({
    tags: ['mine'],
    color: 'moss',
    private: true,
    note: 'second',
    anchor: { quote: { exact: 'Edited' } },
  });
  await db.annotations.put({ ...saved!, note: 'my local version' });
  const conflicts = await saveImport(load('third', 'Edited'));
  expect(conflicts.issues.join(' ')).toMatch(/conflict/);
  expect(await db.annotations.count()).toBe(2);
  expect((await db.annotations.get(row.id))?.note).toBe('my local version');
});
it.each([
  'diigo.csv',
  'diigo.html',
  'diigo.rdf',
  'apple.csv',
  'bookmarks.html',
  'chrome.html',
  'firefox.html',
  'google.html',
  'hypothesis.json',
  'kindle.csv',
  'kindle.html',
  'notebook.html',
  'pocket.html',
  'raindrop.csv',
  'readwise.csv',
  'rss.xml',
  'safari.html',
  'urls.txt',
  'clippings.txt',
])('re-imports %s without growing or replacing local rows', async (name) => {
  const read = () => parseImport(name, fixture(name));
  await saveImport(read());
  const before = await db.annotations.toArray();
  expect(before.length).toBeGreaterThan(0);
  expect(await saveImport(read())).toMatchObject({ added: 0, updated: 0 });
  expect(await db.annotations.toArray()).toEqual(before);
});

it('retains an embedded cover and ASIN deep link without following remote image sources', () => {
  const tiny =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const read = (src: string) =>
    parseImport(
      'kindle.html',
      fixture('notebook.html') +
        '<input name="asin" value="B012345678"><img class="bookCover" src="' +
        src +
        '">',
    );
  expect(read(tiny).rows[0]?.cover).toBe(tiny);
  expect(read(tiny).rows[1]?.kindleUrl).toBe('kindle://book?asin=B012345678&location=56');
  expect(read('https://remote.invalid/cover.png').rows[0]?.cover).toBeUndefined();
  expect(read('data:image/svg+xml;base64,PHN2Zz4=').rows[0]?.cover).toBeUndefined();
});
it('adds newly loaded positions without deleting earlier Notebook entries', async () => {
  const sample = fixture('notebook.html');
  const first = parseImport('notebook.html', sample);
  await saveImport(first);
  const next = parseImport('notebook.html', sample.replace('56', '88').replace('Words', 'Other'));
  expect(await saveImport(next)).toMatchObject({ added: 1, duplicates: 1, updated: 0 });
  expect(await db.annotations.count()).toBe(3);
  expect(await db.annotations.get(first.rows[1]!.id)).toEqual(first.rows[1]);
});
