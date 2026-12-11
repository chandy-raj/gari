// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor,openSettings,colorName,back} from './v2-navigation';
import { test, expect } from './fixture';
import { readFile } from 'node:fs/promises';
import { writeRows } from './vault';
import type { Annotation } from '../lib/model';

test('L-26 every field, exclusions and OR match exactly in the browser library', async ({ library }) => {
  await expect(library.getByText('No annotations', { exact: true })).toBeVisible();
  const base: Annotation = {
    id: 'one',
    title: 'Fern',
    url: 'https://notes.example.org/plants',
    tags: ['ai'],
    note: 'Wet ground',
    color: 'moss',
    created: '2026-06-02',
    source: 'Kindle',
    mark: 'circle',
    private: true,
    unread: true,
    collection: 'Field notes',
    anchor: {
      quote: { type: 'TextQuoteSelector', exact: 'An exact phrase among leaves', prefix: '', suffix: '' },
      position: { type: 'TextPositionSelector', start: 0, end: 28 },
    },
  };
  await writeRows(library, [
    base,
    {
      id: 'two',
      title: 'Cloud',
      url: 'https://example.net/sky',
      tags: ['draft'],
      note: 'A sudden storm',
      color: 'clay',
      created: '2025-02-01',
      source: 'Reader',
      mark: 'symbol',
      symbol: '★',
      shared: true,
      later: true,
      orphaned: true,
    },
  ]);
  await library.reload();
  await expect(library.locator('article')).toHaveCount(2);
  const input = library.getByRole('searchbox');
  await library.getByRole('button', { name: 'Filters',exact:true }).click();
  const filters=library.getByRole('group',{name:'Search filters'});
  await filters.getByRole('button',{name:'More',exact:true}).click();
  await filters.getByRole('button',{name:'Search tips',exact:true}).click();
  await expect(library.getByRole('group', { name: 'Search filters' })).toContainText('domain:');
  await input.focus();
  await input.press('Escape');
  for (const [expected, queries] of [
    [
      'Fern',
      [
        'tag:ai',
        'title:fer',
        'url:plants',
        'domain:example.org',
        'note:"wet ground"',
        'text:"exact phrase"',
        'color:moss',
        'mark:circle',
        'collection:"Field notes"',
        'source:kindle',
        'is:private',
        'is:unread',
        'after:2026-01-01',
        '-tag:draft',
        'tag:ai -tag:draft color:moss after:2026-01-01 "exact phrase" OR tag:none',
      ],
    ],
    [
      'Cloud',
      [
        'before:2026-01-01',
        'mark:★',
        'source:reader',
        'is:orphaned',
        'is:shared',
        'is:later',
        '"sudden storm" -title:fern',
      ],
    ],
  ] as const) {
    for (const query of queries) {
      await input.fill(query);
      await expect(library.locator('article .source'), query).toHaveText([expected]);
    }
  }
  await input.fill('is:unread OR tag:draft');
  await expect(library.locator('article .source')).toHaveText(['Fern', 'Cloud']);
  await input.fill('tag:draft is:private');
  await expect(library.locator('article')).toHaveCount(0);
});

