// SPDX-License-Identifier: AGPL-3.0-or-later
import { openSettings } from './v2-navigation';
import { test, expect, chromium, type Page, type BrowserContext } from '@playwright/test';
import { resolve } from 'node:path';
import { readRows, writeRows } from './vault';

// The two disposable extension origins have independent, real file systems.
// Swap only the opaque file bytes as an offline sync provider would do.
async function contents(page: Page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('gari-sync');
    const files: Record<string, number[]> = {};
    const entries = folder as unknown as { keys(): AsyncIterable<string> };
    for await (const name of entries.keys()) {
      const file = await (await folder.getFileHandle(name)).getFile();
      files[name] = Array.from(new Uint8Array(await file.arrayBuffer()));
    }
    return files;
  });
}
async function deliver(page: Page, files: Record<string, number[]>) {
  await page.evaluate(async (data) => {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle('gari-sync', { create: true });
    for (const [name, bytes] of Object.entries(data)) {
      const handle = await directory.getFileHandle(name, { create: true });
      const stream = await handle.createWritable();
      await stream.write(new Uint8Array(bytes));
      await stream.close();
    }
  }, files);
}
test('Partial P-20 two offline profiles merge independent edits using encrypted folder files and reject tampering', async () => {
  const folder = resolve(process.env.GARI_TEST_BUILD || '.output/chrome-mv3');
  const profiles: BrowserContext[] = [];
  const traffic: string[] = [];
  async function profile() {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder],
    });
    profiles.push(context);
    await context.setOffline(true);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) traffic.push(new URL(r.url()).origin);
    });
    await page.addInitScript(() => {
      // Replaces only the OS chooser, never the directory or file operations.
      Object.defineProperty(window, 'showDirectoryPicker', { value: () => navigator.storage.getDirectory() });
    });
    await page.goto(new URL('/library.html', worker.url()).href);
    await openSettings(page, 'Backups & sync');
    await page.getByRole('button', { name: 'Set up', exact: true }).click();
    return page;
  }
  async function sync(page: Page) {
    await page.getByRole('button', { name: 'Sync now', exact: true }).click();
    await expect(page.getByLabel('Folder sync status')).toHaveText('1 item synced');
  }
  try {
    const a = await profile();
    const b = await profile();
    const row = {
      id: crypto.randomUUID(),
      url: 'https://sensitive-folder.example.test/',
      title: 'Private field guide',
      created: '2026-12-09',
      color: 'ochre' as const,
      tags: ['sensitive-tag'],
      note: 'original passage',
      snapshot: 'local copy only',
      private: true,
      reflection: 'sensitive-reflection',
    };
    await writeRows(a, [row]);
    await a.getByRole('button', { name: 'New folder', exact: true }).click();
    const key = await a.getByLabel('Folder key', { exact: true }).inputValue();
    expect(key).toHaveLength(44);
    await a.getByRole('button', { name: 'Choose folder', exact: true }).click();
    await expect(a.getByLabel('Folder sync status')).toHaveText('1 item synced');
    await expect(a.getByRole('button', { name: 'Stop sync', exact: true })).toHaveCount(0);
    await openSettings(a, 'General');
    await expect(a.getByText(/^Synced /)).toBeVisible();
    await openSettings(a, 'Backups & sync');
    const original = await contents(a);
    expect(Object.keys(original)).toHaveLength(1);
    await deliver(b, original);
    await b.getByRole('button', { name: 'Join folder', exact: true }).click();
    const keyInput = b.getByLabel('Folder key', { exact: true });
    await keyInput.fill(btoa('a'.repeat(32)));
    await b.getByRole('button', { name: 'Choose folder', exact: true }).click();
    await expect(b.getByLabel('Folder sync status')).toContainText('Check the key');
    expect(await readRows(b)).toHaveLength(0);
    expect(await contents(b)).toEqual(original);
    await keyInput.fill(key);
    await b.getByRole('button', { name: 'Choose folder', exact: true }).click();
    await expect(b.getByLabel('Folder sync status')).toHaveText('1 item synced');
    const received = (await readRows(b))[0]!;
    expect(received.note).toBe(row.note);
    expect(received.snapshot).toBeUndefined();
    expect(received.private).toBe(true);
    expect(received.reflection).toBe(row.reflection);
    await writeRows(a, [{ ...row, note: 'left original passage' }]);
    await writeRows(b, [{ ...received, note: 'original passage right' }]);
    // Simulate a drive filling up after the local transaction committed.
    await a.evaluate(() => {
      const write = FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable = async function () {
        FileSystemFileHandle.prototype.createWritable = write;
        throw new DOMException('Synthetic full drive', 'QuotaExceededError');
      };
    });
    await a.getByRole('button', { name: 'Sync now', exact: true }).click();
    await expect(a.getByLabel('Folder sync status')).toContainText('Changes are saved on this device.');
    expect((await readRows(a))[0]?.note).toBe('left original passage');
    expect(await contents(a)).toEqual(original);
    await sync(a);
    await sync(b);
    const left = await contents(a),
      right = await contents(b);
    expect(Object.keys(left)).toHaveLength(2);
    expect(Object.keys(right)).toHaveLength(2);
    await deliver(b, left);
    await deliver(a, right);
    await sync(a);
    await sync(b);
    for (const page of [a, b]) expect((await readRows(page))[0]?.note).toBe('left original passage right');
    const merged = await contents(a);
    expect(Object.keys(merged)).toHaveLength(3);
    for (const [name, bytes] of Object.entries(merged)) {
      expect(name).toMatch(/^[a-f0-9]{64}\.bin$/);
      expect(bytes.length % 4096).toBe(0);
      for (const marker of [
        row.id,
        row.url,
        row.title,
        row.note,
        row.tags[0]!,
        row.snapshot,
        row.reflection,
        key,
      ]) {
        expect(Buffer.from(bytes).includes(marker)).toBe(false);
      }
    }
    await a.screenshot({ path: test.info().outputPath('folder.png'), fullPage: true });
    const [damaged, packet] = Object.entries(original)[0]!;
    packet[60] = packet[60]! ^ 1;
    await deliver(b, { [damaged]: packet });
    await b.getByRole('button', { name: 'Sync now', exact: true }).click();
    await expect(b.getByLabel('Folder sync status')).toContainText('Check the key');
    expect((await readRows(b))[0]?.note).toBe('left original passage right');
    await deliver(b, merged);
    await sync(b);
    await b.evaluate(async (name) => {
      const root = await navigator.storage.getDirectory();
      await (await root.getDirectoryHandle('gari-sync')).removeEntry(name);
    }, damaged);
    await b.getByRole('button', { name: 'Sync now', exact: true }).click();
    await expect(b.getByLabel('Folder sync status')).toContainText('missing or damaged');
    expect((await readRows(b))[0]?.note).toBe('left original passage right');
    await expect(b.getByRole('button', { name: 'Stop sync', exact: true })).toHaveCount(0);
    await b.getByRole('button', { name: 'Manage', exact: true }).click();
    await b.getByRole('button', { name: 'Stop sync', exact: true }).click();
    await expect(b.getByRole('button', { name: 'Join folder', exact: true })).toBeVisible();
    expect(traffic).toEqual([]);
  } finally {
    await Promise.all(profiles.map((p) => p.close()));
  }
});
