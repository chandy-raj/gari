// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { it, expect } from 'vitest';
import { createVault } from '../lib/vault';

const passphrase = 'orchard stream maple valley ' + crypto.randomUUID();
const row = { id: 'a', url: 'https://local.example.test/', note: 'private message', tags: ['secret-tag'] };

it('rekeys existing data, leaves only a wrapped key, blocks mutation, and recovers on restart', async () => {
  const name = 'test-lock-' + crypto.randomUUID();
  const vault = createVault(name, []);
  const rows = vault.table<typeof row>('annotations');
  const documents = vault.table<{ url: string; blob: Blob }>('pdfs');
  await rows.add(row);
  await documents.put({ url: row.url, blob: new Blob(['old file']) });
  const raw = new Dexie(name);
  await raw.open();
  const old = await raw.table('annotations').toCollection().first();
  // The first encrypted device records predate session generations.
  const legacy = await raw.table('keys').get('device');
  delete legacy.epoch;
  await raw.table('keys').put(legacy);
  await vault.lock.enable(passphrase, 1);
  expect((await vault.lock.status()).locked).toBe(true);
  const wrapped = await raw.table('keys').get('device');
  expect(wrapped.cipher).toBeUndefined();
  expect(wrapped.index).toBeUndefined();
  expect(wrapped.box.byteLength).toBe(80);
  expect(JSON.stringify(wrapped)).not.toContain(passphrase);
  expect((await raw.table('annotations').toCollection().first()).id).not.toBe(old.id);
  await expect(rows.get(row.id)).rejects.toThrow(/locked/i);
  await expect(rows.clear()).rejects.toThrow(/locked/i);
  await expect(vault.lock.unlock('an incorrect passphrase')).rejects.toThrow(/passphrase/i);
  await vault.lock.unlock(passphrase);
  expect(await rows.get(row.id)).toEqual(row);
  expect(await (await documents.get(row.url))?.blob.text()).toBe('old file');
  vault.close();
  const reopened = createVault(name, []);
  const current = reopened.table<typeof row>('annotations');
  await expect(current.toArray()).rejects.toThrow(/locked/i);
  await reopened.lock.unlock(passphrase);
  await expect(reopened.lock.disable('another incorrect passphrase')).rejects.toThrow(/passphrase/i);
  await reopened.lock.disable(passphrase);
  expect((await reopened.lock.status()).enabled).toBe(false);
  expect(await current.get(row.id)).toEqual(row);
  expect((await raw.table('keys').get('device')).cipher.extractable).toBe(false);
  reopened.close();
  raw.close();
}, 25000);

it('aborts the entire key rotation when one of the old records fails authentication', async () => {
  const name = 'test-rollback-' + crypto.randomUUID();
  const vault = createVault(name, []);
  const rows = vault.table<typeof row>('annotations');
  await rows.add(row);
  await vault.table<{ id: string; note: string }>('outlines').put({ id: 'other', note: 'library' });
  const raw = new Dexie(name);
  await raw.open();
  const record = await raw.table('outlines').toCollection().first();
  await raw.table('outlines').put({ ...record, box: new ArrayBuffer(30) });
  await expect(vault.lock.enable(passphrase, 5)).rejects.toThrow();
  expect((await vault.lock.status()).enabled).toBe(false);
  expect(await rows.get(row.id)).toEqual(row);
  expect((await raw.table('keys').get('device')).cipher.extractable).toBe(false);
  vault.close();
  raw.close();
}, 15000);

it('authenticates the idle setting and rejects a damaged wrapped key without resetting records', async () => {
  const name = 'test-corrupt-' + crypto.randomUUID();
  const vault = createVault(name, []);
  const rows = vault.table<typeof row>('annotations');
  await rows.add(row);
  await vault.lock.enable(passphrase, 5);
  const raw = new Dexie(name);
  await raw.open();
  const wrapped = await raw.table('keys').get('device');
  const store = raw.table('keys');
  await store.put({ ...wrapped, minutes: 60 });
  await expect(vault.lock.unlock(passphrase)).rejects.toThrow(/damaged/);
  await expect(rows.get(row.id)).rejects.toThrow(/locked/i);
  await store.put({ ...wrapped, box: new ArrayBuffer(80) });
  await expect(vault.lock.unlock(passphrase)).rejects.toThrow(/damaged/);
  await expect(rows.clear()).rejects.toThrow(/locked/i);
  await store.put(wrapped);
  await vault.lock.unlock(passphrase);
  expect(await rows.get(row.id)).toEqual(row);
  vault.close();
  raw.close();
}, 15000);
