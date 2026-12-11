// SPDX-License-Identifier: AGPL-3.0-or-later
import {chooseCustom} from './account-fixture';
import { test, expect, chromium } from '@playwright/test';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { readRows, writeRows } from '../e2e/vault';
import { decrypt, importSecret, reconcile } from '../lib/sync';
import { isolatedServer } from './isolated.mjs';

test.use({ trace: 'off', video: 'off', screenshot: 'off' });

// Inspect the bytes actually sent to the server. Keep all requests and secrets
// in memory and only report pass/fail, even when a privacy assertion fails.
async function setup() {
  const fixture = await isolatedServer(false, false);
  const packets: Buffer[] = [];
  const observer = createServer((incoming, outgoing) => {
    if (
      !incoming.url?.startsWith('/') ||
      incoming.url.startsWith('//') ||
      incoming.headers.host !== '127.0.0.1:' + incoming.socket.localPort
    ) {
      outgoing.writeHead(403).end();
      return;
    }
    const headers = Buffer.from([incoming.method, incoming.url, ...incoming.rawHeaders].join('\n'));
    const chunks: Buffer[] = [headers];
    incoming.on('data', (chunk) => chunks.push(chunk));
    incoming.on('end', () => packets.push(Buffer.concat(chunks)));
    const backend = request(
      fixture.base + incoming.url,
      { method: incoming.method, headers: incoming.headers },
      (response) => {
        outgoing.writeHead(response.statusCode!, response.headers);
        response.pipe(outgoing);
      },
    );
    backend.on('error', () => outgoing.destroy());
    outgoing.on('close', () => backend.destroy());
    incoming.pipe(backend);
  });
  observer.listen(0, '127.0.0.1');
  await once(observer, 'listening');
  const address = observer.address();
  if (!address || typeof address === 'string') throw Error('No loopback port.');
  const base = 'http://127.0.0.1:' + address.port;
  const folder = resolve('.output/chrome-mv3');
  let context: import('@playwright/test').BrowserContext | undefined;
  try {
    context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [
        '--disable-extensions-except=' + folder,
        '--load-extension=' + folder,
        '--disable-background-networking',
        '--disable-sync',
        '--no-first-run',
      ],
    });
    await context.route(/^https?:/, (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
    );
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const sender = await context.newPage();
    await sender.goto(new URL('/library.html#account', worker.url()).href);
    await chooseCustom(sender);
    await sender.getByLabel('Sync server').fill(base);
    await sender.getByRole('button', { name: 'Connect', exact: true }).click();
    await sender.getByLabel('Account email').fill(crypto.randomUUID() + '@example.test');
    await sender.getByRole('button', { name: 'Send code', exact: true }).click();
    await sender.getByLabel('Email code', { exact: true }).waitFor();
    const message = await readFile(join(fixture.temp, 'test-message.html.code'), 'utf8');
    await sender
      .getByLabel('Email code', { exact: true })
      .fill(message.match(/<strong>(\d{8})<\/strong>/)![1]!);
    await sender.getByRole('button', { name: 'Verify code', exact: true }).click();
    const field = sender.getByLabel('Sync key', { exact: true });
    await field.waitFor();
    const key = await field.inputValue();
    const stamp = () => crypto.randomUUID().replaceAll('-', '');
    const image = await readFile('public/icon/32.png');
    const item = {
      id: stamp(),
      url: 'https://' + stamp() + '.example.test/',
      title: stamp(),
      note: stamp(),
      tags: [stamp()],
      color: 'clay' as const,
      created: '2026-12-01',
      snapshot: stamp(),
      image: 'data:image/png;base64,' + image.toString('base64'),
    };
    await writeRows(sender, [item]);
    await sender.getByRole('button', { name: 'Start sync' }).click();
    await expect(sender.getByText('1 synced', { exact: true })).toBeVisible();
    const [stored] = await readRows(sender);
    expect(stored?.image === item.image && stored?.snapshot === item.snapshot).toBe(true);
    const admin = await fixture.admin();
    expect(admin.authStore.isSuperuser).toBe(true);
    return { sender, admin, base, item, key, image, fixture, packets, close };
  } catch (error) {
    await close();
    throw error;
  }
  async function close() {
    observer.closeAllConnections();
    observer.close();
    try {
      await context?.close();
    } finally {
      await fixture.close();
    }
  }
}

type Run = Awaited<ReturnType<typeof setup>>;
async function inspect(run: Run, values: (string | Buffer)[]) {
  // PocketBase flushes request logs in batches. Require the records for the
  // relevant requests before inspecting the database and its WAL.
  const event = values.includes(run.key)
    ? '/api/collections/changes/records'
    : '/api/collections/shares/records/';
  await expect
    .poll(
      async () => {
        const entries = (await run.admin.logs.getList(1, 500)).items;
        return entries.some(
          (entry) =>
            JSON.stringify(entry).includes(event) &&
            (values.includes(run.key) ? entry.data?.method === 'POST' : entry.data?.status === 404),
        );
      },
      { timeout: 15000 },
    )
    .toBe(true);
  const files = (await readdir(run.fixture.temp, { recursive: true })).filter((file) =>
    /\.db(?:-wal|-shm|-journal)?$/.test(file),
  );
  expect(files.includes('data.db')).toBe(true);
  const data = await Promise.all(files.map((file) => readFile(join(run.fixture.temp, file))));
  const logs = await run.admin.logs.getList(1, 500);
  expect(logs.items.length).toBeGreaterThan(0);
  const buffers = [...run.packets, ...data, Buffer.from(JSON.stringify(logs.items))];
  for (const value of values) {
    const encodings =
      typeof value === 'string'
        ? [Buffer.from(value), Buffer.from(value, 'utf16le'), Buffer.from(encodeURIComponent(value))]
        : [value];
    expect(buffers.some((bytes) => encodings.some((marker) => bytes.includes(marker)))).toBe(false);
    if (typeof value === 'string')
      expect(run.fixture.logged(value) || run.fixture.logged(encodeURIComponent(value))).toBe(false);
  }
}

