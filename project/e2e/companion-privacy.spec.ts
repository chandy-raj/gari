// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { writeRows } from './vault';
import { openSettings } from './v2-navigation';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { request, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AccessEntry } from '../lib/companion-client';

// Use the companion's own installed SDK, including the actual stdio transport.
// Only the OS registration is replaced with an explicit length-prefixed bridge.
test('P-08 loopback MCP enforces tokens, live collection scope, private exclusions and write opt-in with a clearable Access log', async ({
  library,
}) => {
  const fromCompanion = createRequire(resolve('companion/package.json'));
  const { Client } = fromCompanion('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = fromCompanion('@modelcontextprotocol/sdk/client/stdio.js');
  const { StreamableHTTPClientTransport } = fromCompanion(
    '@modelcontextprotocol/sdk/client/streamableHttp.js',
  );
  const compiled = (file: string) => import(pathToFileURL(resolve('companion/dist', file)).href);
  const { Store } = await compiled('store.js');
  const { serve } = await compiled('http.js');
  const root = await mkdtemp(join(tmpdir(), 'gari-mcp-privacy-'));
  const file = join(root, 'profile.sqlite');
  const cli = resolve('companion/dist/cli.js');
  const env = { GARI_DB: file, GARI_TOKEN: randomBytes(32).toString('hex') };
  const allowed = {
    id: 'public',
    title: 'Rain garden',
    url: 'https://garden.example/',
    note: 'visible fixture',
    tags: ['outside'],
    collection: 'Fieldwork',
    color: 'fjord' as const,
    created: '2026-12-01',
  };
  const privateNote = 'private-' + crypto.randomUUID();
  const excludedNote = 'excluded-' + crypto.randomUUID();
  const db = new Store(file);
  let server: Server | undefined;
  const clients: { close: () => Promise<void> }[] = [];
  const log = () => db.access() as AccessEntry[];
  const expected: string[] = [];
  function recorded(method: string, count: number, denied = false) {
    expected.unshift(method + ' · ' + (denied ? 'Denied' : count + ' returned'));
  }
  async function connect(transport: unknown, name: string) {
    const client = new Client({ name, version: '1.0.0' });
    clients.push(client);
    await client.connect(transport);
    recorded('initialize', 0);
    return client;
  }
  try {
    execFileSync(process.execPath, [cli, '--authorize'], { env, stdio: 'pipe' });
    await library.exposeFunction('gariFixtureHost', (host: string, message: unknown) => {
      expect(host).toBe('org.gari.companion');
      const body = Buffer.from(JSON.stringify(message));
      expect(body.toString()).not.toContain(privateNote);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(body.length);
      const reply = execFileSync(process.execPath, [cli, '--native'], {
        env,
        input: Buffer.concat([size, body]),
        stdio: 'pipe',
      });
      expect(reply.readUInt32LE()).toBe(reply.length - 4);
      return JSON.parse(reply.subarray(4).toString());
    });
    await library.addInitScript(() => {
      const host = globalThis as unknown as {
        chrome: { runtime: { sendNativeMessage: unknown } };
        gariFixtureHost: unknown;
      };
      host.chrome.runtime.sendNativeMessage = host.gariFixtureHost;
    });
    await writeRows(library, [
      allowed,
      { ...allowed, id: 'other', collection: 'Elsewhere', note: excludedNote },
      { ...allowed, id: 'private', private: true, note: privateNote },
    ]);
    await library.reload();
    await openSettings(library, 'Integrations');
    const companion = library
      .locator('details')
      .filter({ has: library.locator(':scope > summary', { hasText: /^Companion · MCP agents$/ }) });
    await library
      .locator('summary')
      .filter({ hasText: /^Companion · MCP agents$/ })
      .click();
    const button = (name: string) => companion.getByRole('button', { name, exact: true });
    await button('Sync').click();
    await expect(companion.getByText('3 synced', { exact: true })).toBeVisible();
    // Also cover a pre-existing private record in the mirror and its public-looking reply.
    db.sync([
      { ...allowed, id: 'legacy-private', private: true, note: privateNote },
      { ...allowed, id: 'reply', parentId: 'legacy-private', note: privateNote },
    ]);
    await companion.getByText('Agent access and Access log', { exact: true }).click();
    await expect(companion.getByText('No agent requests.')).toBeVisible();
    const missing = spawnSync(process.execPath, [cli], { env: { GARI_DB: file }, stdio: 'pipe' });
    expect(missing.status).toBe(1);
    expect(missing.stdout.length).toBe(0);
    recorded('connection', 0, true);
    server = serve(db, { port: 0, token: env.GARI_TOKEN, write: false }) as Server;
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Expected an IPv4 listener.');
    expect(address.address).toBe('127.0.0.1');
    const endpoint = new URL('http://127.0.0.1:' + address.port + '/mcp');
    const auth = { Authorization: 'Bearer ' + env.GARI_TOKEN };
    async function refuse(headers: Record<string, string>, status: number) {
      const code = await new Promise<number | undefined>((resolve, reject) => {
        const req = request(endpoint, { method: 'POST', headers }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.end();
      });
      expect(code).toBe(status);
      recorded('connection', 0, true);
    }
    await refuse({}, 401);
    await refuse({ Authorization: 'Bearer ' + randomBytes(32).toString('hex') }, 401);
    await refuse({ ...auth, Host: 'untrusted.example:' + address.port }, 403);
    await refuse({ ...auth, 'X-Forwarded-For': '192.0.2.1' }, 403);
    const reader = await connect(
      new StdioClientTransport({ command: process.execPath, args: [cli], env, stderr: 'ignore' }),
      'acceptance-reader',
    );
    const http = await connect(
      new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: auth } }),
      'acceptance-http',
    );
    // The official HTTP client probes the optional server event stream after
    // initialization. Our stateless endpoint rejects GET and records the denial.
    await expect
      .poll(() => log().some((entry) => entry.tool === 'GET /mcp' && entry.denied === 1))
      .toBe(true);
    recorded('GET /mcp', 0, true);
    const list = await reader.listTools();
    expect(list.tools.map((item: { name: string }) => item.name)).not.toContain('create_annotation');
    recorded('tools/list', 7);
    const write = {
      name: 'create_annotation',
      arguments: {
        title: 'Added',
        url: 'https://garden.example/',
        collection: 'Fieldwork',
        note: 'new field note',
      },
    };
    expect((await reader.callTool(write)).isError).toBe(true);
    recorded('create_annotation', 0, true);
    const recent = async (client: typeof reader, ids: string[]) => {
      const result = await client.callTool({ name: 'get_recent', arguments: {} });
      expect(result.isError).not.toBe(true);
      expect(JSON.stringify(result)).not.toContain(privateNote);
      if (!ids.includes('other')) expect(JSON.stringify(result)).not.toContain(excludedNote);
      expect(
        JSON.parse(result.content[0].text)
          .map((row: { id: string }) => row.id)
          .sort(),
      ).toEqual([...ids].sort());
      recorded('get_recent', ids.length);
    };
    await recent(reader, []);
    const save = async () => {
      await button('Save access').click();
      await expect(companion.getByText('Access saved.', { exact: true })).toBeVisible();
    };
    await companion.getByLabel('Fieldwork', { exact: true }).check();
    await save();
    await recent(reader, ['public']);
    await recent(http, ['public']);
    const search = await reader.callTool({ name: 'search_annotations', arguments: { query: privateNote } });
    expect(JSON.parse(search.content[0].text)).toEqual([]);
    recorded('search_annotations', 0);
    const resources = await reader.listResources();
    expect(resources.resources).toHaveLength(1);
    recorded('resources/list', 1);
    const resource = await reader.readResource({ uri: resources.resources[0].uri });
    expect(JSON.parse(resource.contents[0].text)).toEqual([allowed]);
    recorded('resources/read', 1);
    await companion.getByLabel('All non-private items').check();
    await save();
    await recent(reader, ['public', 'other']);
    await companion.getByLabel('All non-private items').uncheck();
    await companion.getByLabel('Fieldwork', { exact: true }).check();
    await save();
    const writer = await connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [cli, '--write'],
        env,
        stderr: 'ignore',
      }),
      'acceptance-writer',
    );
    const denied = await writer.callTool({
      ...write,
      arguments: { ...write.arguments, collection: 'Elsewhere' },
    });
    expect(denied.isError).toBe(true);
    recorded('create_annotation', 0, true);
    const created = await writer.callTool(write);
    expect(created.isError).not.toBe(true);
    recorded('create_annotation', 1);
    const added = JSON.parse(created.content[0].text);
    expect(added.note).toBe('new field note');
    await recent(reader, ['public', added.id]);
    await companion.getByLabel('Fieldwork', { exact: true }).uncheck();
    await save();
    await recent(http, []);
    await button('Refresh log').click();
    const entries = companion.locator('ol li');
    await expect(entries).toHaveCount(expected.length);
    const audit = log();
    expect(audit).toHaveLength(expected.length);
    for (const [index, item] of audit.entries()) {
      expect(item.client).toBeTruthy();
      expect(Number.isFinite(Date.parse(item.time))).toBe(true);
      await expect(entries.nth(index).locator('time')).toHaveAttribute('datetime', item.time);
      await expect(entries.nth(index)).toContainText(item.client + ' · ' + expected[index]);
    }
    for (const value of [env.GARI_TOKEN, privateNote, excludedNote, allowed.note, added.note])
      expect(JSON.stringify(audit)).not.toContain(value);
    await button('Clear log').click();
    await expect(companion.getByText('No agent requests.')).toBeVisible();
    expect(log()).toEqual([]);
  } finally {
    await Promise.allSettled(clients.map((client) => client.close()));
    if (server) await new Promise<void>((done) => server!.close(() => done()));
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
