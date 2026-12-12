// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { makeIndex, type Annotation } from '../lib/model';
import { suggestions } from '../lib/query';
import { exportLibrary, readingCopy } from '../lib/migration-exports';

const key = { moss: 'Evidence', ochre: 'Main idea', '★': 'Important' };
const row: Annotation = {
  id: 'a',
  title: 'Field study',
  url: 'https://notes.example.org/botany',
  tags: ['AI', 'plants'],
  note: 'Wet soil',
  created: '2026-02-01T10:30:00Z',
  color: 'moss',
  collection: 'Science',
  collections: ['Science', 'My garden'],
  author: 'M. Lopez',
  book: 'Moss guide',
  anchor: {
    quote: { type: 'TextQuoteSelector', exact: 'An exact phrase with leaves', prefix: '', suffix: '' },
    position: { type: 'TextPositionSelector', start: 0, end: 27 },
  },
  mark: 'underline',
  unread: true,
  private: true,
  reflection: 'Surprising finding',
  snapshot: 'An offline copy of field notes.',
};
const rows: Annotation[] = [
  row,
  {
    ...row,
    id: 'b',
    title: 'Another',
    tags: ['draft'],
    note: '',
    anchor: undefined,
    mark: 'symbol',
    symbol: '★',
    color: 'ochre',
    url: 'https://example.net/test.pdf',
    author: 'Smith',
    book: 'Book II',
    collection: 'Desk',
    collections: [],
    created: '2025-09-01',
    later: true,
    unread: false,
    private: false,
    source: 'PDF',
    shared: true,
    orphaned: true,
    reflection: '',
  },
];
it('L-26 applies each filter, exact phrases, exclusions and OR as a union of intersections', () => {
  const find = makeIndex(rows, key);
  const cases: Record<string, string[]> = {
    'tag:ai': ['a'],
    'title:field': ['a'],
    'url:botany': ['a'],
    'domain:example.org': ['a'],
    'domain:ample.org': [],
    'note:"wet soil"': ['a'],
    'text:"exact phrase"': ['a'],
    'text:"exact leaves"': [],
    'color:moss': ['a'],
    'color:evidence': ['a'],
    'color:"main idea"': ['b'],
    'mark:underline': ['a'],
    'mark:symbol': ['b'],
    'mark:important': ['b'],
    'mark:★': ['b'],
    'collection:"my garden"': ['a'],
    'collection:desk': ['b'],
    'source:web': ['a'],
    'source:pdf': ['b'],
    'is:private': ['a'],
    'is:orphaned': ['b'],
    'is:later': ['b'],
    'is:shared': ['b'],
    'is:unread': ['a'],
    'after:2026-01-01': ['a'],
    'before:2026-01-01': ['b'],
    'before:2025-09-01': [],
    'after:2026-02-01': [],
    'before:2025-02-30': [],
    'after:INVALID': [],
    'is:missing': [],
    'tag:ai -tag:plants': [],
    '"exact phrase"': ['a'],
    '"exact with"': [],
    '-tag:ai': ['b'],
    '-note:"wet soil"': ['b'],
    'tag:ai -tag:draft color:evidence after:2026-01-01 "exact phrase" OR is:later': ['a', 'b'],
    'tag:ai -tag:draft color:evidence after:2026-01-01 "exact phrase" OR note:x': ['a'],
    'wet pla -tag:draft': ['a'],
    'author:lopez book:guide': ['a'],
    surpri: ['a'],
    '-is:shared -is:unread': [],
    'tag:ai "offline copy"': ['a'],
    'tag:draft offli': ['b'],
    'tag:ai OR tag:ai': ['a'],
    'color:evidence OR is:shared -tag:draft': ['a'],
  };
  for (const [query, expected] of Object.entries(cases))
    expect(
      find(query).map((v) => v.id),
      query,
    ).toEqual(expected);
});
it('L-26 completes filter names and values without discarding prior terms or exclusions', () => {
  expect(suggestions('tag:ai co', rows, key)).toContain('tag:ai color:');
  expect(suggestions('field -ta', rows, key)).toContain('field -tag:');
  expect(suggestions('tag:ai color:ev', rows, key)).toContain('tag:ai color:Evidence');
  expect(suggestions('collection:"my g', rows, key)).toContain('collection:"My garden"');
  expect(suggestions('is:un', rows, key)).toContain('is:unread');
  expect(suggestions('mark:im', rows, key)).toContain('mark:Important');
});
it('L-15 includes the color and symbol keys in every export and only used meanings on a shared page', () => {
  for (const format of ['csv', 'md', 'html', 'json'] as const) {
    const text = exportLibrary(rows, format, key);
    expect(text).toContain('Evidence');
    expect(text).toContain('Important');
  }
  const page = readingCopy([row], false, { ...key, moss: 'Evidence <img src=x>' });
  expect(page).toContain('Evidence &lt;img src=x&gt;');
  expect(page).not.toContain('Main idea');
  expect(page).not.toContain('Important');
});
it('L-27 runs combined queries on 10,000 indexed records in under 50 ms each', () => {
  const many = Array.from({ length: 10000 }, (_, n) => ({
    ...rows[n % 2]!,
    id: String(n),
    title: 'Study ' + n,
  }));
  const search = makeIndex(many, key);
  const times = [];
  for (const [query, total] of [
    ['tag:ai -tag:draft color:evidence after:2026-01-01 "exact phrase" OR is:shared', 10000],
    ['tag:ai color:evidence study -is:later', 5000],
    ['is:private -text:leaves OR mark:box', 0],
    ['title:9997 source:pdf', 1],
  ] as const) {
    const start = performance.now();
    const results = search(query);
    const elapsed = performance.now() - start;
    times.push(elapsed);
    expect(results.length).toBe(total);
    expect(elapsed, query).toBeLessThan(50);
  }
  console.log('Combined searches in ms', times);
});
