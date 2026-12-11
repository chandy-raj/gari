// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import { test, expect } from './fixture';
test('Partial D-34 email link includes title, URL and highlight', async ({ article, library }) => {
  await article.locator('p').first().selectText();
  await article.getByRole('button', { name: 'Blue', exact: true }).click();
  await expect(article.getByText('Saved')).toBeVisible();
  await library.reload();
  await cardAction(library.getByRole('article').first(), 'Share');
  await library.getByLabel('Share destination').selectOption('Email');
  await library.getByLabel('Include source title and URL').check();
  const url = new URL(
    (await library.getByRole('link', { name: 'Email', exact: true }).getAttribute('href'))!,
  );
  expect(url.protocol).toBe('mailto:');
  expect(url.searchParams.get('subject')).toContain('Notes from the forest');
  expect(url.searchParams.get('body')).toContain('https://example.org/field');
  expect(url.searchParams.get('body')).toContain('moss holds water');
});
test('D-35 social share URLs encode the selected page', async ({ article, library }) => {
  await article.keyboard.press('Alt+l');
  await expect(article.getByText('Added to Later')).toBeVisible();
  await library.reload();
  await library.getByRole('button', { name: 'Read later', exact: true }).click();
  await cardAction(library.getByRole('article').first(), 'Share');
  for (const name of ['X', 'Bluesky', 'Mastodon', 'LinkedIn', 'Threads']) {
    await library.getByLabel('Share destination').selectOption(name);
    await library
      .getByLabel(name === 'LinkedIn' ? 'Include source URL' : 'Include source title and URL')
      .check();
    const link = library.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    expect(decodeURIComponent((await link.getAttribute('href'))!)).toContain('https://example.org/field');
  }
});

test('V2-07 email draft and standalone HTML omit private note, source and tags by default', async ({
  library,
}) => {
  const { writeRows } = await import('./vault');
  const { readFile } = await import('node:fs/promises');
  await writeRows(library, [
    {
      id: 'a',
      title: 'Quiet source',
      url: 'https://example.org/private-path',
      note: 'Quiet note',
      tags: ['Quiet tag'],
      created: '2026-12-01',
      color: 'moss',
      anchor: {
        quote: { type: 'TextQuoteSelector', exact: 'One excerpt', prefix: 'Quiet context', suffix: '' },
        position: { type: 'TextPositionSelector', start: 0, end: 11 },
      },
    },
  ]);
  await library.reload();
  await cardAction(library.getByRole('article').first(), 'Share');
  const preview = library.getByRole('region', { name: 'Recipient preview' });
  await expect(preview).toContainText('One excerpt');
  await expect(preview).not.toContainText('Quiet');
  const downloaded = library.waitForEvent('download');
  await library.getByRole('button', { name: 'Save page HTML' }).click();
  const html = await readFile(await (await downloaded).path(), 'utf8');
  expect(html).toContain('One excerpt');
  expect(html).not.toMatch(/Quiet|private-path/);
  await library.getByLabel('Share destination').selectOption('Email');
  const email = library.getByRole('link', { name: 'Email', exact: true });
  const href = decodeURIComponent((await email.getAttribute('href'))!);
  expect(href).toContain('One excerpt');
  expect(href).not.toMatch(/Quiet|private-path/);
  await library.getByLabel('Include notes', { exact: true }).check();
  await expect(preview).toContainText('Quiet note');
  await library.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(email).toHaveCount(0);
});
