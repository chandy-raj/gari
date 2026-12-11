// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../lib/db';
import { parseImport, previewImport, saveImport } from '../lib/migration';
import { revisions } from '../lib/migration-reconcile';

const notebook = (text: string) =>
  parseImport(
    'book.html',
    readFileSync('tests/fixtures/migration/notebook.html', 'utf8').replace('Thought', text),
  );

beforeEach(async () => {
  await db.annotations.clear();
  await revisions.clear();
});

it('reviews Kindle updates without editing notes or baselines and blocks stale approvals', async () => {
  await saveImport(notebook('Initial'));
  const incoming = notebook('Revision');
  const plan = await previewImport(incoming);
  expect(plan).toMatchObject({ added: 0, updated: 1, duplicates: 1, issues: [] });
  const [row] = await db.annotations.bulkGet(plan.ids);
  expect(row?.note).toBe('Initial');
  expect(await revisions.count()).toBe(0);
  await db.annotations.update(row!.id, { note: 'Edited locally' });
  await expect(saveImport(incoming, [], plan)).rejects.toThrow(/Review these files again/);
  const reread = await previewImport(incoming);
  expect(reread.updated).toBe(0);
  expect(reread.issues[0]).toMatch(/conflict/);
  expect((await db.annotations.get(row!.id))?.note).toBe('Edited locally');
  expect(await revisions.count()).toBe(0);
});

it('rolls back a planned update when a different pending entry is added elsewhere', async () => {
  await saveImport(notebook('Initial'));
  const incoming = notebook('Revision');
  const extra = parseImport('links.txt', 'https://example.net/fern');
  incoming.rows.push(...extra.rows);
  const plan = await previewImport(incoming);
  expect(plan).toMatchObject({ added: 1, updated: 1 });
  await saveImport(extra);
  await expect(saveImport(incoming, [], plan)).rejects.toThrow(/Review these files again/);
  expect((await db.annotations.toArray()).find((row) => row.anchor)?.note).toBe('Initial');
  expect(await revisions.count()).toBe(0);
});
