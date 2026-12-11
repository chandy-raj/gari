// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from './db';

export const attachments = { pdfs: db.table<{ url: string; blob: Blob }>('pdfs') };

export async function getPdf(url: string) {
  return (await attachments.pdfs.get(url))?.blob;
}

export async function savePdf(url: string, blob: Blob) {
  await attachments.pdfs.put({ url, blob });
}

function normalize(name: string) {
  return name
    .replace(/\.pdf$/i, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[-_\s]+/g, ' ')
    .trim();
}

export async function matchPdf(filename: string, pending: { url: string; title: string }[] = []) {
  const name = normalize(filename);
  const byUrl = new Set<string>();
  const byTitle = new Set<string>();
  const consider = (row: { url: string; title: string }) => {
    try {
      const last = new URL(row.url).pathname.split('/').pop() ?? '';
      if (normalize(decodeURIComponent(last)) === name) byUrl.add(row.url);
    } catch {
      /* A malformed URL can still have an exact title match. */
    }
    if (normalize(row.title) === name) byTitle.add(row.url);
  };
  pending.forEach(consider);
  await db.annotations.each(consider);
  const matches = byUrl.size ? byUrl : byTitle;
  if (!matches.size) throw new Error('No matching bookmark.');
  if (matches.size > 1) throw new Error('Ambiguous title. Match the URL filename.');
  return [...matches][0]!;
}
