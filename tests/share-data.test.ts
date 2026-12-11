// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { test, expect } from 'vitest';
import { db } from '../lib/db';
import { eligible, project, blank, checked, standalone, drafts, type Selection } from '../lib/share-data';
import type { Annotation } from '../lib/model';
const row: Annotation = {
  id: 'one',
  url: 'https://example.test/a?token=secret#hidden',
  title: 'Source title',
  note: 'Private note',
  tags: ['hidden-tag'],
  image: 'data:image/png;base64,YWJj',
  color: 'ochre',
  created: '2026',
  snapshot: 'Private snapshot',
  description: 'Private description',
  anchor: {
    position: { type: 'TextPositionSelector', start: 0, end: 5 },
    quote: { type: 'TextQuoteSelector', exact: 'Grass', prefix: 'hidden context', suffix: 'from article' },
  },
};
test('all sharing destinations start from the same highlight-only projection', () => {
  const items = project([row], blank, { ochre: 'hidden legend' });
  expect(items).toHaveLength(1);
  const html = standalone(items);
  for (const data of [JSON.stringify(items), html, JSON.stringify(drafts(items))]) {
    expect(data).toContain('Grass');
    expect(data).not.toMatch(/Private|Source title|hidden|example\.test|YWJj|secret|from article/);
  }
  expect(drafts(items).LinkedIn).toBeUndefined();
  const extended = project([row], { ...blank, source: true, notes: true, images: true }, {});
  expect(standalone(extended)).not.toMatch(/hidden|Private snapshot|Private description|secret/);
  expect(standalone(extended)).toContain('data:image/png;base64,YWJj');
  expect(decodeURIComponent(drafts(extended).Email!)).toContain('Private note');
});
test('always-private descendants, conflicts, arbitrary image URLs and unrelated keys cannot ride along', () => {
  const hidden = { ...row, private: true };
  const reply = { ...row, id: 'two', parentId: 'one' };
  const conflict = { ...row, id: 'three', conflictOf: 'two' };
  expect(eligible([hidden, reply, conflict])).toEqual([]);
  const all: Selection = {
    source: true,
    notes: true,
    stickies: false,
    images: true,
    legend: true,
    page: true,
  };
  const pinned = { ...row, pin: 7, image: 'https://attacker.invalid/canary' };
  const out = project([pinned], all, { ochre: 'Key entry', moss: 'Private meaning' });
  expect(JSON.stringify(out)).not.toMatch(/attacker|Private note|Private meaning/);
  expect(JSON.stringify(out)).toMatch(/Key entry/);
  expect(project([pinned], { ...all, notes: false, stickies: true }, {}).at(0)?.note).toBe(row.note);
  expect(standalone(project([{ ...row, note: '<img onerror=bad>' }], all, {}))).toContain(
    '&lt;img onerror=bad&gt;',
  );
});
test('confirmation rejects privacy changes and never expands the preview on stale data', async () => {
  await db.annotations.put(row);
  const preview = project([row], blank, {});
  await checked([row], blank, {}, preview);
  await db.annotations.update(row.id, { private: true });
  await expect(checked([row], blank, {}, preview)).rejects.toThrow(/changed/i);
});
