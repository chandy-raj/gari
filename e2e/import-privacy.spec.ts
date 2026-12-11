// SPDX-License-Identifier: AGPL-3.0-or-later
import {openSettings,back} from './v2-navigation';
import { test, expect } from './fixture';

test('import keeps hostile HTML, Markdown and XML inert without any network requests', async ({
  library,
}) => {
  const external: string[] = [];
  await library.route(/^https?:\/\//i, (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await openSettings(library,'Import & export');
  const spy = 'https://tracker.example.invalid/hello';
  const markup =
    '<img src="' +
    spy +
    '"><style>@import "' +
    spy +
    '";</style><object data="' +
    spy +
    '"></object><script src="' +
    spy +
    '"></script><iframe src="' +
    spy +
    '"></iframe><link rel="stylesheet" href="' +
    spy +
    '"><video poster="' +
    spy +
    '"></video>';
  const html =
    markup +
    '<dl><dt><a href="https://example.org/a">Article</a><dd><blockquote>Safe text</blockquote><div class="note">![image](' +
    spy +
    ')</div></dl>';
  const json = JSON.stringify({ rows: [{ uri: 'https://example.org/b', text: markup, tags: ['private'] }] });
  const xml =
    '<?xml version="1.0"?><!DOCTYPE rss SYSTEM "' +
    spy +
    '"><rss><channel><item><title>Third</title><link>https://example.org/c</link></item></channel></rss>';
  await library.getByLabel('Import files').setInputFiles(
    [
      ['a.html', html],
      ['b.json', json],
      ['c.xml', xml],
    ].map(([name, data]) => ({
      name: name!,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(data!),
    })),
  );
  await library.getByRole('button', {name:'Import 4 items',exact:true}).click();
  await expect(library.getByText('4 added',{exact:true})).toBeVisible();
  await back(library);
  await expect(library.locator('article').getByText('Safe text', { exact: true })).toBeVisible();
  await library.getByRole('button', { name:'All saves', exact: true }).click();
  await expect(library.locator('article')).toHaveCount(4);
  await expect(library.locator('article img, article iframe, article script, article object')).toHaveCount(0);
  await library.reload();
  await expect(library.locator('article').getByText('Safe text', { exact: true })).toBeVisible();
  expect(external).toEqual([]);
});