test('P-04 encrypted sync hides private fields and device media from a live PocketBase administrator', async () => {
  const run = await setup();
  try {
    const { item, key, admin, image, packets } = run;
    const [vault] = await admin.collection('vaults').getFullList();
    const changes = await admin.collection('changes').getFullList();
    expect(changes.length).toBeGreaterThan(0);
    expect(packets.some((p) => p.includes('POST\n/api/collections/changes/records'))).toBe(true);
    const raw = new DatabaseSync(join(run.fixture.temp, 'data.db'), { readOnly: true });
    try {
      const rows = raw.prepare('SELECT payload FROM changes').all();
      expect(rows.length).toBe(changes.length);
      expect(changes.every((record) => rows.some((row) => row.payload === record.payload))).toBe(true);
      expect(raw.prepare('SELECT verifier FROM vaults').get()?.verifier === vault!.verifier).toBe(true);
    } finally {
      raw.close();
    }
    const local = await importSecret(key);
    expect(local.verifier === vault!.verifier).toBe(true);
    const decoded: Uint8Array[] = [];
    for (const change of changes) {
      const scope = change.owner + ':' + change.batch;
      const ciphertext = Buffer.from(change.payload, 'base64');
      expect(ciphertext.length).toBeGreaterThan(28);
      // Only the client key can recover a valid CRDT update. Both available
      // 256-bit digests on the server must fail authenticated decryption.
      for (const hex of [vault!.verifier, change.batch]) {
        expect(hex).toMatch(/^[a-f0-9]{64}$/);
        const guess = await importSecret(Buffer.from(hex, 'hex').toString('base64'));
        await expect(decrypt(guess.key, scope, change.payload)).rejects.toThrow();
      }
      decoded.push(await decrypt(local.key, scope, change.payload));
    }
    const [row] = reconcile(undefined, [], decoded).rows;
    expect(
      row?.url === item.url &&
        row?.title === item.title &&
        row?.note === item.note &&
        row?.tags[0] === item.tags[0],
    ).toBe(true);
    expect(row?.image === undefined && row?.snapshot === undefined).toBe(true);
    const markers = [
      item.id,
      new URL(item.url).hostname,
      item.title,
      item.note,
      ...item.tags,
      item.snapshot,
      image,
      image.toString('base64'),
      key,
      Buffer.from(key, 'base64'),
    ];
    await inspect(run, markers);
  } finally {
    await run.close();
  }
});

test('P-05 share keys stay out of requests and logs and expired and revoked links stop working', async ({
  page: reader,
}) => {
  const run = await setup();
  const { sender, admin, base, item } = run;
  const keys: (string | Buffer)[] = [];
  async function create() {
    await sender.getByLabel('Include notes', {exact:true}).check();
    await sender.getByRole('button', { name: 'Create link', exact: true }).click();
    const field = sender.getByLabel('Private link');
    await field.waitFor();
    await expect.poll(async()=>!keys.includes(new URL(await field.inputValue()).hash)).toBe(true);
    const link = new URL(await field.inputValue());
    const [id, key] = link.hash.slice(1).split('.');
    if (!id || !key || link.origin !== base || link.search || link.pathname !== '/share.html')
      throw Error('Unexpected link format.');
    keys.push(link.hash, key, Buffer.from(key, 'base64'));
    await reader.goto(link.href);
    await expect(reader.locator('article')).toHaveCount(1);
    expect((await reader.locator('article').textContent())?.includes(item.note)).toBe(true);
    expect(await reader.locator('meta[name=robots]').getAttribute('content')).toContain('noindex');
    return id;
  }
  async function blocked(id: string) {
    await reader.reload();
    await expect(reader.getByText('Link unavailable or invalid.')).toBeVisible();
    await expect(reader.locator('article')).toHaveCount(0);
    expect((await fetch(base + '/api/collections/shares/records/' + id)).status).toBe(404);
  }
  try {
    const outside: string[] = [];
    await reader.route(/^https?:/, (route) => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      outside.push(url.origin);
      return route.abort();
    });
    await sender.getByText('Sharing', { exact: true }).click();
    await sender.getByLabel('Share selection').selectOption('item:' + item.id);

    const expiring = await create();
    const record = await admin.collection('shares').getOne(expiring);
    expect(Math.abs(Date.parse(record.expires.replace(' ', 'T')) - Date.now() - 7 * 86400000)).toBeLessThan(
      60000,
    );
    // Backdate the same still-present row. This tests the server access rule
    // independently of deletion, browser clocks and the reader's rendering.
    await admin.collection('shares').update(expiring, { expires: '2020-01-01 00:00:00.000Z' });
    expect((await admin.collection('shares').getOne(expiring)).payload === record.payload).toBe(true);
    await blocked(expiring);
    await sender.getByLabel('Share selection').selectOption('item:' + item.id);
    await sender.getByLabel('Link expiry').selectOption('0');
    const permanent = await create();
    expect((await admin.collection('shares').getOne(permanent)).expires).toBe('');
    await sender.getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(sender.getByText('Revoked', { exact: true })).toBeVisible();
    await blocked(permanent);
    expect(run.packets.some((b) => b.includes('GET\n/share.html\n'))).toBe(true);
    expect(run.packets.some((b) => b.includes('GET\n/api/collections/shares/records/' + expiring))).toBe(
      true,
    );
    expect(outside.length).toBe(0);
    await inspect(run, keys);
  } finally {
    await run.close();
  }
});
