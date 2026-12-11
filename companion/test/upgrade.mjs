// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  existsSync,
  writeFileSync,
  mkdirSync,
  statSync,
  symlinkSync,
  copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Store } from '../dist/store.js';
import { resourceUri } from '../dist/store.js';
import { migrateDatabase, migrateHost, v1Host, v1Profile } from '../dist/upgrade.js';

const secret = () => randomBytes(32).toString('hex');
const sample = {
  id: 'old',
  title: 'Old page',
  url: 'https://example.test/',
  tags: ['tag'],
  color: 'fjord',
  created: '2026-12-09',
  note: 'retained',
  collection: 'Allowed',
};
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'gari-upgrade-'));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  return {
    home,
    old: join(home, '.' + v1Profile, 'library.sqlite'),
    next: join(home, '.gari', 'library.sqlite'),
  };
}
function cli(args, env, input) {
  return spawnSync(process.execPath, [resolve('dist/cli.js'), ...args], { env, input });
}
function native(env, data) {
  const body = Buffer.from(JSON.stringify(data));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  const result = cli(['--native'], env, Buffer.concat([header, body]));
  assert.equal(result.status, 0, String(result.stderr));
  assert.equal(result.stdout.readUInt32LE(), result.stdout.length - 4);
  return JSON.parse(result.stdout.subarray(4));
}
test('old profile upgrades committed WAL, sequence and deletes only after verification', (t) => {
  const { home, old, next } = setup(t);
  // Simulate a crash by copying an active WAL snapshot before closing the fixture writer.
  const live = join(home, 'live.sqlite');
  const db = new Store(live);
  db.sync([sample, { ...sample, id: 'gone' }]);
  db.sync([], ['gone'], 2);
  mkdirSync(join(home, '.' + v1Profile));
  for (const suffix of ['', '-wal', '-shm']) copyFileSync(live + suffix, old + suffix);
  assert.ok(statSync(old + '-wal').size > 0);
  db.close();
  const result = native({ HOME: home, USERPROFILE: home }, { action: 'sync', rows: [] });
  assert.deepEqual(result.rows, [sample]);
  assert.deepEqual(result.deleted, ['gone']);
  assert.equal(result.cursor, 3);
  assert.ok(existsSync(next));
  for (const suffix of ['', '-wal', '-shm']) assert.ok(!existsSync(old + suffix));
  assert.deepEqual(native({ HOME: home, USERPROFILE: home }, { action: 'sync', rows: [] }), result);
});
test('upgrade refuses conflicting targets, orphan sidecars and corrupt originals without overwriting', (t) => {
  const { old, next } = setup(t);
  for (const [file, note] of [
    [old, 'old'],
    [next, 'new'],
  ]) {
    const db = new Store(file);
    db.sync([{ ...sample, note }]);
    db.close();
  }
  const before = [readFileSync(old), readFileSync(next)];
  assert.throws(() => migrateDatabase(old, next));
  assert.deepEqual([readFileSync(old), readFileSync(next)], before);
  writeFileSync(next + '.other-wal', 'keep');
  assert.throws(() => migrateDatabase(old, next + '.other'));
  assert.equal(readFileSync(next + '.other-wal', 'utf8'), 'keep');
  writeFileSync(old + '.bad', 'unreadable');
  assert.throws(() => migrateDatabase(old + '.bad', next + '.bad'));
  assert.equal(readFileSync(old + '.bad', 'utf8'), 'unreadable');
  assert.ok(!existsSync(next + '.bad'));
});
test('native host migration retains the exact extension allowlist and refuses conflicts', (t) => {
  const { home } = setup(t);
  const old = join(home, v1Host + '.json'),
    next = join(home, 'org.gari.companion.json');
  const launcher = join(home, 'host');
  writeFileSync(launcher, '#!/bin/sh\n', { mode: 0o700 });
  const manifest = {
    name: v1Host,
    path: launcher,
    type: 'stdio',
    allowed_extensions: [v1Profile + '@local.invalid'],
  };
  writeFileSync(old, JSON.stringify(manifest));
  writeFileSync(next, 'other');
  assert.throws(() => migrateHost(old, launcher));
  assert.equal(readFileSync(next, 'utf8'), 'other');
  rmSync(next);
  migrateHost(old, launcher);
  assert.ok(!existsSync(old));
  assert.deepEqual(JSON.parse(readFileSync(next, 'utf8')).allowed_extensions, manifest.allowed_extensions);
  assert.equal(JSON.parse(readFileSync(next, 'utf8')).name, 'org.gari.companion');
});
test('only the Gari launcher ships and an existing client can still import the deprecated entry point', async (t) => {
  const { home, next } = setup(t);
  const env = { GARI_DB: next, GARI_TOKEN: secret() };
  assert.equal(cli(['--authorize'], env).status, 0);
  const pkg = JSON.parse(readFileSync('package.json'));
  assert.deepEqual(pkg.bin, { 'gari-mcp': 'dist/cli.js' });
  mkdirSync(join(home, 'node_modules'));
  symlinkSync(resolve('.'), join(home, 'node_modules', 'gari-mcp'), 'dir');
  const entry = join(home, 'alias.mjs');
  writeFileSync(entry, "import 'gari-mcp/legacy';\n");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--no-warnings', entry],
    env,
    stderr: 'pipe',
  });
  let warnings = '';
  transport.stderr.on('data', (chunk) => (warnings += chunk));
  const client = new Client({ name: 'compatibility', version: '1' });
  await client.connect(transport);
  try {
    assert.equal(client.getServerVersion().name, 'gari-mcp');
    assert.equal((await client.listTools()).tools.length, 7);
    assert.match(warnings.trim(), /^This launcher is deprecated.*gari-mcp\.$/);
  } finally {
    await client.close();
  }
});
test('stdio requires a paired token, including after rotation', async (t) => {
  const { next } = setup(t);
  const env = { GARI_DB: next, GARI_TOKEN: secret() };
  assert.notEqual(cli([], env).status, 0);
  assert.equal(cli(['--authorize'], env).status, 0);
  for (const GARI_TOKEN of ['', secret()]) assert.notEqual(cli([], { ...env, GARI_TOKEN }).status, 0);
  assert.equal(cli(['--authorize'], { ...env, GARI_TOKEN: secret() }).status, 0);
  assert.notEqual(cli([], env).status, 0);
  assert.ok(!readFileSync(next).includes(env.GARI_TOKEN));
});
test('P-08 real MCP scopes all tools, direct resources and live changes, logs and clears access', async (t) => {
  const { next } = setup(t);
  const env = { GARI_DB: next, GARI_TOKEN: secret() };
  assert.equal(cli(['--authorize'], env).status, 0);
  const hidden = {
    ...sample,
    id: 'hidden',
    title: 'forbidden',
    tags: ['private-tag'],
    url: 'https://private.invalid/',
    note: 'secret-note',
    private: true,
  };
  const off = { ...sample, id: 'off', collection: 'Other', note: 'invisible' };
  const mixed = { ...sample, id: 'mixed', collection: 'Other', collections: ['Allowed', 'Other'] };
  const shared = { ...hidden, id: 'same', url: sample.url };
  assert.equal(native(env, { action: 'sync', rows: [sample, hidden, off, mixed, shared] }).ok, true);
  assert.equal(native(env, { action: 'setAgentScope', collections: ['Allowed'] }).ok, true);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve('dist/cli.js'), '--write'],
    env,
    stderr: 'ignore',
  });
  const client = new Client({ name: 'scope-test', version: '1' });
  await client.connect(transport);
  try {
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 8);
    for (const [name, args] of [
      ['list_tags', {}],
      ['list_collections', {}],
      ['get_recent', {}],
      ['get_page_annotations', { url: sample.url }],
      ['get_book_highlights', { book: 'forbidden' }],
      ['search_annotations', { query: 'retained' }],
      ['export_markdown', { url: sample.url }],
    ]) {
      const result = await client.callTool({ name, arguments: args });
      assert.ok(!result.isError);
      assert.doesNotMatch(JSON.stringify(result), /secret-note|private-tag|forbidden|Other|invisible/);
      if (name === 'get_recent') assert.equal(JSON.parse(result.content[0].text).length, 2);
    }
    assert.equal((await client.listResources()).resources.length, 1);
    await assert.rejects(client.readResource({ uri: resourceUri(hidden) }));
    const contents = await client.readResource({ uri: resourceUri(sample) });
    assert.doesNotMatch(JSON.stringify(contents), /secret-note|Other|invisible/);
    for (const collection of ['Other', undefined]) {
      const denied = await client.callTool({
        name: 'create_annotation',
        arguments: { title: 'test', url: sample.url, collection },
      });
      assert.equal(denied.isError, true);
    }
    assert.ok(
      !(
        await client.callTool({
          name: 'create_annotation',
          arguments: { title: 'test', url: sample.url, collection: 'Allowed' },
        })
      ).isError,
    );
    assert.equal(native(env, { action: 'setAgentScope', collections: [] }).ok, true);
    assert.equal((await client.listResources()).resources.length, 0);
    assert.deepEqual(
      JSON.parse((await client.callTool({ name: 'get_recent', arguments: {} })).content[0].text),
      [],
    );
    const { entries, collections } = native(env, { action: 'agentAccess' });
    assert.deepEqual(collections, []);
    for (const tool of [
      'initialize',
      'tools/list',
      ...tools.tools.map((tool) => tool.name),
      'resources/list',
      'resources/read',
    ]) {
      assert.ok(
        entries.some(
          (row) =>
            row.tool === tool &&
            row.client === 'scope-test' &&
            Number.isInteger(row.count) &&
            Date.parse(row.time),
        ),
        tool,
      );
    }
    assert.ok(entries.some((row) => row.tool === 'get_recent' && row.count === 2));
    assert.ok(entries.some((row) => row.tool === 'create_annotation' && row.denied));
    assert.doesNotMatch(JSON.stringify(entries), /secret-note|example.test|private.invalid|retained/);
    assert.ok(native(env, { action: 'clearAgentAccess' }).ok);
    assert.deepEqual(native(env, { action: 'agentAccess' }).entries, []);
  } finally {
    await client.close();
  }
});