test('L-15 L-26 assign a meaning, filter, pin, reopen and export without exposing a query', async ({
  library,
  article,
}) => {
  for (const [index, color] of ['moss', 'ochre'].entries()) {
    await article.locator('p').nth(index).selectText();
    await article.getByRole('toolbar').getByRole('button', { name: colorName(color), exact: true }).click();
    await expect
      .poll(() => article.evaluate((key) => CSS.highlights.get('gari-' + key)?.size, color))
      .toBe(1);
  }
  await library.reload();
  await expect(library.locator('article')).toHaveCount(2);
  await openSettings(library,'Highlights & notes');
  await library.getByText('Color key', { exact: true }).click();
  await library.getByLabel('Meaning for Green').fill('Evidence');
  await library.getByRole('button', { name: 'Save key' }).click();
  await expect(library.getByText('Key saved', { exact: true })).toBeVisible();
  await back(library);
  await article.keyboard.press('Alt+s');
  const frame = (await panelFor(article));
  await expect(frame.getByLabel('Color key')).toContainText('Evidence');
  const input = library.getByRole('searchbox');
  await input.fill('col');
  await library.getByRole('button', { name: 'color:', exact: true }).click();
  await input.fill('color:ev');
  await library.getByRole('button', { name: 'color:Evidence', exact: true }).click();
  await expect(library.locator('article')).toHaveCount(1);
  await expect(library.locator('article blockquote')).toContainText('deep shade');
  await library.getByRole('button', { name: 'Pin search', exact: true }).click();
  const saved = library.getByRole('complementary', { name: 'Pinned searches' });
  await expect(saved).toBeVisible();
  await library.reload();
  await expect(saved).toBeVisible();
  await saved.getByRole('button', { name: 'color:Evidence', exact: true }).click();
  await expect(input).toHaveValue('color:Evidence');
  await expect(library.locator('article')).toHaveCount(1);
  expect(library.url()).not.toContain('Evidence');
  await saved.getByRole('button', { name: 'Unpin color:Evidence' }).click();
  await expect(saved).toHaveCount(0);
  await openSettings(library,'Import & export');
  await library.getByLabel('Export format').selectOption('html');
  const ready = library.waitForEvent('download');
  await library.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await (await ready).path();
  expect(await readFile(file, 'utf8')).toContain('Evidence');
});

test('L-27 combined queries render the correct match within 50 ms on 10,000 indexed records', async ({
  library,
}) => {
  await expect(library.getByText('No annotations', { exact: true })).toBeVisible();
  const records: Annotation[] = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i),
    title: 'Passage ' + i,
    url: 'https://notes.example.org/' + i,
    note: 'Forest study specimen' + i,
    tags: i % 2 ? ['ai'] : ['ai', 'draft'],
    color: i % 2 ? 'moss' : 'clay',
    created: '2026-06-01',
    later: i % 2 === 1,
    anchor: {
      quote: { type: 'TextQuoteSelector', exact: 'An exact phrase in context', prefix: '', suffix: '' },
      position: { type: 'TextPositionSelector', start: 0, end: 26 },
    },
  }));
  await writeRows(library, records);
  await library.reload();
  await expect(library.getByText('10,000 annotations', { exact: true })).toBeVisible({ timeout: 30000 });
  await library.getByRole('searchbox').fill('specimen9001');
  await expect(library.getByRole('article')).toContainText('Passage 9001');
  for (const [query, expected] of [
    [
      'tag:ai -tag:draft color:moss after:2026-01-01 "exact phrase" specimen7033 OR tag:unseen',
      'Passage 7033',
    ],
    ['domain:example.org note:specimen8839 is:later -color:clay', 'Passage 8839'],
    ['title:9444 tag:draft before:2026-12-09 source:web -is:later', 'Passage 9444'],
  ] as const) {
    const ms = await library.evaluate(
      async ([query, title]) => {
        const input = document.querySelector<HTMLInputElement>('input[type=search]')!;
        const start = performance.now();
        return await new Promise<number>((resolve, reject) => {
          const observer = new MutationObserver(() => {
            const articles = document.querySelectorAll('article');
            if (articles.length === 1 && articles[0]!.textContent?.includes(title)) {
              observer.disconnect();
              clearTimeout(timer);
              resolve(performance.now() - start);
            }
          });
          const timer = setTimeout(() => {
            observer.disconnect();
            reject(Error('Missing combined result'));
          }, 2000);
          observer.observe(document.body, { childList: true, characterData: true, subtree: true });
          input.value = query;
          input.dispatchEvent(new InputEvent('input', { bubbles: true }));
        });
      },
      [query, expected] as const,
    );
    console.log('Combined query to rendered match', ms, 'ms');
    expect(ms).toBeLessThan(50);
  }
});
