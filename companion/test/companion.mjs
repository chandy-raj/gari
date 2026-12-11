// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Store } from '../dist/store.js';
import { serve } from '../dist/http.js';
import { integrate, markdown } from '../dist/integrations.js';
import { hostManifest } from '../dist/native.js';

const sample = {
  id: 'anno-1',
  created: '2026-12-09T04:00:00.000Z',
  title: 'Field: notes',
  url: 'https://example.com/page',
  color: 'fjord',
  tags: ['travel', 'plants'],
  collection: 'Notes/Botany',
  note: 'See the moss',
  author: 'A. Writer',
  anchor: { quote: { exact: 'Green <em>hills</em>' } },
};
const book = {
  ...sample,
  id: 'book-1',
  url: 'https://example.org/book',
  source: 'kindle',
  title: 'The Grove',
};
const token = randomBytes(32).toString('hex');
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gari-test-'));
  const path = join(dir, 'library.sqlite');
  const db = new Store(path);
  db.authorize(token);
  db.setScope(null);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, path, db };
}
async function connect(t, transport) {
  const client = new Client({ name: 'gari-test', version: '0.1.0' });
  await client.connect(transport);
  t.after(() => client.close());
  return client;
}
function stdio(path, write = false) {
  return new StdioClientTransport({
    command: process.execPath,
    args: [resolve('dist/cli.js'), ...(write ? ['--write'] : [])],
    env: { GARI_DB: path, GARI_TOKEN: token },
    stderr: 'ignore',
  });
}
async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, JSON.stringify(result.content));
  return JSON.parse(result.content[0].text);
}

test('MCP stdio client invokes all eight tools and reads live page and book resources', async (t) => {
  const { path, db } = setup(t);
  db.sync([sample, book]);
  const client = await connect(t, stdio(path, true));
  assert.equal((await client.listTools()).tools.length, 8);
  assert.deepEqual(await call(client, 'list_tags'), ['plants', 'travel']);
  assert.deepEqual(await call(client, 'list_collections'), ['Notes/Botany']);
  assert.deepEqual(await call(client, 'search_annotations', { query: 'FieLD' }), [sample]);
  assert.deepEqual(await call(client, 'get_page_annotations', { url: sample.url }), [sample]);
  assert.deepEqual(await call(client, 'get_book_highlights', { book: book.title }), [book]);
  assert.match(await call(client, 'export_markdown', { url: sample.url }), /Green/);
  const created = await call(client, 'create_annotation', {
    title: 'New',
    url: 'https://new.example.com/',
    note: 'Text',
  });
  assert.ok(created.id);
  assert.deepEqual(await call(client, 'get_recent', { limit: 1 }), [created]);
  assert.ok(db.rows().some((row) => row.id === created.id));
  const result = await client.listResources();
  assert.equal(result.resources.length, 3);
  for (const resource of result.resources) {
    const response = await client.readResource({ uri: resource.uri });
    assert.equal(JSON.parse(response.contents[0].text).length, 1);
  }
  assert.ok(result.resources.some((resource) => resource.uri.startsWith('gari://book/')));
});

test('read-only sessions hide and reject creation', async (t) => {
  const { path } = setup(t);
  const client = await connect(t, stdio(path));
  assert.equal((await client.listTools()).tools.length, 7);
  const result = await client.callTool({ name: 'create_annotation', arguments: {} });
  assert.equal(result.isError, true);
});

test('atomic merge paginates, preserves concurrent changes and respects tombstones', (t) => {
  const { db } = setup(t);
  const first = db.sync([sample]);
  assert.equal(first.cursor, 1);
  assert.equal(db.sync([sample]).cursor, 1);
  assert.equal(db.sync([], [], 1).rows.length, 0);
  const second = db.sync([{ ...sample, note: 'local' }], [], first.cursor);
  assert.equal(second.rows[0].note, 'local');
  db.sync([{ ...sample, note: 'remote' }], [], first.cursor);
  assert.deepEqual(
    db
      .rows()
      .map((row) => row.note)
      .sort(),
    ['local', 'remote'],
  );
  assert.throws(() => db.sync([book, { ...sample, id: '' }]));
  assert.equal(db.rows().length, 2);
  const cursor = db.sync([]).cursor;
  assert.deepEqual(db.sync([], [sample.id], cursor).deleted, [sample.id]);
  assert.equal(db.sync([], [], cursor).deleted.length, 1);
  const page = db.sync(
    [1, 2].map((id) => ({ ...sample, id: 'big' + id, note: 'a'.repeat(600000) })),
    [],
    cursor + 1,
  );
  assert.equal(page.more, true);
  assert.equal(db.sync([], [], page.cursor).rows[0].id, 'big2');
});

