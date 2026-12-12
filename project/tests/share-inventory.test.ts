// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import {
  blank,
  checked,
  drafts,
  history,
  project,
  receipt,
  sharedIds,
  standalone,
  sourceTitle,
} from '../lib/share-data';
import type { Annotation } from '../lib/model';
const page: Annotation = {
  id: 'one',
  url: 'https://sample.invalid/page?personal=1',
  note: 'Private',
  title: 'Sample',
  created: '2026-12-09',
  tags: [],
  color: 'fjord',
};

it('keeps active share receipts separate across accounts and origins and excludes expired links', async () => {
  const events = new EventTarget();
  vi.stubGlobal('window', events);
  const changed = vi.fn();
  events.addEventListener('gari:shared', changed);
  const first = { server: 'https://one.invalid', owner: 'one', id: 'abc', ids: ['one'], expires: '' };
  const byOwner = { ...first, owner: 'two', ids: ['two'] };
  const byServer = { ...first, server: 'https://two.invalid', ids: ['three'], expires: '2099-12-09' };
  try {
    expect(await history()).toEqual([]);
    await receipt(first);
    await receipt(byOwner);
    await receipt(byServer);
    await receipt({ ...first, expires: '1999-12-09' });
    expect(await history()).toHaveLength(3);
    expect(await sharedIds()).toEqual(new Set(['two', 'three']));
    await receipt(byServer, true);
    await receipt(first, true);
    expect(await history()).toEqual([byOwner]);
    expect(changed).toHaveBeenCalledTimes(6);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('scrubs embedded URLs and does not project unselected private fields from a page-only selection', async () => {
  expect(sourceTitle('See https://example.org/p?email=test#private and http://%')).toBe(
    'See https://example.org/p and ',
  );
  expect(project([page], blank, {})).toEqual([]);
  expect(project([{ ...page, pin: 0 }], { ...blank, source: true }, {})).toEqual([]);
  const details = project(
    [{ ...page, url: 'file:///local-private', symbol: '?', title: 'A <title>' }],
    { ...blank, source: true, notes: true, page: true, legend: true },
    { '?': 'Question' },
  );
  expect(details[0]).toMatchObject({ url: '', legend: [['?', 'Question']], note: 'Private', snapshot: '' });
  expect(standalone(details)).toContain('&lt;title&gt;');
  expect(drafts(details).LinkedIn).toBeUndefined();
  expect(drafts([...details, ...details]).LinkedIn).toBeUndefined();
  const safe = project([page], { ...blank, source: true }, {});
  expect(drafts(safe).LinkedIn).toBeDefined();
  expect(JSON.stringify(drafts(safe))).not.toContain('personal');
  await expect(checked([], blank, {}, [])).rejects.toThrow(/changed/);
});
