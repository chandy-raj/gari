// SPDX-License-Identifier: AGPL-3.0-or-later
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it, vi } from 'vitest';
import { createVault } from '../lib/vault';
import { pack, unpack, primary } from '../lib/vault-codec';

const password = 'An isolated test passphrase.';
const note = { id: 'sample', url: 'https://sample.invalid/', note: 'private', rank: 2 };

it('an unlocked view admits a new view, ignores stale grants and enforces lock after inactivity', async () => {
  const name = 'session-' + crypto.randomUUID();
  // Node's worker-backed BroadcastChannel rejects non-extractable CryptoKeys in this
  // runtime. Use an asynchronous same-origin channel for these unit tests. The
  // Chromium vault-lock spec exercises browser cross-tab delivery separately.
  class LocalChannel {
    static peers = new Set<LocalChannel>();
    onmessage?: (event: { data: unknown }) => void;
    constructor(readonly name: string) {
      LocalChannel.peers.add(this);
    }
    postMessage(message: unknown) {
      for (const peer of LocalChannel.peers)
        if (this !== peer && this.name === peer.name)
          setTimeout(() => {
            if (LocalChannel.peers.has(peer)) peer.onmessage?.({ data: structuredClone(message) });
          }, 0);
    }
    close() {
      LocalChannel.peers.delete(this);
    }
  }
  vi.stubGlobal('BroadcastChannel', LocalChannel);
  vi.stubGlobal('location', { origin: 'https://sample.invalid' });
  const first = createVault(name, []),
    second = createVault(name, []);
  const other = new BroadcastChannel(name + ':access-v1');
  const events: boolean[] = [];
  const stop = second.lock.onChange((value) => events.push(value));
  try {
    await first.table('annotations').add(note);
    await first.lock.unlock('');
    await first.lock.lock();
    await first.lock.disable('');
    first.lock.touch();
    await expect(first.lock.enable('short', 1)).rejects.toThrow(/12/);
    await expect(first.lock.enable(password, 4)).rejects.toThrow();
    await first.lock.enable(password, 1);
    await first.lock.unlock(password);
    await expect(first.lock.enable(password, 1)).rejects.toThrow(/already/);
    expect(await second.table('annotations').get('sample')).toEqual(note);
    expect(events).toContain(false);
    const time = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(time + 1500);
    second.lock.touch();
    second.lock.touch();
    other.postMessage(null);
    other.postMessage({ kind: 'activity', epoch: 'stale', until: time + 1e9 });
    await first.lock.lock();
    await vi.waitFor(() => expect(events.at(-1)).toBe(true));
    await expect(second.table('annotations').get(note.id)).rejects.toThrow(/locked/);
    other.postMessage({ kind: 'session', epoch: 'stale', until: time + 1e9, keys: {} });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect((await second.lock.status()).locked).toBe(true);
    await second.lock.unlock(password);
    await vi.waitFor(async () => expect((await first.lock.status()).locked).toBe(false));
    vi.mocked(Date.now).mockReturnValue(time + 100000);
    expect((await first.lock.status()).locked).toBe(true);
    second.lock.touch();
    await expect(second.table('annotations').toArray()).rejects.toThrow(/locked/);
    stop();
  } finally {
    other.close();
    second.close();
    first.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
}, 20000);

it('scopes encrypted updates, ignores missing records and rolls back bulk errors', async () => {
  const vault = createVault('bulk-' + crypto.randomUUID(), []);
  try {
    const rows = vault.table<typeof note>('annotations');
    await rows.bulkAdd([note, { ...note, id: 'other', rank: 1 }, { ...note, id: 'third', rank: 2 }]);
    expect(await rows.update('missing', { note: 'new' })).toBe(0);
    await expect(rows.update(note.id, { id: 'different' })).rejects.toThrow(/identifier/);
    expect(await rows.orderBy('rank').primaryKeys()).toEqual(['other', 'sample', 'third']);
    expect(
      await rows.toCollection().modify((row) => {
        if (row.id === 'other') return false;
        row.note = 'changed';
      }),
    ).toBe(2);
    expect(await rows.get('other')).toEqual({ ...note, id: 'other', rank: 1 });
    const seen: string[] = [];
    await rows.each((row) => {
      seen.push(row.id);
    });
    expect(seen).toEqual(['other', 'sample', 'third']);
    await expect(rows.where('note').equals('private').toArray()).rejects.toThrow(/Unsupported/);
    await expect(vault.table('outlines').where('url').equals(note.url).toArray()).rejects.toThrow(
      /Unsupported/,
    );
    expect(await rows.where('note').below(2).delete()).toBe(0);
    expect(await rows.where('rank').below(2).delete()).toBe(1);
    expect(await rows.count()).toBe(2);
    await expect(rows.bulkAdd([{ ...note, id: 'will-roll-back' }, note])).rejects.toThrow();
    expect(await rows.get('will-roll-back')).toBeUndefined();
    await rows.clear();
    expect(await rows.count()).toBe(0);
  } finally {
    vault.close();
  }
});

it('migrates matching IDs and fresh records before retiring a legacy store', async () => {
  const name = crypto.randomUUID(),
    oldName = crypto.randomUUID();
  const original = createVault(name, []);
  await original.table('annotations').add(note);
  original.close();
  const old = new Dexie(oldName);
  old.version(1).stores({ annotations: 'id,url', backups: 'day', pdfs: 'url' });
  await old.table('annotations').bulkAdd([note, { ...note, id: 'new' }]);
  await old.table('backups').add({ day: '2026-12-09', rows: [note] });
  await old.table('pdfs').add({ url: note.url, blob: new Blob(['%PDF-legacy']) });
  old.close();
  const migrated = createVault(name, [oldName]);
  try {
    expect(await migrated.table('annotations').count()).toBe(2);
    expect(await migrated.table('backups').get('2026-12-09')).toEqual({ day: '2026-12-09', rows: [note] });
    expect(await Dexie.exists(oldName)).toBe(false);
  } finally {
    migrated.close();
  }
});

it('rejects invalid binary lengths and lossy values before writing a record', async () => {
  expect(() => primary('annotations', { id: 1 })).toThrow();
  await expect(pack('settings', { list: [undefined] })).rejects.toThrow(/empty list/);
  await expect(pack('syncState', { update: [], pending: [] })).rejects.toThrow();
  const bytes = await pack('pdfs', { url: note.url, blob: new Blob(['test']) });
  expect(() => unpack('pdfs', bytes.slice(0, -1).buffer)).toThrow();
});
