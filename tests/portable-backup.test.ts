// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { it, expect } from 'vitest';
import { createVault } from '../lib/vault';
import { saveLibrary, restoreLibrary } from '../lib/portable-backup';

it('restores offline records and binary documents under fresh keys without including credentials or granting permission', async () => {
  const source = createVault('archive-source', []),
    fresh = createVault('archive-fresh', []);
  const password = 'test passphrase for fixtures';
  const row = {
    id: 'a',
    url: 'https://example.org/',
    created: '2026-01-01',
    title: 'Sample',
    tags: ['test'],
    color: 'moss',
    note: 'canary-3165',
    private: true,
    snapshot: 'Saved text',
    watch: true,
  };
  try {
    await source.table('annotations').add(row);
    await source.table('settings').bulkAdd([
      { id: 'readwise-token', value: 'secret' },
      { id: 'collections', value: ['Garden'] },
      { id: 'study-words-v1', value: [{ word: 'moss', url: row.url, title: 'Sample' }] },
    ]);
    await source
      .table('pdfs')
      .add({ url: row.url, blob: new Blob(['%PDF-1.7\nfixture'], { type: 'application/pdf' }) });
    await source.table('outlines').add({ id: 'o', title: 'My reading', revision: 1, items: [] });
    const file = await saveLibrary(source, password);
    expect(new TextDecoder().decode(file)).not.toContain(row.note);
    const broken = file.slice();
    broken[broken.length - 1] = broken[broken.length - 1]! ^ 1;
    await expect(restoreLibrary(fresh, broken, password)).rejects.toThrow();
    await expect(restoreLibrary(fresh, file, 'another password')).rejects.toThrow();
    expect(await fresh.table('annotations').count()).toBe(0);
    await fresh.table('settings').put({ id: 'readwise', value: { connected: true, send: true } });
    await expect(restoreLibrary(fresh, file, password)).rejects.toThrow(/empty/);
    expect(await fresh.table('annotations').count()).toBe(0);
    await fresh.table('settings').clear();
    await fresh
      .table('syncState')
      .add({ id: 'library', owner: 'prior', pending: [], update: new Uint8Array(2) });
    await expect(restoreLibrary(fresh, file, password)).rejects.toThrow(/empty/);
    expect(await fresh.table('pdfs').count()).toBe(0);
    await fresh.table('syncState').clear();
    let checks = 0;
    await expect(restoreLibrary(fresh, file, password, () => ++checks === 1)).rejects.toThrow(/Stay offline/);
    expect(await fresh.table('annotations').count()).toBe(0);
    expect(await fresh.table('pdfs').count()).toBe(0);
    expect(await restoreLibrary(fresh, file, password)).toBe(5);
    expect(await fresh.table('annotations').get('a')).toEqual({ ...row, watch: undefined });
    expect(await fresh.table('settings').get('readwise-token')).toBeUndefined();
    expect(await fresh.table('settings').get('collections')).toEqual({
      id: 'collections',
      value: ['Garden'],
    });
    const pdf = await fresh.table<{ url: string; blob: Blob }>('pdfs').get(row.url);
    expect(await pdf!.blob.text()).toBe('%PDF-1.7\nfixture');
    await expect(restoreLibrary(fresh, file, password)).rejects.toThrow(/empty/);
    expect(await fresh.table('annotations').count()).toBe(1);
  } finally {
    source.close();
    fresh.close();
  }
}, 60000);

it('refuses malformed preferences and outlines before creating an unusable archive', async () => {
  const vault = createVault('backup-schema', []);
  try {
    for (const entry of [
      { id: 'pinned-searches', value: { bad: true } },
      { id: 'study-words-v1', value: [{ word: 'oak', url: 'file:///private', title: 'Tree' }] },
      { id: 'reader-lenses-v1', value: [{ name: 'Broken' }] },
      { id: 'annotation-meanings', value: { moss: ['array'] } },
      { id: 'synthesis-' + '0'.repeat(64), value: ['text'] },
    ]) {
      await vault.table('settings').add(entry);
      await expect(saveLibrary(vault, 'secure example password')).rejects.toThrow(/damaged/);
      await vault.table('settings').clear();
    }
    await vault.table('outlines').add({ id: 'broken', title: 'Legacy' });
    await expect(saveLibrary(vault, 'secure example password')).rejects.toThrow(/damaged/);
    expect(await vault.table('outlines').count()).toBe(1);
  } finally {
    vault.close();
  }
});
