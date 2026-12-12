// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../lib/db';
import { bundled, type Pack } from '../lib/study-dictionary';
import {
  install,
  installed,
  sortPacks,
  removePack,
  saveBoxedWord,
  words,
  saveWord,
  removeWord,
} from '../lib/study-storage';
import type { Annotation } from '../lib/model';
const pack = (id: string, meaning = 'Tiny plant'): Pack => ({
  ...bundled[0]!,
  id,
  entries: [{ word: 'moss', meaning }],
});
const first = pack('first'),
  other = pack('other', 'Another meaning');
const row: Annotation = {
  id: 'sample',
  url: 'https://user:secret@example.org/field?token=private#secret',
  title: 'Plant index',
  note: 'private-note',
  tags: ['private-tag'],
  color: 'moss',
  created: '2026-12-09',
  mark: 'box',
  anchor: {
    quote: { exact: 'Moss!', prefix: 'private-context', suffix: '', type: 'TextQuoteSelector' },
    position: { start: 0, end: 5, type: 'TextPositionSelector' },
  },
};
beforeEach(async () => {
  await db.table('settings').clear();
});
it('preserves the selected pack, original order and cached meanings across valid and rejected updates', async () => {
  expect(await installed()).toEqual([]);
  await install(first);
  await install(other);
  expect(await sortPacks('absent', 1)).toEqual([first, other]);
  expect(await sortPacks('other', -25)).toEqual([other, first]);
  await saveBoxedWord(row);
  const cached = (await words())[0]!;
  expect(cached).toMatchObject({
    url: 'https://example.org/field',
    word: 'moss',
    language: 'en',
    edition: 1,
    entry: other.entries[0],
  });
  expect(JSON.stringify(cached)).not.toMatch(/private|secret|user:/);
  const newer = { ...pack('other', 'Revised meaning'), edition: 2 };
  expect(await install(newer)).toEqual([newer, first]);
  await expect(install(newer)).rejects.toThrow(/already installed/);
  await expect(install(other)).rejects.toThrow(/already installed/);
  for (const change of [
    { source: 'Different' },
    { language: 'fr' },
    { attribution: 'Other' },
    { license: 'CC0-1.0' },
  ]) {
    await expect(install({ ...newer, ...change, edition: 3 })).rejects.toThrow(/rights changed/);
  }
  expect(await installed()).toEqual([newer, first]);
  await removePack('other');
  await saveBoxedWord(row);
  expect(await words()).toEqual([cached]);
});
it('rejects a thirteenth pack without losing existing dictionaries', async () => {
  for (let i = 0; i < 12; i++) await install(pack('fixture-' + i));
  const before = await installed();
  await expect(install(pack('overflow'))).rejects.toThrow(/storage limit/);
  expect(await installed()).toEqual(before);
});
it('ignores ineligible selections, saves an offline unknown word, and removes just the requested page entry', async () => {
  await saveBoxedWord({ ...row, mark: 'highlight' });
  await saveBoxedWord({ ...row, anchor: undefined });
  await saveBoxedWord({
    ...row,
    anchor: { ...row.anchor!, quote: { ...row.anchor!.quote, exact: 'two words' } },
  });
  await expect(saveWord({ ...row, word: 'two words' })).rejects.toThrow(/one word/);
  expect(await words()).toEqual([]);
  await saveBoxedWord(row);
  const [initial] = await words();
  expect(initial?.entry).toBeUndefined();
  const elsewhere = { url: 'https://example.org/page', word: 'moss', title: 'Elsewhere' };
  await saveWord(elsewhere);
  await saveWord({ ...initial!, word: 'leaf' });
  await saveWord({ ...initial!, word: 'MOSS', entry: first.entries[0] });
  expect(await words()).toHaveLength(3);
  expect(await words(initial!.url)).toHaveLength(2);
  await removeWord(initial!);
  expect((await words()).map((item) => [item.url, item.word])).toEqual([
    [initial!.url, 'leaf'],
    [elsewhere.url, 'moss'],
  ]);
});