test('native host accepts fragmented length-prefixed requests and rejects unknown actions', async (t) => {
  const { path, db } = setup(t);
  const proc = spawn(process.execPath, [resolve('dist/cli.js'), '--native'], { env: { GARI_DB: path } });
  t.after(() => proc.kill());
  const chunks = [];
  proc.stdout.on('data', (buf) => chunks.push(buf));
  const exit = once(proc, 'close');
  for (const msg of [{ action: 'sync', rows: [sample] }, { action: 'unknown' }]) {
    const data = Buffer.from(JSON.stringify(msg));
    const header = Buffer.alloc(4);
    header.writeUInt32LE(data.length);
    proc.stdin.write(header.subarray(0, 2));
    proc.stdin.write(Buffer.concat([header.subarray(2), data]));
  }
  proc.stdin.end();
  assert.equal((await exit)[0], 0);
  let frames = Buffer.concat(chunks);
  const replies = [];
  while (frames.length) {
    const bytes = frames.readUInt32LE();
    replies.push(JSON.parse(frames.subarray(4, 4 + bytes)));
    frames = frames.subarray(4 + bytes);
  }
  assert.deepEqual(replies[0].rows, [sample]);
  assert.equal(replies[1].ok, false);
  assert.deepEqual(db.rows(), [sample]);
  assert.deepEqual(hostManifest('/tmp/host', 'a'.repeat(32)).allowed_origins, [
    'chrome-extension://' + 'a'.repeat(32) + '/',
  ]);
  assert.deepEqual(hostManifest('/tmp/host', 'gari@local.invalid').allowed_extensions, [
    'gari@local.invalid',
  ]);
  assert.throws(() => hostManifest('/tmp/host', '*'));
});

test('Streamable HTTP client, REST and inbound webhook require a token and write opt-in', async (t) => {
  const { db } = setup(t);
  for (const write of [false, true]) {
    const server = serve(db, { port: 0, token, write });
    await once(server, 'listening');
    t.after(() => server.close());
    const url = 'http://127.0.0.1:' + server.address().port;
    const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    assert.equal((await fetch(url + '/annotations')).status, 401);
    assert.equal(
      (await fetch(url + '/annotations', { headers: { ...headers, Origin: 'https://attacker.invalid' } }))
        .status,
      403,
    );
    const client = await connect(
      t,
      new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers } }),
    );
    assert.deepEqual(await call(client, 'list_tags'), []);
    const event = { url: 'https://example.com/', title: 'REST', note: 'walk', tags: ['hike'] };
    const post = await fetch(url + '/webhook', { method: 'POST', headers, body: JSON.stringify(event) });
    assert.equal(post.status, write ? 201 : 403);
    const rows = await (await fetch(url + '/annotations?q=walk', { headers })).json();
    assert.equal(rows.length, write ? 1 : 0);
    assert.equal(
      (await fetch(url + '/webhook', { method: 'POST', headers, body: '{}' })).status,
      write ? 400 : 403,
    );
  }
});

test('vault exports one stable file per URL, includes all colors, YAML and edits', async (t) => {
  const { db, dir } = setup(t);
  const vault = join(dir, 'vault');
  const rows = ['fjord', 'clay', 'moss', 'ochre'].map((color) => ({ ...sample, id: color, color }));
  const { cursor } = db.sync(rows);
  const request = { action: 'obsidian', ids: rows.map((row) => row.id) };
  assert.equal((await integrate(db, request, { vault })).count, 1);
  db.sync([{ ...rows[0], title: 'renamed', note: 'Replacement' }], [], cursor);
  await integrate(db, request, { vault });
  assert.equal(readdirSync(vault).length, 1);
  const markdownText = readFileSync(join(vault, readdirSync(vault)[0]), 'utf8');
  assert.match(markdownText, /author: "A. Writer"/);
  assert.match(markdownText, /Replacement/);
  for (const row of rows) assert.match(markdownText, new RegExp('gari-' + row.color));
  assert.ok(markdown([sample]).includes('tags: ["travel","plants"]'));
  const fallback = await integrate(db, request, {});
  assert.ok(fallback.uris[0].startsWith('obsidian://new?'));
});

