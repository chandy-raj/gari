// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';
import { createVault } from '../lib/vault';

const sample = {
  id: 'private-record-id',
  url: 'https://hidden-url.invalid/',
  title: 'hidden-title',
  tags: ['hidden-tag'],
  snapshot: 'hidden-cache',
  image: 'hidden-picture',
  note: 'hidden-note',
  created: '2026-12-04',
};

it('encrypts every persisted field and secondary index, supports binary data and authenticates the row identity', async () => {
  const name = 'test-vault-' + crypto.randomUUID();
  const vault = createVault(name, []);
  const annotations = vault.table<typeof sample>('annotations');
  const pdfs = vault.table<{ url: string; blob: Blob }>('pdfs');
  const sync = vault.table<{ id: string; update: Uint8Array; pending: Uint8Array[] }>('syncState');
  await annotations.add(sample);
  await annotations.add({ ...sample, id: 'another', url: 'https://other.invalid/' });
  await pdfs.add({ url: sample.url, blob: new Blob(['hidden-pdf'], { type: 'application/pdf' }) });
  const bytes = new TextEncoder().encode('hidden-delta');
  await sync.add({ id: sample.id, update: bytes, pending: [bytes] });
  expect(await annotations.where('url').equals(sample.url).toArray()).toEqual([sample]);
  expect(await (await pdfs.get(sample.url))!.blob.text()).toBe('hidden-pdf');
  expect(await sync.get(sample.id)).toEqual({ id: sample.id, update: bytes, pending: [bytes] });
  const raw = new Dexie(name);
  await raw.open();
  const { cipher, index } = (await raw.table('keys').get('device'))!;
  for (const key of [cipher, index]) {
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  }
  for (const store of raw.tables.filter((t) => t.name !== 'keys')) {
    for (const record of await store.toArray()) {
      expect(JSON.stringify(record)).not.toMatch(/hidden-|private-record-id|2026-12-04/);
      expect(Object.keys(record).sort()).toEqual(
        store.name === 'annotations' ? ['box', 'id', 'iv', 'lookup'] : ['box', 'id', 'iv'],
      );
      expect(record.box.byteLength).toBeGreaterThan(16);
    }
  }
  const [a, b] = await raw.table('annotations').toArray();
  await raw.table('annotations').put({ ...a, box: b.box, iv: b.iv });
  await expect(annotations.toArray()).rejects.toThrow();
  raw.close();
  vault.close();
});

it('preserves both source and destination when overlapping IDs disagree', async () => {
  const name = 'test-vault-' + crypto.randomUUID();
  const source = 'test-source-' + crypto.randomUUID();
  const first = createVault(name, []);
  await first.table<typeof sample>('annotations').add(sample);
  first.close();
  const legacy = new Dexie(source);
  legacy.version(1).stores({ annotations: 'id,url' });
  await legacy.table('annotations').add({ ...sample, note: 'changed offline' });
  legacy.close();
  const upgrade = createVault(name, [source]);
  await expect(upgrade.table<typeof sample>('annotations').toArray()).rejects.toThrow(/conflict/i);
  upgrade.close();
  const old = new Dexie(source);
  await old.open();
  expect((await old.table('annotations').get(sample.id))?.note).toBe('changed offline');
  old.close();
  const current = createVault(name, []);
  expect(await current.table<typeof sample>('annotations').get(sample.id)).toEqual(sample);
  current.close();
});

it('rejects a missing device key without replacing it or deleting inaccessible records', async () => {
  const name = 'test-vault-' + crypto.randomUUID();
  const first = createVault(name, []);
  await first.table<typeof sample>('annotations').put(sample);
  first.close();
  const raw = new Dexie(name);
  await raw.open();
  await raw.table('keys').clear();
  const second = createVault(name, []);
  await expect(
    second.table<typeof sample>('annotations').put({ ...sample, note: 'replacement' }),
  ).rejects.toThrow(/key unavailable/i);
  expect(await raw.table('keys').count()).toBe(0);
  expect(await raw.table('annotations').count()).toBe(1);
  second.close();
  raw.close();
});

it('uses new nonces, detects altered lookup indexes and rolls back a failed update', async () => {
  const name = 'test-vault-' + crypto.randomUUID();
  const vault = createVault(name, []);
  const rows = vault.table<typeof sample>('annotations');
  await rows.add(sample);
  const raw = new Dexie(name);
  await raw.open();
  const before = await raw.table('annotations').toCollection().first();
  await rows.put(sample);
  const after = await raw.table('annotations').toCollection().first();
  expect(after.iv).not.toEqual(before.iv);
  expect(after.id).toEqual(before.id);
  expect(after.lookup).toEqual(before.lookup);
  await expect(
    vault.transaction('rw', rows, async () => {
      await rows.put({ ...sample, note: 'interrupted' });
      throw Error('interrupted');
    }),
  ).rejects.toThrow('interrupted');
  expect(await rows.get(sample.id)).toEqual(sample);
  await raw.table('annotations').update(after.id, { lookup: after.id });
  await expect(rows.get(sample.id)).rejects.toThrow(/authenticated/);
  raw.close();
  vault.close();
});

it('fails closed on an unexpected structured value instead of retiring a lossy copy', async () => {
  const name = 'test-vault-' + crypto.randomUUID();
  const source = 'test-source-' + crypto.randomUUID();
  const old = new Dexie(source);
  old.version(1).stores({ annotations: 'id' });
  await old.table('annotations').add({ ...sample, attachment: new Blob(['unexpected attachment']) });
  old.close();
  const vault = createVault(name, [source]);
  await expect(vault.table<typeof sample>('annotations').count()).rejects.toThrow(/unsupported|conflict/i);
  vault.close();
  const preserved = new Dexie(source);
  await preserved.open();
  expect(await (await preserved.table('annotations').get(sample.id)).attachment.text()).toEqual(
    'unexpected attachment',
  );
  preserved.close();
});
