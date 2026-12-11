// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { test, expect, vi } from 'vitest';
import { singleWord } from '../lib/study-word';
import { bundled, downloadPack, readPack, lookup, verify } from '../lib/study-dictionary';
import {
  installed,
  install,
  removePack,
  sortPacks,
  words,
  saveBoxedWord,
  saveWord,
} from '../lib/study-storage';
import { ankiClient, prepareNotes } from '../lib/study-anki';

test('Single-word detection accepts punctuation, inflections and Unicode without crossing word boundaries', () => {
  expect(singleWord(' (“Mosses!”) ')).toBe('mosses');
  expect(singleWord('“ನೀರು”')).toBe('ನೀರು');
  expect(singleWord('cafe\u0301')).toBe('café');
  expect(singleWord('mother-in-law')).toBe('mother-in-law');
  for (const phrase of ['a paragraph', 'three...words', 'https://example.test', '123', 'a@b', 'one\nword'])
    expect(singleWord(phrase)).toBe('');
});
test('Packs fail closed on malformed, oversized or changed data and unsupported rights', async () => {
  const pack = bundled[0]!;
  const file = await downloadPack(pack);
  expect(await readPack(file)).toEqual(pack);
  const changed = JSON.parse(await file.text());
  changed.pack.entries[0].meaning = 'forged';
  await expect(readPack(new Blob([JSON.stringify(changed)]))).rejects.toThrow(/checksum/i);
  await expect(readPack(new Blob([new Uint8Array(8 * 1024 * 1024 + 1)]))).rejects.toThrow(/size/i);
  for (const extra of [
    { license: 'proprietary' },
    { attribution: '' },
    { notices: '<script>alert(1)</script>' },
    { script: 'alert(1)' },
    { entries: [] },
    { entries: [{ word: 'term', meaning: '<img src=x>' }] },
  ]) {
    expect(() => verify({ ...pack, ...extra })).toThrow();
  }
  const custom = {
    ...pack,
    id: 'user-en',
    notices: 'Original terms\nAttribution',
    entries: [
      { word: 'moss', meaning: 'test' },
      { word: 'run', meaning: 'test' },
    ],
  };
  expect(await readPack(await downloadPack(custom))).toEqual(custom);
  expect(lookup(custom, 'mosses')[0]?.word).toBe('moss');
  expect(lookup(custom, 'running')[0]?.word).toBe('run');
});
test('Local lookup saves nothing. Page and global Words keep a chosen meaning when a pack is removed', async () => {
  const [en, kn] = bundled;
  await install(en!);
  await install(kn!);
  expect(lookup(kn!, 'ನೀರು')[0]?.meaning).toMatch(/water/i);
  const hit = lookup(en!, 'mosses')[0]!;
  expect(hit.word).toBe('moss');
  expect(lookup(en!, 'neverfound')).toEqual([]);
  expect(await words()).toEqual([]);
  const url = 'https://example.org/forest';
  await saveWord({
    url,
    title: 'Forest',
    word: 'Moss',
    entry: hit,
    source: en!.source,
    edition: en!.edition,
  });
  await saveBoxedWord({
    id: 'box',
    mark: 'box',
    url,
    title: 'Forest',
    anchor: { quote: { exact: 'Moss' } },
  } as never);
  expect(await words()).toHaveLength(1);
  expect(await words(url)).toHaveLength(1);
  expect(await words(url + '2')).toEqual([]);
  await sortPacks(kn!.id, -1);
  expect((await installed())[0]?.id).toBe(kn!.id);
  await expect(install({ ...en!, edition: en!.edition + 1, entries: [] })).rejects.toThrow();
  expect(await installed()).toContainEqual(en);
  await removePack(en!.id);
  expect((await words())[0]?.entry).toEqual(hit);
  await removePack(kn!.id);
});
test('Anki sends only confirmed cards to loopback, strips URL when removed and deduplicates an uncertain retry', async () => {
  const calls: string[] = [];
  let added = 0;
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe('http://127.0.0.1:8765/');
    expect(init).toMatchObject({
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
    expect(String(init!.body)).not.toMatch(/secret|source.invalid|<script>/);
    const { action, params } = JSON.parse(String(init!.body));
    calls.push(action);
    if (action === 'addNote') {
      expect(params.note.fields.Front).toBe('&lt;script&gt;');
      expect(params.note.options.allowDuplicate).toBe(false);
      added++;
      throw Error('lost reply');
    }
    const result =
      action === 'modelFieldNames' ? ['Front', 'Back'] : action === 'findNotes' ? (added ? [42] : []) : [];
    return Response.json({ result, error: null });
  });
  const client = ankiClient(request);
  const card = {
    front: '<script>',
    back: 'Short meaning',
    url: 'https://source.invalid/?secret=1',
    includeSource: false,
    includeImage: false,
  };
  const notes = await prepareNotes([card, card], 'Biology', 'Basic');
  expect(notes).toHaveLength(1);
  expect(calls).toHaveLength(0);
  await expect(client.send(notes)).rejects.toThrow();
  expect(await client.send(notes)).toEqual({ added: 0, existing: 1 });
  expect(added).toBe(1);
});