test('AnkiConnect sends escaped basic and cloze cards and Obsidian REST writes to localhost', async (t) => {
  const { db } = setup(t);
  db.sync([sample, book]);
  const requests = [];
  const fake = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.method === 'PUT') {
      assert.equal(req.headers.authorization, 'Bearer example-key');
      requests.push({ path: req.url, body });
      res.writeHead(204).end();
      return;
    }
    const msg = JSON.parse(body);
    requests.push(msg);
    const replies = {
      deckNames: ['Test'],
      modelNames: ['Basic', 'Cloze'],
      modelFieldNames: ['Front', 'Back'],
      addNotes: [123, 456],
    };
    res.end(JSON.stringify({ result: replies[msg.action], error: null }));
  });
  fake.listen(0, '127.0.0.1');
  await once(fake, 'listening');
  t.after(() => fake.close());
  const endpoint = 'http://127.0.0.1:' + fake.address().port;
  const config = { anki: endpoint, obsidian: endpoint, apiKey: 'example-key' };
  const options = await integrate(db, { action: 'ankiOptions' }, config);
  assert.deepEqual(options.decks, ['Test']);
  for (const noteType of ['Basic', 'Cloze']) {
    const sent = await integrate(
      db,
      { action: 'anki', deck: 'Test', noteType, ids: [sample.id, book.id] },
      config,
    );
    assert.equal(sent.count, 2);
    const card = requests.at(-1).params.notes[0];
    assert.equal(card.deckName, 'Test');
    assert.match(card.fields.Front, /&lt;em&gt;/);
    assert.equal(card.fields.Front.startsWith('{{c1::'), noteType === 'Cloze');
    assert.match(card.fields.Back, /https:\/\/example.com\/page/);
  }
  await integrate(db, { action: 'obsidian', ids: [sample.id] }, config);
  assert.match(requests.at(-1).path, /^\/vault\//);
  assert.match(requests.at(-1).body, /Green/);
  fake.close();
  await assert.rejects(integrate(db, { action: 'ankiOptions' }, config), /AnkiConnect/);
});

test('native sync retains annotation fields only and keeps bearer secrets out of storage', async (t) => {
  const { db, path } = setup(t);
  const secret = 'sensitive-token-must-stay-local';
  const row = {
    ...sample,
    pin: 20,
    accessToken: secret,
    snapshot: secret,
    image: secret,
    cover: secret,
    anchor: { ...sample.anchor, cookie: secret, quote: { ...sample.anchor.quote, token: secret } },
  };
  const reply = db.sync([row]);
  assert.equal(reply.rows[0].pin, 20);
  assert.ok(!JSON.stringify(reply).includes(secret));
  assert.ok(!JSON.stringify(db.rows()).includes(secret));
  assert.throws(() => db.sync([{ ...sample, url: 'https://username:password@site.invalid/path' }]));
  assert.throws(() => db.create({ url: 'https://username:password@site.invalid/path', title: 'Private' }));
  assert.throws(() => db.create({ url: 'https://public.test/', title: 'Demo', refreshToken: secret }));
  const { statSync } = await import('node:fs');
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o077, 0);
});

test('localhost service rejects rebinding, browser-origin and malformed bearer requests', async (t) => {
  const { db } = setup(t);
  db.sync([sample]);
  assert.throws(() => serve(db, { port: 0, token: '123', write: false }));
  const server = serve(db, { port: 0, token, write: true });
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const { request } = await import('node:http');
  for (const headers of [
    { Host: 'attacker.invalid', Authorization: 'Bearer ' + token },
    { Origin: 'null', Authorization: 'Bearer ' + token },
    { Authorization: 'Bearer ' + token.slice(1) },
    { Authorization: 'Bearer ' + randomBytes(32).toString('hex') },
    { Authorization: 'Bearer ' + token, 'Sec-Fetch-Site': 'cross-site' },
  ]) {
    const req = request(url + '/annotations', { headers });
    req.end();
    const [response] = await once(req, 'response');
    assert.ok([401, 403].includes(response.statusCode));
    let body = '';
    for await (const chunk of response) body += chunk;
    assert.ok(!body.includes(sample.note));
    assert.ok(!body.includes(token));
  }
  await assert.rejects(
    integrate(db, { action: 'ankiOptions' }, { anki: 'https://external.invalid/' }),
    /loopback/,
  );
  await assert.rejects(
    integrate(
      db,
      { action: 'obsidian', ids: [sample.id] },
      { apiKey: token, obsidian: 'https://127.0.0.1@external.invalid' },
    ),
    /loopback/,
  );
});

