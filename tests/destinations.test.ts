// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { execFileSync } from 'node:child_process';
import { expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import { watchPermission, inspectWatches } from '../lib/watch';
import { validateServer } from '../lib/sync';
import { accountClient } from '../lib/syncTransport';
import { supportUrl } from '../lib/support';
import { drafts, project, blank } from '../lib/share-data';
import type { Annotation } from '../lib/model';

const row: Annotation = {
  id: 'one',
  created: '2026-12-09',
  url: 'https://chosen.example.org/field',
  note: 'secret-private',
  title: 'Book',
  color: 'moss',
  tags: ['private-tag'],
  watch: true,
};
it('Partial P-14 blocks undeclared hosts, new network calls and a modified generic destination in CI', () => {
  const result = execFileSync(process.execPath, ['scripts/audit-destinations.mjs'], { encoding: 'utf8' });
  expect(result).toContain('negative controls');
});
it('separates arbitrary user-configured sync origins from the narrowly allowed support profiles', async () => {
  for (const safe of ['https://chosen.example.org/team', 'http://127.0.0.1:8090', 'http://localhost:8090']) {
    expect(validateServer(safe)).toBe(safe);
    expect(supportUrl(safe)).toBeUndefined();
  }
  for (const unsafe of [
    'https://account:token@chosen.example.org',
    'https://chosen.example.org/?session=leak',
    'http://public.example.org',
    'javascript:alert(1)',
  ]) {
    expect(() => accountClient(unsafe)).toThrow();
  }
  const client = accountClient('https://chosen.example.org/team');
  const prepared = await client.beforeSend?.('https://chosen.example.org/team/api/test', {});
  expect(prepared?.options).toMatchObject({
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
});
it('a user-chosen watch requires enablement, a current grant and a nonprivate item, then sends no saved text or credentials', async () => {
  await db.annotations.clear();
  await db.annotations.add({ ...row, private: true });
  const probe = vi.fn(async () => new Response('', { status: 404 }));
  const allowed = async () => true;
  await inspectWatches(true, allowed, probe);
  await db.annotations.update(row.id, { private: false });
  await inspectWatches(false, allowed, probe);
  await inspectWatches(true, async () => false, probe);
  expect(probe).not.toHaveBeenCalled();
  expect(watchPermission(row.url)).toBe('https://chosen.example.org/*');
  await inspectWatches(true, allowed, probe);
  expect(probe).toHaveBeenCalledTimes(1);
  expect(probe).toHaveBeenCalledWith(
    row.url,
    expect.objectContaining({
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    }),
  );
  expect(JSON.stringify(probe.mock.calls)).not.toMatch(/secret-private|private-tag|Authorization|cookie/i);
});
it('social drafts omit private descendants and send the source only when selected', () => {
  const all = Object.fromEntries(Object.keys(blank).map((key) => [key, true])) as typeof blank;
  expect(
    project(
      [
        { ...row, private: true },
        { ...row, id: 'child', parentId: row.id },
      ],
      all,
      {},
    ),
  ).toEqual([]);
  const projected = project([{ ...row, url: row.url + '?token=never' }], { ...blank, source: true }, {});
  const links = drafts(projected);
  expect(
    Object.values(links)
      .map((url) => new URL(url).hostname)
      .sort(),
  ).toEqual(['', 'bsky.app', 'mastodon.social', 'twitter.com', 'www.linkedin.com', 'www.threads.net']);
  expect(JSON.stringify(links)).not.toMatch(/never|secret-private|private-tag/);
});
