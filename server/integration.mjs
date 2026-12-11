// SPDX-License-Identifier: AGPL-3.0-or-later
import { checkDevices } from './devices.live.mjs';
import { accessChecks } from './sharing.live.mjs';
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import PocketBase, { BaseAuthStore } from 'pocketbase';
import { isolatedServer } from './isolated.mjs';

const {base, temp, close} = await isolatedServer(process.argv.includes('--bootstrap-only'));
try {
  const sessions = await isolatedServer();
  try { await checkDevices(sessions.base); } finally { await sessions.close(); }
  const alice = new PocketBase(base, new BaseAuthStore());
  const bob = new PocketBase(base, new BaseAuthStore());
  for (const [client, email] of [[alice, 'alice@example.test'], [bob, 'bob@example.test']]) {
    const password = crypto.randomUUID();
    await client.collection('users').create({email, password, passwordConfirm: password});
    await client.collection('users').authWithPassword(email, password);
  }
  const owner = alice.authStore.record.id;
  const vault = {owner, verifier: 'a'.repeat(64)};
  await alice.collection('vaults').create(vault);
  await assert.rejects(alice.collection('vaults').create(vault));
  await assert.rejects(bob.collection('vaults').create(vault));
  const data = {owner, payload: 'encrypted-payload', batch: crypto.randomUUID()};
  const change = await alice.collection('changes').create(data);
  assert.equal((await alice.collection('changes').getFullList()).length, 1);
  await assert.rejects(alice.collection('changes').create(data));
  await assert.rejects(alice.collection('changes').update(change.id, {payload: 'altered'}));
  await assert.rejects(bob.collection('changes').create({...data, batch: crypto.randomUUID()}));
  assert.equal((await bob.collection('changes').getFullList()).length, 0);
  await assert.rejects(bob.collection('changes').getOne(change.id));
  await assert.rejects(bob.collection('users').delete(owner));
  await accessChecks(alice, bob);
  const stale = new PocketBase(base, new BaseAuthStore());
  stale.authStore.save(alice.authStore.token, alice.authStore.record);
  await alice.send('/api/gari/revoke', {method: 'POST'});
  await assert.rejects(stale.collection('users').authRefresh());
  await bob.collection('users').delete(bob.authStore.record.id);
  await assert.rejects(bob.collection('users').authRefresh());
  const live = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'server/live.config.mjs'], {
    env: {...process.env, GARI_TEST_URL: base}, stdio: 'inherit',
  });
  assert.equal((await once(live, 'exit'))[0], 0);
  if (process.argv.includes('--browser')) {
    const browser = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--config', 'server/playwright.config.ts'], {
      env: {...process.env, GARI_TEST_URL: base}, stdio: 'inherit',
    });
    assert.equal((await once(browser, 'exit'))[0], 0);
  }
  const databaseFiles = (await readdir(temp, {recursive:true})).filter(name => /\.db(-wal|-shm)?$/.test(name));
  assert(databaseFiles.includes('data.db'));
  for (const name of databaseFiles) {
    const raw = await readFile(join(temp, name));
    for (const canary of ['journal-479c9b92.private.example', 'personal-note-346a93d8',
      'Where is the moss?', 'Under the trees.', 'Page text with highlighted', 'Note private', 'device-only']) {
      assert(!raw.includes(canary), 'Plaintext found in PocketBase data or logs.');
    }
  }
  console.log('No plaintext canaries found in PocketBase database files, logs or journals.');
  console.log('PocketBase access, deduplication, immutability, global sign-out and deletion passed');
} finally {
  await close();
}
