#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Store } from './store.js';
import { mcp } from './mcp.js';
import { serve } from './http.js';
import { native, hostManifest } from './native.js';
import { migrateHost, profilePath, v1Environment } from './upgrade.js';
import { audited } from './audit.js';

process.umask(0o077);
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    write: { type: 'boolean', default: false },
    http: { type: 'boolean' },
    native: { type: 'boolean' },
    manifest: { type: 'boolean' },
    'migrate-host': { type: 'boolean' },
    authorize: { type: 'boolean' },
    'check-token': { type: 'boolean' },
    'recover-mirror': { type: 'boolean' },
  },
  args: process.argv[2] === '--native' ? ['--native'] : process.argv.slice(2),
});
const setting = (key: string) => process.env['GARI_' + key] ?? process.env[v1Environment + key];
if (values.manifest)
  console.log(JSON.stringify(hostManifest(positionals[0] ?? '', positionals[1] ?? ''), null, 2));
else if (values['migrate-host']) migrateHost(positionals[0] ?? '', positionals[1] ?? '');
else {
  const db = new Store(profilePath(process.env));
  const token = setting('TOKEN') ?? '';
  if (values['check-token']) {
    try {
      const valid =
        token.startsWith('gari_v2_') && db.authorized(token) && (!values.write || db.canWrite(token));
      if (!valid) process.exitCode = 1;
    } finally {
      db.close();
    }
  } else if (values['recover-mirror']) {
    try {
      db.recover();
    } finally {
      db.close();
    }
  } else if (values.authorize) {
    try {
      db.protect();
      db.authorize(token);
    } finally {
      db.close();
    }
  } else if (values.native) {
    try {
      db.protect();
      await native(db, {
        vault: setting('VAULT'),
        anki: setting('ANKI_URL'),
        obsidian: setting('OBSIDIAN_URL'),
        apiKey: setting('OBSIDIAN_KEY'),
      });
    } finally {
      db.close();
    }
  } else if (!db.authorized(token)) {
    db.log(values.http ? 'HTTP' : 'stdio', 'connection', 0, true);
    db.close();
    console.error('Set the paired GARI_TOKEN or run gari-mcp --authorize first.');
    process.exitCode = 1;
  } else if (values.http) {
    db.protect();
    const server = serve(db, { port: Number(setting('PORT') ?? 7342), token, write: values.write });
    server.on('close', () => db.close());
  } else {
    db.protect();
    const server = mcp(db, values.write, token);
    await server.connect(audited(new StdioServerTransport(), db, token, 'stdio'));
  }
}
