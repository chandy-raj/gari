// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { db, deleteSetting } from '../lib/db';
import type { Annotation } from '../lib/model';
import {
  checkedText,
  inspectWatches,
  resolveChange,
  watchDigest,
  watchPermission,
  diffText,
} from '../lib/watch';
const old = 'Field notes\nMoss holds water near the roots.\nVisit again.';
const updated = 'Field notes\nMoss stores water near the roots.\nVisit again.';
const html =
  '<!doctype html><main><h1>Field notes</h1><p>Moss stores water near the roots.</p><p>Visit again.</p></main>';
const sample: Annotation = {
  id: 'one',
  title: 'Forest',
  url: 'https://example.org/field',
  color: 'fjord',
  tags: ['botany'],
  created: '2026-01-01',
  note: 'Original note',
  watch: true,
  snapshot: old,
  anchor: {
    quote: { type: 'TextQuoteSelector', exact: 'Moss holds water', prefix: 'Field notes', suffix: ' near' },
    position: { type: 'TextPositionSelector', start: 12, end: 28 },
  },
};
const fixture = () => new Response(html, { headers: { 'content-type': 'text/html;charset=utf-8' } });
const allowed = async () => true;
beforeEach(async () => {
  await db.annotations.clear();
  await deleteSetting('watch:digest');
  await deleteSetting('watch:kept');
});
it('inert extraction drops forms, hidden content, executable markup and unrelated navigation', () => {
  expect(
    checkedText(
      '<body><nav>Do not save</nav><main><p>One &amp; two</p><form><span>PIN</span><input value="secret"></form><p hidden>Hidden</p><aside style="display: none">Hidden</aside><script>Tracker</script><img src="https://invalid.example/pixel"><p>Visible</p></main>',
    ),
  ).toBe('One & two\nVisible');
  expect(diffText(old, updated)).toMatchObject({ removed: 'holds', added: 'stores' });
});
it('L-29 checks only selected eligible URLs without cookies, flags changed highlights, reanchors and preserves note edits', async () => {
  await db.annotations.bulkPut([
    sample,
    { ...sample, id: 'second', watch: false },
    { ...sample, id: 'private', private: true },
    { ...sample, id: 'other', url: 'https://never.example/', watch: false },
  ]);
  const get = vi.fn(async () => fixture());
  await inspectWatches(false, allowed, get);
  expect(get).not.toHaveBeenCalled();
  await inspectWatches(true, async () => false, get);
  expect(get).not.toHaveBeenCalled();
  await inspectWatches(true, allowed, get);
  expect(get).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledWith(
    sample.url,
    expect.objectContaining({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
    }),
  );
  const digest = await watchDigest();
  expect(digest.changes.map((c) => c.id).sort()).toEqual(['one', 'second']);
  const change = digest.changes.find((item) => item.id === 'one')!;
  expect(change).toMatchObject({
    missing: true,
    suggestion: 'Moss stores water',
    diff: { removed: 'holds', added: 'stores' },
  });
  await db.annotations.update(sample.id, { note: 'Edited after review' });
  await resolveChange(change, 'reanchor');
  expect(await db.annotations.get('one')).toMatchObject({
    snapshot: updated,
    note: 'Edited after review',
    anchor: { quote: { exact: 'Moss stores water' } },
    orphaned: false,
  });
  const other = digest.changes.find((item) => item.id === 'second')!;
  await resolveChange(other, 'keep');
  expect((await db.annotations.get('second'))?.snapshot).toBe(old);
  await inspectWatches(true, allowed, get);
  expect((await watchDigest()).changes).toEqual([]);
});
it('rejects stale/ambiguous replacements and removes private rows from an existing digest', async () => {
  await db.annotations.put(sample);
  await inspectWatches(true, allowed, async () => fixture());
  const change = (await watchDigest()).changes[0]!;
  await expect(resolveChange(change, 'reanchor', 'e')).rejects.toThrow(/unique/i);
  await expect(resolveChange(change, 'reanchor', 'not on this page')).rejects.toThrow(/unique/i);
  await db.annotations.update(sample.id, { private: true });
  expect((await watchDigest()).changes).toEqual([]);
  await expect(resolveChange(change, 'reanchor')).rejects.toThrow();
  expect((await db.annotations.get(sample.id))?.snapshot).toBe(old);
});
it('never checks private addresses, non-HTTPS, query-bearing pages or special API hosts, and reports broken links', async () => {
  for (const url of [
    'http://127.0.0.1/',
    'https://localhost/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://intranet.local/',
    'https://example.org/?session=private',
    'https://x:y@example.org/',
    'https://api.github.com/repos/x/y',
    'https://readwise.io/api/v2/',
  ])
    expect(watchPermission(url)).toBeUndefined();
  expect(watchPermission(sample.url)).toBe('https://example.org/*');
  await db.annotations.put(sample);
  await inspectWatches(true, allowed, async () => new Response(null, { status: 410 }));
  expect((await watchDigest()).broken).toEqual([{ url: sample.url, status: 410 }]);
});
