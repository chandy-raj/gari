// SPDX-License-Identifier: AGPL-3.0-or-later
import { it, expect } from 'vitest';
import { reorganize, formatOutline, bibliography, type OutlineItem } from '../lib/outline-format';
const rows: OutlineItem[] = [
  { id: '1', kind: 'heading', depth: 0, text: 'A <topic>' },
  { id: '2', kind: 'text', depth: 1, text: 'Nested' },
  { id: '3', kind: 'text', depth: 0, text: 'Second' },
];

it('moves branches without breaking parent-child relationships', () => {
  const moved = reorganize(rows, 0, 'down');
  expect(moved.map((r) => r.id)).toEqual(['3', '1', '2']);
  expect(reorganize(moved, 1, 'in').map((r) => r.depth)).toEqual([0, 1, 2]);
  expect(reorganize(rows, 1, 'out').map((r) => r.depth)).toEqual([0, 0, 0]);
  expect(reorganize(rows, 0, 'remove').map((r) => r.id)).toEqual(['3']);
  expect(rows.map((r) => r.depth)).toEqual([0, 1, 0]);
});
it('renders nested HTML as a list and escapes imported text', () => {
  const output = formatOutline('Title', rows, 'html');
  expect(output).toContain('&lt;topic&gt;');
  expect(output).toMatch(/<ol><li>.*<ol><li>Nested<\/li><\/ol><\/li>/);
});
it('combines notes by source and uses undated citation fallbacks', () => {
  const source = { url: 'https://example.org', title: 'Example', author: 'Robin Smith', note: 'A' };
  expect(bibliography([source, { ...source, note: 'B' }], 'APA')).toBe(
    'Smith, R. (n.d.). Example. https://example.org\n    A\n    B',
  );
});
