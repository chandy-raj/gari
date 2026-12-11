// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { db } from '../lib/db';
import { generateSecret, reconcile } from '../lib/sync';
import { folderCipher } from '../lib/folder-packet';
import { openFolder } from '../lib/folder-sync';
import type { Annotation } from '../lib/model';

const row: Annotation = {
  id: 'a',
  title: 'Book',
  url: 'https://example.test/a',
  color: 'moss',
  tags: [],
  note: 'private passage',
  created: '2026-01-01',
  snapshot: 'Local offline copy',
};
// Only the OS file handles are replaced. The vault, packet encryption, journal and Yjs merge are real.
function handles() {
  const files = new Map<string, Uint8Array>();
  const denied = new DOMException('Access denied', 'NotAllowedError');
  const state = {
    denied: false,
    failWrite: false,
    lostClose: false,
    denyCleanup: false,
    writes: 0,
    aborts: 0,
    listed: async () => {},
    closed: async () => {},
  };
  function file(name: string) {
    return {
      kind: 'file',
      getFile: async () => new Blob([files.get(name)!.slice()]),
      createWritable: async () => {
        let pending = new Uint8Array();
        return {
          write: async (bytes: Uint8Array) => {
            state.writes++;
            if (state.failWrite) throw denied;
            pending = bytes.slice();
          },
          abort: async () => {
            state.aborts++;
          },
          close: async () => {
            files.set(name, pending);
            await state.closed();
            if (state.lostClose) throw Error('Closed before receipt');
          },
        };
      },
    };
  }
  const folder = {
    async *entries() {
      for (const name of files.keys()) yield [name, file(name)];
      await state.listed();
    },
    getFileHandle: async (name: string) => {
      if (!files.has(name)) files.set(name, new Uint8Array());
      return file(name);
    },
    removeEntry: async (name: string) => {
      if (state.denyCleanup) throw denied;
      files.delete(name);
    },
  };
  const root = {
    getDirectoryHandle: vi.fn(async () => {
      if (state.denied) throw denied;
      return folder;
    }),
  };
  return { root: root as unknown as FileSystemDirectoryHandle, files, state };
}
beforeEach(async () => {
  await db.annotations.clear();
  await db.syncState.clear();
});
afterEach(() => vi.unstubAllGlobals());
it('surfaces permission denial and refuses empty joins, non-library files, occupied creates and incorrect folder keys', async () => {
  const { root, files, state } = handles();
  const key = generateSecret();
  vi.stubGlobal('navigator', {});
  const client = await openFolder(root, key, false);
  state.denied = true;
  await expect(client.sync()).rejects.toMatchObject({ name: 'NotAllowedError' });
  state.denied = false;
  await expect(client.sync()).rejects.toThrow(/missing/);
  files.set('notes.txt', new Uint8Array());
  await expect(client.sync()).rejects.toThrow(/damaged/);
  files.clear();
  files.set('.DS_Store', new Uint8Array());
  const created = await openFolder(root, key, true);
  expect(await created.sync()).toEqual({ count: 0, changed: false });
  await db.syncState.clear();
  await expect((await openFolder(root, key, true)).sync()).rejects.toThrow(/Join folder/);
  await expect((await openFolder(root, generateSecret(), false)).sync()).rejects.toThrow(/damaged/);
  expect(await db.syncState.count()).toBe(0);
  expect(state.writes).toBe(1);
});
it.each(['failWrite', 'lostClose'] as const)(
  'retains and recovers the exact authenticated packet after %s and restart',
  async (fault) => {
    const { root, files, state } = handles();
    const key = generateSecret();
    const first = await openFolder(root, key, true);
    await db.annotations.put(row);
    state[fault] = true;
    await expect(first.sync()).rejects.toThrow(/Changes are saved/);
    expect(state.aborts).toBe(1);
    expect(files.size).toBe(fault === 'failWrite' ? 0 : 1);
    const [journal] = await db.syncState.toArray();
    const packet = journal!.pending[0]!;
    expect(new TextDecoder().decode(packet)).not.toContain(row.note);
    first.close();
    state[fault] = false;
    vi.resetModules();
    const restarted = await (await import('../lib/folder-sync')).openFolder(root, key, false);
    expect(await restarted.sync()).toEqual({ count: 1, changed: false });
    expect([...files.values()]).toEqual([packet]);
    expect(state.writes).toBe(fault === 'failWrite' ? 2 : 1);
    expect((await db.syncState.toArray())[0]!.pending).toEqual([]);
    await restarted.sync();
    expect(files.size).toBe(1);
    restarted.close();
    await expect(restarted.sync()).rejects.toThrow(/damaged/);
  },
);
it('merges local and remote edits, applies a remote deletion, preserves local attachments and detects lost parents and rollback', async () => {
  const { root, files } = handles();
  const key = generateSecret();
  const cipher = await folderCipher(key);
  const client = await openFolder(root, key, true);
  await db.annotations.bulkPut([row, { ...row, id: 'b' }]);
  await client.sync();
  const [name, packet] = [...files.entries()][0]!;
  const base = (await cipher.open(name, packet)).delta;
  const remote = reconcile(base, [{ ...row, note: 'Peer edit' }], []).patch!;
  const child = cipher.seal([name], remote);
  const childName = await cipher.filename(child);
  files.set(childName, child);
  await db.annotations.update(row.id, { tags: ['mine'] });
  expect(await client.sync()).toEqual({ count: 1, changed: true });
  expect(await db.annotations.get(row.id)).toMatchObject({
    note: 'Peer edit',
    tags: ['mine'],
    snapshot: row.snapshot,
  });
  expect(await db.annotations.get('b')).toBeUndefined();
  expect(files.size).toBe(3);
  files.delete(name);
  await expect(client.sync()).rejects.toThrow(/missing/);
  await db.syncState.clear();
  await expect((await openFolder(root, key, false)).sync()).rejects.toThrow(/missing/);
  expect((await db.annotations.get('a'))?.note).toBe('Peer edit');
});
it('rejects concurrent journal changes before committing a merge and after publication', async () => {
  const { root, state } = handles();
  const key = generateSecret();
  const session = await openFolder(root, key, true);
  await session.sync();
  const race = async () => {
    const prior = (await db.syncState.toArray())[0]!;
    await db.syncState.update(prior.id, { revision: 123 } as Partial<typeof prior>);
  };
  state.listed = race;
  await expect(session.sync()).rejects.toThrow(/Another tab/);
  state.listed = async () => {};
  await db.annotations.put(row);
  state.closed = race;
  await expect(session.sync()).rejects.toThrow(/Another tab/);
  expect((await db.syncState.toArray())[0]?.pending).toHaveLength(1);
});
it('keeps the encrypted journal when denied cleanup leaves an empty file and resumes after restoring the folder', async () => {
  const { root, files, state } = handles();
  const key = generateSecret();
  const request = vi.fn(async (_name: string, task: () => Promise<unknown>) => task());
  vi.stubGlobal('navigator', { locks: { request } });
  const folder = await openFolder(root, key, true);
  await db.annotations.put(row);
  state.failWrite = state.denyCleanup = true;
  await expect(folder.sync()).rejects.toThrow(/Changes are saved/);
  const packet = (await db.syncState.toArray())[0]!.pending[0]!;
  const [name, empty] = [...files.entries()][0]!;
  expect(empty.byteLength).toBe(0);
  expect(request.mock.calls[0]![0]).toMatch(/^gari:folder:[a-f0-9]{64}$/);
  state.failWrite = state.denyCleanup = false;
  // A different empty file must still block the exchange.
  const unrelated = name.replace(/[a-f0-9]{64}/, '0'.repeat(64));
  expect(unrelated).not.toBe(name);
  files.set(unrelated,empty);
  await expect(folder.sync()).rejects.toThrow(/damaged/);
  expect((await db.syncState.toArray())[0]!.pending[0]).toEqual(packet);
  files.delete(unrelated);
  // The exact placeholder is repaired from the journal without manual deletion.
  expect(await folder.sync()).toEqual({ changed: false, count: 1 });
  expect((await db.syncState.toArray())[0]!.pending).toEqual([]);
  expect(files.get(name)).toEqual(packet);
  expect(state.writes).toBe(2);
});
