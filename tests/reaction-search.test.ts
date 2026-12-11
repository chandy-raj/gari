// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { makeIndex } from '../lib/model';
import { builtInReaction, isReaction, markTitle, reactionNames } from '../lib/marks';
import { emptyFilters, filterLabel, markFilters, matchesFilters } from '../lib/library-view';
import { suggestions } from '../lib/query';
import { makeRow, validateBackup } from '../lib/migration-common';
import { exportLibrary, parseImport } from '../lib/migration';
import { readingCopy } from '../lib/migration-exports';
import { blank, project } from '../lib/share-data';

const base = makeRow({
  id: 'a',
  url: 'https://example.org/canopy',
  title: 'Forest',
  quote: 'A patch of moss',
  note: 'A field observation',
  color: 'moss',
  tags: ['plants'],
});
const row = { ...base, reactions: ['important', 'agree'] };

it('recognizes only exact legacy reaction pairs and preserves custom meanings', () => {
  const legacy = { ...base, mark: 'symbol' as const, symbol: '⭐', meaning: 'important' };
  expect(builtInReaction(legacy)).toBe('important');
  expect(builtInReaction({ ...legacy, meaning: 'Critical reading' })).toBeUndefined();
  expect(builtInReaction({ ...legacy, symbol: '✿' })).toBeUndefined();
  expect(builtInReaction({ ...legacy, mark: 'highlight' })).toBeUndefined();
  expect(reactionNames(legacy)).toEqual([]);
  expect(isReaction('constructor')).toBe(false);
  expect(isReaction('Agree')).toBe(false);
  expect(isReaction('agree')).toBe(true);
  expect(reactionNames({ ...row, reactions: ['agree', 'agree', 'other', 'important'] })).toEqual(['agree', 'important']);
  expect(validateBackup({ ...row, reactions: ['agree', 'agree'] }).reactions).toEqual(['agree']);
  expect(() => validateBackup({ ...row, reactions: ['other'] })).toThrow('Invalid reactions');
  expect(() => validateBackup({ ...row, reactions: 'agree' })).toThrow('Invalid reactions');
});

it('finds individual and combined reactions by emoji, name, labels and graphical filters', () => {
  const find = makeIndex([row, { ...base, id: 'b' }], { '👍': 'endorsement' });
  for (const query of [
    'agree', '⭐', '⭐️', '👍', '👍 forest', '⭐👍', 'important agree', 'mark:important',
    'mark:⭐ mark:agree', 'mark:👍', 'mark:symbol', 'endorsement', 'mark:endorsement',
  ]) expect(find(query), query).toEqual([row]);
  expect(find('mark:highlight')).toHaveLength(2);
  expect(find('mark:disagree')).toHaveLength(0);
  expect(find('forest -👍').map(item => item.id)).toEqual(['b']);
  expect(suggestions('mark:im', [row], {})).toContain('mark:important');
  for (const value of ['highlight', 'symbol', 'important', 'agree']) {
    expect(markFilters(row)).toContain(value);
    expect(matchesFilters(row, { ...emptyFilters(), criteria: { mark: value } })).toBe(true);
  }
  expect(filterLabel('mark', 'important')).toBe('⭐ important');
  expect(matchesFilters(row, { ...emptyFilters(), criteria: { mark: 'disagree' } })).toBe(false);
});

it.each(['md', 'html', 'csv', 'json'] as const)('keeps all reactions in one %s export and restore', format => {
  const file = exportLibrary([row], format);
  const parsed = parseImport('example.' + format, file);
  expect(parsed.issues).toEqual([]);
  expect(parsed.rows).toEqual([row]);
  if (format === 'md' || format === 'html') expect(file).toContain('⭐ important · 👍 agree');
  if (format === 'csv') expect(file).toContain('important');
});

it('keeps unrelated legend labels and reaction metadata out of default shares', () => {
  const key = { '👍': 'Personal finding', '👎': 'Other project' };
  const local = readingCopy([row], false, key);
  expect(markTitle(row)).toBe('⭐ important · 👍 agree');
  expect(local).toContain('Personal finding');
  expect(local).not.toContain('Other project');
  expect(JSON.stringify(project([row], blank, key))).not.toMatch(/Personal finding|Other project|important|agree|👍|⭐/);
});
