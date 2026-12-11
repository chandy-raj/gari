// SPDX-License-Identifier: AGPL-3.0-or-later
import { randomBytes } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, cp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import PocketBase, { BaseAuthStore } from 'pocketbase';

export async function isolatedServer(bootstrapOnly = false, legacyRegistration = true) {
  const folder = fileURLToPath(new URL('.', import.meta.url));
  const temp = await mkdtemp(join(tmpdir(), 'gari-test-'));
  const executable = process.env.POCKETBASE ? resolve(process.env.POCKETBASE) :
    execFileSync('which', ['pocketbase'], {encoding:'utf8'}).trim();
  // An absolute server path needs no helper commands. The disposable environment
  // deliberately excludes OS launchers and inherited browser preferences.
  const port = 25000 + Math.floor(Math.random() * 30000);
  const base = 'http://127.0.0.1:' + port;
  const hooks = join(temp,'test_hooks');
  await cp(join(folder, 'pb_hooks'), hooks, {recursive:true});
  // Intercept every outgoing mail in the disposable server, including alerts.
  await writeFile(join(hooks,'capture.pb.js'), `onMailerSend(e => {
    if (e.message.subject === 'Your Gari sign-in code') {
      $os.writeFile($os.getenv('GARI_CAPTURE') + '.code',e.message.html,384)
    }
    if (e.message.html.includes('confirm-password-reset/')) {
      $os.writeFile($os.getenv('GARI_CAPTURE') + '.reset',e.message.html,384)
    }
    if (e.message.html.includes('confirm-verification/')) {
      $os.writeFile($os.getenv('GARI_CAPTURE') + '.verify',e.message.html,384)
    }
    if (e.message.html.includes('#gari-login=')) {
      $os.writeFile($os.getenv('GARI_CAPTURE'),e.message.html,384)
    }
  })`);
  const adminPassword = randomBytes(32).toString('base64url');
  const isolatedEnv = { GARI_TEST_LEGACY_REGISTRATION:legacyRegistration?'1':'0', GARI_CAPTURE:join(temp,'test-message.html'), GARI_TEST_URL:base, PATH: join(temp, 'no-system-commands'), BROWSER: '/usr/bin/false' };
  try {
    execFileSync(executable, ['migrate', 'up', '--dir=' + temp,
      '--migrationsDir=' + join(folder, 'test-fixtures'), '--hooksDir=' + hooks], {stdio:'pipe', env:{ ...isolatedEnv, GARI_FIXTURE_ADMIN_PASSWORD:adminPassword }});
    const check = new DatabaseSync(join(temp, 'data.db'), {readOnly:true});
    const account = check.prepare('SELECT COUNT(*) AS total FROM _superusers WHERE verified = 1').get();
    check.close();
    assert.equal(account.total, 1, 'An initialized test database is required before running serve.');
  } catch (error) {
    await rm(temp, {recursive:true, force:true});
    throw error;
  }
  if (bootstrapOnly) {
    console.log('Verified one temporary administrator before opening the server.');
    await rm(temp, {recursive:true, force:true});
    process.exit(0);
  }
  const server = spawn(executable, ['serve', '--http=127.0.0.1:' + port,
    '--publicDir=' + join(folder, 'pb_public'), '--dir=' + temp, '--migrationsDir=' + join(folder, 'pb_migrations'), '--hooksDir=' + hooks], {
    stdio: ['ignore','pipe','pipe'], env:isolatedEnv,
  });
  const exit = once(server, 'exit');
  let logs = '';
  for (const out of [server.stdout, server.stderr]) out.on('data', bytes => { logs += bytes.toString(); });
  try {
    const alice = new PocketBase(base, new BaseAuthStore());
    for (let i = 0; i <= 100; i++) {
      if (server.exitCode !== null || i === 100) throw new Error('Test server failed to start.');
      if (await alice.health.check().catch(() => false)) break;
      await delay(50);
    }
    assert.doesNotMatch(logs, /_\/#\/pbinstal|installer|create your first superuser/i);
    return {base, temp, logged: value => logs.includes(value), admin: async () => {
      const client = new PocketBase(base, new BaseAuthStore());
      await client.collection('_superusers').authWithPassword('test-administrator@example.invalid', adminPassword);
      return client;
    }, close: async () => {
      server.kill();
      await exit;
      await rm(temp, {recursive:true,force:true});
    }};
  } catch (error) {
    server.kill();
    await exit;
    await rm(temp, {recursive:true,force:true});
    throw error;
  }
}