test('P-08 local HTTP and REST apply the same live scope, audit failures and revoke old credentials', async (t) => {
  const { db } = setup(t);
  db.sync([
    sample,
    { ...sample, id: 'other', note: 'scope-hidden', collection: 'Elsewhere' },
    { ...sample, id: 'secret', note: 'never-reveal', private: true },
  ]);
  db.setScope([sample.collection]);
  const server = serve(db, { port: 0, token, write: true });
  await once(server, 'listening');
  t.after(() => server.close());
  assert.equal(server.address().address, '127.0.0.1');
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  assert.equal((await fetch(base + '/mcp', { method: 'POST' })).status, 401);
  assert.equal(
    (
      await fetch(base + '/mcp', {
        method: 'POST',
        headers: { ...headers, 'X-Forwarded-For': '192.0.2.1' },
      })
    ).status,
    403,
  );
  const client = await connect(
    t,
    new StreamableHTTPClientTransport(new URL(base + '/mcp'), { requestInit: { headers } }),
  );
  assert.deepEqual(await call(client, 'get_recent'), [sample]);
  assert.deepEqual(await (await fetch(base + '/annotations', { headers })).json(), [sample]);
  assert.equal(
    (
      await fetch(base + '/annotations', {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'outside', url: sample.url, collection: 'Elsewhere' }),
      })
    ).status,
    400,
  );
  const events = db.access();
  assert.ok(events.some((row) => row.tool === 'get_recent' && row.count === 1));
  assert.equal(events.filter((row) => row.tool === 'connection' && row.denied).length, 2);
  assert.ok(events.some((row) => row.tool === 'POST /annotations' && row.denied));
  db.authorize(randomBytes(32).toString('hex'));
  assert.equal((await fetch(base + '/annotations', { headers })).status, 401);
});

test('app lock persists across native and MCP restarts, including established sessions', async (t) => {
  const { db, path } = setup(t);
  db.setScope([sample.collection]);
  db.sync([sample, { ...sample, id: 'hidden', private: true }]);
  const client = await connect(t, stdio(path, true));
  const server = serve(db, { port: 0, token, write: true });
  await once(server, 'listening');
  t.after(() => server.close());
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const { execFileSync } = await import('node:child_process');
  function send(request) {
    const data = Buffer.from(JSON.stringify(request));
    const header = Buffer.alloc(4);
    header.writeUInt32LE(data.length);
    const response = execFileSync(process.execPath, [resolve('dist/cli.js'), '--native'], {
      input: Buffer.concat([header, data]),
      env: { GARI_DB: path },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return JSON.parse(response.subarray(4).toString());
  }
  const { mirrorId } = send({ action: 'capabilities' });
  assert.ok(mirrorId);
  assert.equal((await call(client, 'get_recent')).length, 1);
  const key = randomBytes(32).toString('hex');
  assert.equal(send({ action: 'suspendAgents', key, mirrorId: 'wrong' }).ok, false);
  assert.equal(send({ action: 'suspendAgents', key, mirrorId }).suspended, true);
  assert.equal(send({ action: 'suspendAgents', key, mirrorId }).suspended, true);
  assert.equal(db.authorized(token), false);
  assert.deepEqual(db.agentRows(), []);
  assert.throws(() => db.agentCreate({ title: 'test', url: sample.url, collection: sample.collection }));
  const fresh = new Store(path);
  assert.equal(fresh.authorized(token), false);
  assert.throws(() => fresh.authorize(token));
  fresh.close();
  await assert.rejects(client.callTool({ name: 'get_recent', arguments: {} }));
  await assert.rejects(client.listResources());
  assert.equal((await fetch(endpoint + '/annotations', { headers })).status, 401);
  assert.equal((await fetch(endpoint + '/webhook', { method: 'POST', headers, body: '{}' })).status, 401);
  assert.equal(send({ action: 'sync', rows: [] }).ok, false);
  assert.equal(send({ action: 'resumeAgents', key: randomBytes(32).toString('hex'), mirrorId }).ok, false);
  assert.equal(db.authorized(token), false);
  assert.equal(send({ action: 'sync', rows: [], key, mirrorId, hidden: [sample.id] }).ok, true);
  assert.equal(db.authorized(token), false);
  assert.equal(send({ action: 'resumeAgents', key, mirrorId }).ok, true);
  assert.equal(db.authorized(token), true);
  assert.deepEqual(await call(client, 'get_recent'), []);
  assert.deepEqual(db.scope(), [sample.collection]);
  assert.ok(db.access().some((entry) => entry.tool === 'get_recent' && entry.denied));
});
