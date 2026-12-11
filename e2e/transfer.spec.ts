// SPDX-License-Identifier: AGPL-3.0-or-later
import { openSettings } from './v2-navigation';
import { readFile } from 'node:fs/promises';
import { expect, test } from './fixture';
import { diigoFixture } from '../tests/fixtures/migration/large';
import type { Page } from '@playwright/test';
import { readRows as stored, vaultFixture } from './vault';

async function upload(page: Page, name: string, buffer: Buffer) {
  await page.getByLabel('Import files').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await expect(page.getByRole('status', { name: 'Import preview' })).toBeVisible({ timeout: 50000 });
  const apply = page.getByRole('button', { name: /^Import [\d,]+ items?$/ });
  if (await apply.isVisible()) {
    await apply.click();
    await expect(page.getByRole('button', { name: 'View imported notes' })).toBeVisible({ timeout: 60000 });
  }
}

test('D-10 imports Chrome, Firefox and Safari folders from bookmarks HTML', async ({ library }) => {
  await openSettings(library, 'Import & export');
  for (const browser of ['chrome', 'firefox', 'safari']) {
    await upload(library, browser + '.html', await readFile('tests/fixtures/migration/' + browser + '.html'));
    await expect
      .poll(async () =>
        (await stored(library))
          .filter((row) => row.url.includes(browser + '.example.org'))
          .map((row) => row.collection)
          .sort(),
      )
      .toEqual(['Reading', 'Reading/Design']);
  }
});

test('D-11 imports all fields in 10,000 Diigo rows in under one minute', async ({ library }) => {
  test.setTimeout(90000);
  await openSettings(library, 'Import & export');
  const csv = Buffer.from(diigoFixture(10000));
  const start = Date.now();
  await upload(library, 'diigo.csv', csv);
  await expect(library.getByText(/20,000 added/)).toBeVisible({
    timeout: 60000,
  });
  expect(Date.now() - start).toBeLessThan(60000);
  const rows = await stored(library);
  expect(rows).toHaveLength(20000);
  const ids = new Set(rows.map((row) => row.id));
  expect(ids.size).toBe(20000);
  const invalid = rows.filter((row) => {
    const i = row.url.split('/').pop();
    return (
      row.title !== 'Title ' + i ||
      row.tags.join(',') !== 'books,tag' + i ||
      (row.anchor
        ? row.anchor.quote.exact !== 'Highlight ' + i || row.note !== 'Note ' + i || !ids.has(row.parentId!)
        : row.description !== 'Description ' + i)
    );
  });
  expect(invalid).toEqual([]);
  expect(new Set(rows.filter((row) => row.anchor).map((row) => row.url)).size).toBe(10000);
});

test('D-12 exports and restores the library through CSV, bookmarks HTML, Markdown and W3C JSON', async ({
  library,
}) => {
  await openSettings(library, 'Import & export');
  await upload(library, 'diigo.csv', await readFile('tests/fixtures/migration/diigo.csv'));
  await expect(library.getByText(/4 added/)).toBeVisible();
  const baseline = await stored(library);
  for (const format of ['csv', 'html', 'md', 'json']) {
    await library.getByLabel('Export format').selectOption(format);
    const download = library.waitForEvent('download');
    await library.getByRole('button', { name: 'Export', exact: true }).click();
    const file = await download;
    const contents = await readFile(await file.path());
    await vaultFixture(library, 'db.annotations.clear()');
    expect(await stored(library)).toEqual([]);
    await upload(library, file.suggestedFilename(), contents);
    await expect.poll(() => stored(library)).toEqual(baseline);
  }
});

test('Notebook edits update an existing encrypted row and preserve local changes', async ({ library }) => {
  await openSettings(library, 'Import & export');
  const sample = await readFile('tests/fixtures/migration/notebook.html', 'utf8');
  const send = (note: string) =>
    upload(library, 'notebook.html', Buffer.from(sample.replace('Thought', note)));
  await send('First');
  await expect(library.getByText(/2 added/)).toBeVisible();
  const row = (await stored(library)).find((item) => item.anchor)!;
  await send('Second');
  await expect(library.getByText(/1 updated/)).toBeVisible();
  expect((await stored(library)).find((item) => item.id === row.id)?.note).toBe('Second');
  await vaultFixture(library, `db.annotations.update(${JSON.stringify(row.id)}, {note:'My edit'})`);
  await send('Third');
  await expect(library.getByText(/1 issue/)).toBeVisible();
  const final = await stored(library);
  expect(final).toHaveLength(2);
  expect(final.find((item) => item.id === row.id)?.note).toBe('My edit');
});
