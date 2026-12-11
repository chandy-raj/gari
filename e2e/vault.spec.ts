// SPDX-License-Identifier: AGPL-3.0-or-later
import { originalVault } from '../lib/v1-compat';
import { test, expect } from './fixture';
import { readRows, vaultFixture } from './vault';

test('signed-out upgrade verifies the previous profile, attachments and linked records before retiring old stores', async ({
  extension,
}) => {
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await worker.evaluate(async (previousName) => {
    const note = {
      id: 'legacy-id',
      url: 'https://journal.example.test/',
      title: 'Field journal',
      tags: ['orchard'],
      color: 'moss',
      created: '2026-10-01',
      note: 'Sample from yesterday',
      snapshot: 'An earlier copy',
    };
    for (const [suffix, tables] of Object.entries({
      '': {
        annotations: [note],
        backups: [{ day: '2026-10-02', rows: [note] }],
        syncState: [
          {
            id: 'library',
            owner: 'https://account.invalid/user',
            update: new Uint8Array([2, 8]),
            pending: [],
          },
        ],
        captures: [{ id: 'tmp', url: note.url, title: note.title, image: 'old screenshot' }],
        support: [{ id: 'highlights', count: 17, seen: false }],
      },
      ' attachments': {
        pdfs: [{ url: note.url, blob: new Blob(['%PDF-old'], { type: 'application/pdf' }) }],
      },
      ' classroom': {
        readings: [{ id: 'reading', prompt: 'Look again' }],
        members: [{ id: 'member', code: 'private-code' }],
        drafts: [{ id: 'draft', comments: { one: 'Thank you' } }],
      },
      ' research': { outlines: [{ id: 'outline', title: 'Thesis', items: [], revision: 2 }] },
    })) {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(previousName + suffix, 10);
        request.onupgradeneeded = () => {
          for (const [name, rows] of Object.entries(tables)) {
            const store = request.result.createObjectStore(name, {
              keyPath: name === 'pdfs' ? 'url' : name === 'backups' ? 'day' : 'id',
            });
            for (const row of rows) store.add(row);
          }
        };
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      });
    }
  }, originalVault);
  const page = await extension.newPage();
  await page.goto(new URL('/library.html', worker.url()).href);
  await expect(page.locator('article').first()).toContainText('Field journal');
  await expect.poll(async () => (await readRows(page))[0]?.note).toBe('Sample from yesterday');
  expect(
    await page.evaluate(async (previousName) =>
      (await indexedDB.databases()).map((db) => db.name).filter((name) => name?.startsWith(previousName)),
      originalVault,
    ),
  ).toEqual([]);
  expect(
    await vaultFixture(
      page,
      `Promise.all([db.backups.get('2026-10-02').then(b=>b.rows[0].note),
    db.syncState.get('library').then(s=>Array.from(s.update)),db.captures.get('tmp').then(c=>c.image),
    db.support.get('highlights').then(s=>s.count),db.table('pdfs').get('https://journal.example.test/').then(p=>p.blob.text()),
    db.table('readings').get('reading').then(r=>r.prompt), db.table('members').get('member').then(m=>m.code),
    db.table('drafts').get('draft').then(d=>d.comments.one),db.table('outlines').get('outline').then(o=>o.title)])`,
    ),
  ).toEqual([
    'Sample from yesterday',
    [2, 8],
    'old screenshot',
    17,
    '%PDF-old',
    'Look again',
    'private-code',
    'Thank you',
    'Thesis',
  ]);
  await page.reload();
  await expect(page.locator('article')).toHaveCount(1);
  expect(await readRows(page)).toHaveLength(1);
});
