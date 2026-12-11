#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

process.umask(0o077);
const shell = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
function installFile(path, data, mode = 0o600) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, data, { flag: 'wx', mode });
  renameSync(tmp, path);
}
async function tokenPrompt() {
  const input = process.stdin;
  if (input.isTTY) {
    process.stderr.write('Paste the one-time agent token and press Return (input hidden).\n');
    input.setRawMode(true);
  }
  try {
    let value = '';
    for await (const chunk of input.iterator({ destroyOnReturn: false })) {
      for (const c of String(chunk)) {
        if (c === '\n' || c === '\r') return value.trim();
        if (c === '\x03' || c === '\x04') throw Error('Cancelled.');
        if (c === '\x7f' || c === '\b') value = value.slice(0, -1);
        else value += c;
        if (value.length > 128) throw Error('Invalid token.');
      }
    }
    return value.trim();
  } finally {
    if (input.isTTY) {
      input.setRawMode(false);
      input.pause();
    }
  }
}
async function main() {
  if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Use Node.js 24 or newer.');
  const { values: v } = parseArgs({
    options: {
      'chrome-id': { type: 'string' },
      'chrome-profile': { type: 'string' },
      client: { type: 'string' },
      write: { type: 'boolean' },
      'replace-client': { type: 'boolean' },
      'replace-host': { type: 'boolean' },
    },
  });
  const id = v['chrome-id'];
  if (!id || !/^[a-p]{32}$/.test(id))
    throw Error('Use node setup.mjs --chrome-id YOUR_ID with the 32-letter ID in chrome://extensions.');
  if (!['darwin', 'linux'].includes(process.platform))
    throw Error('This installer supports macOS and Linux desktop Chrome.');
  const mac = process.platform === 'darwin',
    home = homedir();
  const base = mac ? join(home, 'Library', 'Application Support') : join(home, '.local', 'share');
  const profile = resolve(
    v['chrome-profile'] || (mac ? join(base, 'Google', 'Chrome') : join(home, '.config', 'google-chrome')),
  );
  const path = join(base, 'Gari', 'Companion', id);
  const host = join(profile, 'NativeMessagingHosts', 'org.gari.companion.json');
  const file = join(path, 'library.sqlite'),
    binary = join(path, 'gari-mcp.mjs'),
    launcher = join(path, 'native-host');
  const env = 'export GARI_DB=' + shell(file) + '\n';
  const cli = 'exec ' + shell(process.execPath) + ' ' + shell(binary);
  if (v.client !== undefined) {
    const name = v.client;
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(name))
      throw Error('Choose a short lowercase client label, e.g. research.');
    if (!existsSync(file) || !existsSync(binary))
      throw Error('Register this extension ID first and open Agent access in Gari.');
    const clients = join(path, 'clients');
    mkdirSync(clients, { recursive: true, mode: 0o700 });
    if (!lstatSync(clients).isDirectory()) throw Error('Use a local directory for clients.');
    const command = join(clients, name),
      secret = command + '.token';
    if ((existsSync(secret) || existsSync(command)) && !v['replace-client'])
      throw Error('Choose a new label, or use --replace-client after rotating your token.');
    const token = await tokenPrompt();
    if (!/^gari_v2_[\w-]{43}$/.test(token)) throw Error('Paste a token from Pair agent or Rotate token.');
    const ok = spawnSync(process.execPath, [binary, '--check-token', ...(v.write ? ['--write'] : [])], {
      env: { GARI_DB: file, GARI_TOKEN: token },
      stdio: 'ignore',
    });
    if (ok.status !== 0) throw Error('Check the token, app lock and write permission, then try again.');
    installFile(secret, token + '\n');
    installFile(
      command,
      '#!/bin/sh\nset -eu\n' +
        env +
        'IFS= read -r GARI_TOKEN < ' +
        shell(secret) +
        '\nexport GARI_TOKEN\n' +
        cli +
        (v.write ? ' --write' : '') +
        '\n',
      0o700,
    );
    console.log(
      'Client launcher\n' +
        command +
        '\n\nMCP configuration\n' +
        JSON.stringify({ mcpServers: { gari: { command } } }, null, 2),
    );
    console.log(
      '\nClaude Code registration for the current project\nclaude mcp add --scope local --transport stdio gari -- ' +
        shell(command),
    );
    return;
  }
  if (v.write || v['replace-client']) throw Error('Use --client LABEL for a client launcher.');
  const payload = readFileSync(fileURLToPath(new URL('./gari-mcp.mjs', import.meta.url)));
  const expected = 'chrome-extension://' + id + '/';
  if (existsSync(host)) {
    if (!lstatSync(host).isFile()) throw Error('The current manifest is not a regular file.');
    const old = JSON.parse(readFileSync(host, 'utf8'));
    if (
      (old.path !== launcher || old.allowed_origins?.length !== 1 || old.allowed_origins[0] !== expected) &&
      !v['replace-host']
    ) {
      throw Error(
        'Another Gari installation is registered. Revoke its clients before using --replace-host. No changes made.',
      );
    }
  }
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (!lstatSync(path).isDirectory() || lstatSync(path).mode & 0o077)
    throw Error('The companion folder must be private to your user.');
  mkdirSync(join(profile, 'NativeMessagingHosts'), { recursive: true, mode: 0o700 });
  installFile(binary, payload);
  installFile(
    launcher,
    '#!/bin/sh\nset -eu\n[ "$1" = ' + shell(expected) + ' ] || exit 1\n' + env + cli + ' --native\n',
    0o700,
  );
  const spec = {
    name: 'org.gari.companion',
    description: 'Gari local companion',
    path: launcher,
    type: 'stdio',
    allowed_origins: [expected],
  };
  installFile(host, JSON.stringify(spec, null, 2) + '\n');
  console.log(
    'Registered Gari in Chrome for ' +
      id +
      '.\n' +
      host +
      '\nNo agent was paired. In Gari open Settings → Integrations → Companion and choose Check connection.',
  );
}
main().catch((error) => {
  console.error(String(error.message).replace(/gari_v2_[\w-]+/g, '[redacted]'));
  process.exitCode = 1;
});
