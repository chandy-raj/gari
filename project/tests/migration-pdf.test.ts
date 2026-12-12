// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { db } from '../lib/db';
import { matchPdf, savePdf, getPdf } from '../lib/migration-pdf';

it('links a local PDF uniquely by filename or title without modifying its annotation bytes', async () => {
  const row = {
    id: 'a',
    url: 'https://example.org/Report%2020.pdf',
    title: 'Report',
    note: '',
    tags: [],
    color: 'ochre' as const,
    created: '2023',
  };
  await db.annotations.add(row);
  expect(await matchPdf('Report 20.pdf')).toBe(row.url);
  expect(await matchPdf('Report.pdf')).toBe(row.url);
  const blob = new Blob(['%PDF-1.7\n/Annots /Highlight\n%%EOF'], { type: 'application/pdf' });
  await savePdf(row.url, blob);
  expect(await (await getPdf(row.url))!.text()).toBe(await blob.text());
  await db.annotations.add({ ...row, id: 'b', url: 'https://example.org/another.pdf' });
  await expect(matchPdf('Report.pdf')).rejects.toThrow(/ambiguous/i);
  await expect(matchPdf('missing.pdf')).rejects.toThrow(/no matching/i);
});

it('previews a matching PDF and a new bookmark together, commits once and skips repeats', async () => {
  const { parseImport, previewImport, saveImport } = await import('../lib/migration');
  const url = 'https://example.org/forest.pdf';
  const notes = parseImport('links.txt', url);
  const pdf = new File(['%PDF-1.7\nfixture'], 'forest.pdf', { type: 'application/pdf' });
  const plan = await previewImport(notes, [pdf]);
  expect(plan).toMatchObject({ added: 1, pdfs: [url], duplicates: 0, issues: [] });
  expect(await getPdf(url)).toBeUndefined();
  expect(await db.annotations.get(notes.rows[0]!.id)).toBeUndefined();
  const result = await saveImport(notes, [pdf], plan);
  expect(result).toEqual(plan);
  expect(await (await getPdf(url))?.text()).toBe(await pdf.text());
  expect(await previewImport(notes, [pdf])).toMatchObject({ added: 0, pdfs: [], duplicates: 2 });
});