test('native privacy suppression survives reconnect and applies to older copies and integration exports', async (t) => {
  const { next } = setup(t);
  const env = { GARI_DB: next };
  const disallowed = { ...sample, id: 'sensitive', note: 'secret-note' };
  const child = { ...sample, id: 'child', parentId: disallowed.id, note: 'reply-to-secret' };
  const privateRow = { ...sample, id: 'private-copy', private: true, note: 'other-secret' };
  const unselected = { ...sample, id: 'not-requested', note: 'do-not-export' };
  assert.equal(
    native(env, { action: 'sync', rows: [sample, disallowed, child, privateRow, unselected] }).ok,
    true,
  );
  const db = new Store(next);
  try {
    assert.deepEqual(db.agentRows(), []);
    db.setScope(null);
    assert.equal(db.agentRows().length, 4);
    assert.ok(native(env, { action: 'suppressPrivate', ids: [disallowed.id] }).ok);
    assert.deepEqual(
      db
        .agentRows()
        .map((row) => row.id)
        .sort(),
      ['not-requested', 'old'],
    );
    const uri = native(env, { action: 'obsidian', ids: [sample.id] }).uris[0];
    const body = new URL(uri).searchParams.get('content');
    assert.match(body, /retained/);
    assert.doesNotMatch(body, /secret|do-not-export/);
    assert.equal(native(env, { action: 'obsidian', ids: [disallowed.id] }).ok, false);
    const changes = native(env, { action: 'sync', rows: [] });
    assert.doesNotMatch(JSON.stringify(changes), /secret/);
  } finally {
    db.close();
  }
});
