// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { annotatedPages, emptyFilters, linkAddress, matchesFilters } from '../lib/library-view';
import type { Annotation } from '../lib/model';

const row: Annotation = {
  id: 'one',
  url: 'https://sample.example.org/page',
  title: 'Field notes',
  tags: ['leaf', 'fern'],
  color: 'moss',
  created: '2026-05-01',
  note: 'Private text',
  collection: 'Reading/Article',
  private: true,
};
it('adds bare domains as HTTPS, preserves meaningful queries and removes credentials and tracking', () => {
  expect(linkAddress('   example.org/article?utm_source=test&chapter=2#intro ')).toBe(
    'https://example.org/article?chapter=2',
  );
  expect(linkAddress('http://example.org')).toBe('http://example.org/');
  for (const unsafe of [
    '',
    '//remote.example.org',
    'javascript:alert(1)',
    'file:///etc/test',
    'https://user:pass@example.org',
    'two words',
    'data:text/plain,secret',
    'https://',
  ])
    expect(() => linkAddress(unsafe)).toThrow();
});
it('groups a page once, retaining route boundaries, latest date and all marks, excluding plain bookmarks', () => {
  const pages = annotatedPages([
    row,
    { ...row, id: 'two', url: row.url + '?utm_source=ref#heading', updated: '2026-07-10' },
    { ...row, id: 'three', url: row.url + '#/chapter' },
    { ...row, id: 'link', note: '' },
  ]);
  expect(pages.map((page) => [page.url, page.last, page.marks.length])).toEqual([
    [row.url, '2026-07-10', 2],
    [row.url + '#/chapter', '2026-05-01', 1],
  ]);
});
it('intersects dates, exact domains, collection paths, colors, flags and AND/OR tags', () => {
  const combined = {
    tags: ['leaf', 'fern'],
    every: true,
    criteria: {
      date: '2026-05-01',
      color: 'moss',
      collection: 'Reading',
      domain: 'sample.example.org',
      status: 'private',
    },
  };
  expect(matchesFilters(row, combined)).toBe(true);
  expect(matchesFilters(row, { ...combined, tags: ['leaf', 'other'] })).toBe(false);
  expect(matchesFilters(row, { ...combined, tags: ['leaf', 'other'], every: false })).toBe(true);
  for (const criteria of [
    { date: '2026-05-02' },
    { before: '2026-05-01' },
    { after: '2026-05-01' },
    { domain: 'example.org' },
    { collection: 'Read' },
    { color: 'clay' },
    { status: 'later' },
  ])
    expect(matchesFilters(row, { ...emptyFilters(), criteria })).toBe(false);
});
