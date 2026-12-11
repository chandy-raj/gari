// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { it, expect } from 'vitest';
import { db } from '../lib/db';
import { backup, restoreBackup, localDay } from '../lib/backup';
it('keeps three daily checkpoints and recovers deleted records without overwriting later edits', async () => {
  await db.annotations.add({
    id: 'a',
    title: 'Before',
    url: 'https://example.org/',
    note: 'First',
    tags: [],
    color: 'moss',
    created: '2026-01-01',
  });
  await db.annotations.add({
    id: 'b',
    title: 'Before',
    url: 'https://example.org/b',
    note: 'Second',
    watch: true,
    shared: true,
    tags: [],
    color: 'moss',
    created: '2026-01-01',
  });
  for (let day = 1; day < 6; day++) await backup('2026-01-0' + day);
  await db.annotations.update('a', { note: 'Edited' });
  await db.annotations.delete('b');
  await backup('2026-01-05');
  expect(await db.backups.count()).toBe(3);
  expect(await restoreBackup('2026-01-05')).toBe(1);
  expect((await db.annotations.get('a'))?.note).toBe('Edited');
  expect((await db.annotations.get('b'))?.note).toBe('Second');
  expect((await db.annotations.get('b'))?.watch).toBeUndefined();
  expect((await db.annotations.get('b'))?.shared).toBeUndefined();
  expect(await restoreBackup('2026-01-05')).toBe(0);
});

it('uses the local calendar day at either edge of midnight', () => {
  expect(localDay(new Date(2026, 0, 2, 0, 1))).toBe('2026-01-02');
  expect(localDay(new Date(2026, 0, 2, 23, 59))).toBe('2026-01-02');
});
