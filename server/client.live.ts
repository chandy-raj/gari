// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';
import type { db as schema } from '../lib/db';
import { accountClient, connectVault } from '../lib/syncTransport';
import { generateSecret } from '../lib/sync';

it('synchronizes two independent IndexedDB stores through a real PocketBase server', async () => {
  const remote = process.env.GARI_TEST_URL!;
  const laptop = accountClient(remote);
  const phone = accountClient(remote);
  const email = 'sync@example.test';
  const password = crypto.randomUUID();
  const secret = generateSecret();
  await laptop.collection('users').create({email, password, passwordConfirm: password});
  await laptop.collection('users').authWithPassword(email, password);
  await phone.collection('users').authWithPassword(email, password);
  const db = new Dexie('test-laptop-' + crypto.randomUUID()) as typeof schema;
  db.version(1).stores({annotations: 'id',syncState: 'id'});
  const second = new Dexie('test-phone-' + crypto.randomUUID()) as typeof schema;
  second.version(1).stores({annotations: 'id',syncState: 'id'});
  await db.annotations.add({
    id: 'entry', title: 'Sensitive title', url: 'https://journal-479c9b92.private.example/', color: 'ochre',
    note: 'personal-note-346a93d8', tags: [], created: '2026-12-09', snapshot: 'device-only',
  });
  const a = await connectVault(laptop, secret, db);
  await expect(connectVault(phone, generateSecret(), second)).rejects.toThrow('key');
  const b = await connectVault(phone, secret, second);
  await a();
  await b();
  expect(await second.annotations.get('entry')).toMatchObject({note: 'personal-note-346a93d8'});
  expect((await second.annotations.get('entry'))?.snapshot).toBeUndefined();
  await db.annotations.update('entry', {note: 'laptop personal-note-346a93d8'});
  await second.annotations.update('entry', {note: 'personal-note-346a93d8 phone'});
  await Promise.all([a(), b()]);
  await Promise.all([a(), b()]);
  const records = await laptop.collection('changes').getFullList();
  expect(records).toHaveLength(3);
  for (const text of ['Sensitive title', 'journal-479c9b92.private.example', 'device-only', 'personal-note-346a93d8']) {
    expect(JSON.stringify(records)).not.toContain(text);
  }
  for (const storage of [db, second]) {
    expect((await storage.annotations.get('entry'))?.note).toBe('laptop personal-note-346a93d8 phone');
  }
  await second.annotations.delete('entry');
  await b();
  await a();
  expect(await db.annotations.count()).toBe(0);
  await laptop.collection('changes').create({ owner:laptop.authStore.record!.id,
    payload:'invalid-ciphertext', batch:crypto.randomUUID() });
  await second.annotations.add({id:'unsent', note:'unpublished', tags:[], color:'fjord',
    title:'Kept locally', created:'2026-12-02', url:'https://unsent.example/'});
  await expect(b()).rejects.toThrow();
  expect((await second.annotations.get('unsent'))?.note).toBe('unpublished');
  expect(await laptop.collection('changes').getFullList()).toHaveLength(5);
  db.close();
  second.close();
}, 15000);
