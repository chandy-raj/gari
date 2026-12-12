// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect, chromium } from '@playwright/test';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { vaultFixture } from './vault';

test('P-17 a live copy of the browser profile contains no readable annotation, cache, image or PDF fields', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'gari-profile-'));
  const live = join(folder, 'live');
  const copy = join(folder, 'copy');
  const extension = resolve('.output/chrome-mv3');
  const browser = await chromium.launchPersistentContext(live, {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
    const page = await browser.newPage();
    await page.goto(new URL('/library.html', worker.url()).href);
    await expect(page.getByText('No annotations', { exact: true })).toBeVisible();
    const secret = () => crypto.randomUUID().replaceAll('-', '');
    const input = {
      id: secret(),
      title: secret(),
      note: secret(),
      url: 'https://' + secret() + '.test/',
      tags: [secret()],
      created: '2026-10-24',
      color: 'moss',
      collection: secret(),
      snapshot: secret(),
      image: 'data:image/webp;base64,' + secret(),
    };
    const pdf = secret();
    await vaultFixture(
      page,
      `Promise.all([db.annotations.add(arg.input),
      db.captures.put({id:arg.input.id,image:arg.input.image,title:arg.input.title,url:arg.input.url}),
      db.backups.put({day:'2026-10-24',rows:[arg.input]}),
      db.table('pdfs').put({url:arg.input.url,blob:new Blob([arg.pdf],{type:'application/pdf'})}),
      db.syncState.put({id:'library',owner:arg.input.url,update:new TextEncoder().encode(arg.input.note),pending:[]}),
      db.table('outlines').put({id:arg.input.id,title:arg.input.title}),
      db.table('readings').put({id:arg.input.id,prompt:arg.input.note})])`,
      { input, pdf },
    );
    await page.reload();
    await expect(page.locator('article').first()).toContainText(input.title);
    const files: string[] = [];
    async function snapshot(directory: string) {
      await mkdir(join(copy, directory), { recursive: true });
      for (const entry of await readdir(join(live, directory), { withFileTypes: true })) {
        const relative = join(directory, entry.name);
        try {
          if (entry.isDirectory()) await snapshot(relative);
          else if (entry.isFile()) {
            await copyFile(join(live, relative), join(copy, relative));
            files.push(relative);
          }
        } catch (error) {
          // Chromium may retire transient cache entries during a live copy.
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
    }
    await snapshot('');
    expect(files.some((file) => file.includes('IndexedDB') && /\.(log|ldb)$/.test(file))).toBe(true);
    const markers = [
      input.id,
      input.title,
      input.note,
      new URL(input.url).hostname.split('.')[0]!,
      input.tags[0]!,
      input.collection,
      input.snapshot,
      input.image.split(',')[1]!,
      pdf,
    ].flatMap((v) => [Buffer.from(v, 'utf8'), Buffer.from(v, 'utf16le')]);
    for (const file of files) {
      const content = await readFile(join(copy, file));
      if (markers.some((marker) => content.includes(marker)))
        throw new Error('Readable private field found in ' + file);
    }
    expect(
      await page.evaluate(async () => {
        const request = indexedDB.open('Gari vault');
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          const stores = Array.from(database.objectStoreNames).filter((name) => name !== 'keys');
          const result = await Promise.all(
            stores.map(
              (name) =>
                new Promise<boolean>((resolve, reject) => {
                  const scan = database.transaction(name).objectStore(name).getAll();
                  scan.onsuccess = () =>
                    resolve(
                      scan.result.every(
                        (row) =>
                          row.iv.byteLength === 12 &&
                          row.box.byteLength > 16 &&
                          Object.keys(row).every((key) => ['id', 'lookup', 'iv', 'box'].includes(key)),
                      ),
                    );
                  scan.onerror = () => reject(scan.error);
                }),
            ),
          );
          return result.every(Boolean);
        } finally {
          database.close();
        }
      }),
    ).toBe(true);
  } finally {
    await browser.close();
    await rm(folder, { recursive: true, force: true });
  }
});
