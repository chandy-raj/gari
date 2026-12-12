// SPDX-License-Identifier: AGPL-3.0-or-later
import {openSettings} from './v2-navigation';
import { test, expect, chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

test('D-47 bookmarklet saves pages, selections and notes after confirmation in a browser without extensions', async () => {
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    try {
      requests.push((req.url ?? '') + ' ' + (req.headers.referer ?? ''));
      const url = new URL(req.url!, 'http://localhost');
      const base = path.resolve('.output/pwa');
      const file = path.join(base, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!file.startsWith(base + path.sep)) throw Error();
      const types: Record<string, string> = {
        '.js': 'text/javascript',
        '.html': 'text/html',
        '.css': 'text/css',
        '.woff2': 'font/woff2',
        '.webmanifest': 'application/manifest+json',
      };
      const content = await readFile(file);
      res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
      res.end(content);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw Error('No port');
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const context = await browser.newContext();
    const library = await context.newPage();
    await library.goto('http://127.0.0.1:' + addr.port);
    await openSettings(library,'Import & export');
    const bookmarklet = await library.getByRole('link', { name: 'Save to Gari' }).getAttribute('href');
    expect(bookmarklet).toMatch(/^javascript:/);
    const source = await context.newPage();
    await source.route('https://reading.invalid/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Quiet reading</title><p>Private passage</p>' }),
    );
    await source.goto('https://reading.invalid/essay?token=private-secret#fragment');
    await source.evaluate(() => window.getSelection()?.selectAllChildren(document.querySelector('p')!));
    async function capture() {
      const opened = context.waitForEvent('page');
      await source.evaluate((href) => {
        location.href = href;
      }, bookmarklet!);
      const page = await opened;
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(new URL(page.url()).hash).toBe('');
      return page;
    }
    const first = await capture();
    await expect(first.getByRole('dialog')).toContainText('Private passage');
    await expect(first.getByRole('dialog')).not.toContainText('private-secret');
    await first.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(first.getByText('No annotations')).toBeVisible();
    const second = await capture();
    await second.getByRole('dialog').getByLabel('Note').fill('A private observation');
    await second.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(second.locator('article')).toContainText('A private observation');
    await expect(second.locator('article')).toContainText('Private passage');
    await source.evaluate(() => window.getSelection()?.removeAllRanges());
    const third = await capture();
    await third.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await third.getByRole('button', { name: 'All saves', exact: true }).click();
    await expect(third.locator('article')).toHaveCount(2);
    expect(requests.join('\n')).not.toMatch(
      /reading\.invalid|private-secret|Private%20passage|Private passage/,
    );
    await third.screenshot({ path: 'test-results/bookmarklet.png', fullPage: true });
  } finally {
    await browser.close();
    server.close();
  }
});
