// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1Host } from '../lib/v1-compat';
import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { db, deleteSetting } from '../lib/db';
import type { Annotation } from '../lib/model';
import { enableAppLock, nativeRequest, sendAnki, syncCompanion } from '../lib/companion-client';

const { native, settings, capability } = vi.hoisted(() => ({
  capability: vi.fn(),
  native: vi.fn(),
  settings: vi.fn(),
}));
vi.mock('wxt/browser', () => ({
  browser: {
    runtime: {
      sendNativeMessage: (host: string, req: { action: string }) =>
        req.action === 'capabilities' ? capability(host, req) : native(host, req),
    },
    storage: { local: { get: settings } },
  },
}));
const row: Annotation = {
  id: 'note',
  title: 'Test',
  url: 'https://example.test/',
  created: '2026-01-01',
  tags: [],
  color: 'clay',
  note: 'Original',
  snapshot: 'Local',
};
beforeEach(async () => {
  native.mockReset();
  capability
    .mockReset()
    .mockResolvedValue({ ok: true, privacyVersion: 1, cursor: 3, mirrorId: 'synthetic-mirror' });
  await deleteSetting('companionMirror');
  await db.annotations.clear();
  await db.syncState.clear();
  await db.annotations.put(row);
});
it('pages native responses, omits snapshots, and sends only changes and deletions', async () => {
  native
    .mockResolvedValueOnce({
      ok: true,
      cursor: 1,
      rows: [{ ...row, snapshot: undefined }],
      deleted: [],
      more: true,
    })
    .mockResolvedValueOnce({
      ok: true,
      cursor: 2,
      rows: [{ ...row, id: 'second' }],
      deleted: [],
      more: false,
    });
  await syncCompanion();
  expect(native.mock.calls[0]![1].rows[0]).not.toHaveProperty('snapshot');
  expect(native.mock.calls[1]![1]).toMatchObject({ rows: [], cursor: 1 });
  expect((await db.annotations.get('note'))?.snapshot).toBe('Local');
  await db.annotations.delete('second');
  native.mockResolvedValueOnce({
    ok: true,
    cursor: 3,
    rows: [],
    deleted: ['second'],
  });
  await syncCompanion();
  expect(native.mock.calls[2]![1]).toMatchObject({
    rows: [],
    deleted: ['second'],
    cursor: 2,
  });
});
it('retains edits typed during a sync and retries without advancing a failed cursor', async () => {
  native.mockImplementationOnce(async () => {
    await db.annotations.update('note', { note: 'During sync' });
    return { ok: true, cursor: 1, rows: [row], deleted: [] };
  });
  await syncCompanion();
  expect((await db.annotations.get('note'))?.note).toBe('During sync');
  native.mockResolvedValueOnce({ ok: false, error: 'Disk full' });
  await expect(syncCompanion()).rejects.toThrow('Disk full');
  native.mockResolvedValueOnce({ ok: true, cursor: 2, rows: [], deleted: [] });
  await syncCompanion();
  expect(native.mock.calls[2]![1]).toMatchObject({
    cursor: 1,
    rows: [{ note: 'During sync' }],
  });
});
it('one-click Anki uses the saved deck and note type after syncing', async () => {
  settings.mockResolvedValue({ ankiDeck: 'Biology', ankiType: 'Cloze' });
  native
    .mockResolvedValueOnce({ ok: true, cursor: 1, rows: [row], deleted: [] })
    .mockResolvedValueOnce({ ok: true, count: 1 });
  await sendAnki(row.id);
  expect(native.mock.calls[1]![1]).toEqual({
    action: 'anki',
    ids: ['note'],
    deck: 'Biology',
    noteType: 'Cloze',
  });
});

it('keeps future account fields, local media and nested credentials out of native messages', async () => {
  const secret = 'device-only-secret';
  const item = {
    ...row,
    secret,
    cover: secret,
    image: secret,
    snapshot: secret,
    anchor: {
      quote: {
        type: 'TextQuoteSelector' as const,
        exact: 'Example',
        prefix: '',
        suffix: '',
        token: secret,
      },
      position: { type: 'TextPositionSelector' as const, start: 0, end: 7 },
      cookie: secret,
    },
  };
  await db.annotations.put(item);
  native.mockResolvedValueOnce({
    ok: true,
    cursor: 1,
    rows: [row],
    deleted: [],
  });
  await syncCompanion();
  expect(JSON.stringify(native.mock.calls)).not.toContain(secret);
});

it('omits private notes, suppresses previous copies, and ignores stale remote writes and deletes', async () => {
  await db.annotations.update('note', { private: true, note: 'browser secret' });
  native.mockResolvedValueOnce({ ok: true, cursor: 2, rows: [row], deleted: ['note'] });
  await syncCompanion();
  expect(native.mock.calls[0]![1]).toMatchObject({ rows: [], hidden: ['note'] });
  expect(JSON.stringify(native.mock.calls)).not.toContain('browser secret');
  expect((await db.annotations.get('note'))?.note).toBe('browser secret');
  await db.annotations.update('note', { private: false });
  native.mockResolvedValueOnce({ ok: true, cursor: 3, rows: [], deleted: [] });
  await syncCompanion();
  expect(native.mock.calls[1]![1].rows[0]).toMatchObject({ id: 'note', private: false });
});
it('checks a legacy host before sending any library data and refuses obsolete hosts', async () => {
  capability
    .mockRejectedValueOnce(new Error('Specified native messaging host not found.'))
    .mockResolvedValueOnce({ ok: false, error: 'unknown action' });
  await expect(syncCompanion()).rejects.toThrow(/upgrade/i);
  expect(capability.mock.calls[1]).toEqual([v1Host, { action: 'capabilities' }]);
  expect(native).not.toHaveBeenCalled();
  capability
    .mockRejectedValueOnce(new Error('Specified native messaging host not found.'))
    .mockResolvedValueOnce({ ok: true, privacyVersion: 1 })
    .mockResolvedValueOnce({ ok: true, privacyVersion: 1 });
  native
    .mockRejectedValueOnce(new Error('Specified native messaging host not found.'))
    .mockResolvedValueOnce({ ok: true, rows: [], deleted: [], cursor: 0 });
  await syncCompanion();
  expect(native.mock.calls[1]![0]).toBe(v1Host);
});

it('enables app lock without native messaging on a clean profile and blocks sync while unlocked with protection', async () => {
  const phrase = crypto.randomUUID();
  await enableAppLock(phrase, 1);
  expect((await db.lock.status()).locked).toBe(true);
  await expect(syncCompanion()).rejects.toThrow(/paused/);
  await db.lock.unlock(phrase);
  await expect(nativeRequest({ action: 'agentAccess' })).rejects.toThrow(/paused/);
  await expect(syncCompanion()).rejects.toThrow(/paused/);
  expect(capability).not.toHaveBeenCalled();
  expect(native).not.toHaveBeenCalled();
  await db.lock.disable(phrase);
}, 15000);

it('fails closed on an absent, replaced or incompatible mirror and retries a lost receipt before key rotation', async () => {
  const phrase = crypto.randomUUID();
  native.mockResolvedValueOnce({ ok: true, cursor: 3, rows: [], deleted: [] });
  await syncCompanion();
  capability.mockRejectedValueOnce(new Error('not installed'));
  await expect(enableAppLock(phrase, 1)).rejects.toThrow(/reconnect/i);
  capability.mockResolvedValueOnce({ ok: true, privacyVersion: 1, cursor: 3, mirrorId: 'wrong-mirror' });
  await expect(enableAppLock(phrase, 1)).rejects.toThrow(/reconnect/i);
  native.mockResolvedValueOnce({ ok: true });
  await expect(enableAppLock(phrase, 1)).rejects.toThrow(/reconnect/i);
  expect((await db.lock.status()).enabled).toBe(false);
  const attempt = native.mock.calls.at(-1)![1];
  expect(attempt.action).toBe('suspendAgents');
  expect(JSON.stringify(attempt)).not.toContain(phrase);
  native.mockImplementationOnce(async (_host, request) => {
    expect(request).toEqual(attempt);
    expect((await db.lock.status()).enabled).toBe(false);
    return { ok: true, suspended: true, mirrorId: 'synthetic-mirror' };
  });
  await enableAppLock(phrase, 1);
  expect((await db.lock.status()).locked).toBe(true);
  await db.lock.unlock(phrase);
  await db.annotations.update(row.id, { private: true });
  await db.lock.disable(phrase);
  await expect(syncCompanion()).rejects.toThrow(/resume/i);
  native.mockResolvedValueOnce({ ok: false, error: 'out of space' });
  await expect(syncCompanion(true)).rejects.toThrow(/out of space/);
  expect(native.mock.calls.at(-1)![1]).toMatchObject({ action: 'sync', hidden: ['note'], key: attempt.key });
  native
    .mockResolvedValueOnce({ ok: true, cursor: 3, rows: [], deleted: [] })
    .mockResolvedValueOnce({ ok: true, suspended: false, mirrorId: 'synthetic-mirror' });
  await syncCompanion(true);
  expect(native.mock.calls.at(-1)![1]).toMatchObject({ action: 'resumeAgents', key: attempt.key });
}, 15000);

it('remembers an uncertain first sync before allowing app lock', async () => {
  native.mockRejectedValueOnce(Error('Lost sync response'));
  await expect(syncCompanion()).rejects.toThrow(/lost sync/i);
  expect(await db.syncState.get('companion')).toBeUndefined();
  capability.mockRejectedValueOnce(Error('disconnected'));
  await expect(enableAppLock(crypto.randomUUID(), 1)).rejects.toThrow(/reconnect/i);
  expect((await db.lock.status()).enabled).toBe(false);
});

it('requires suspension of a legacy mirror even when no binding was stored by the old extension', async () => {
  const phrase = crypto.randomUUID();
  await db.syncState.put({
    id: 'companion',
    owner: 'local',
    pending: [],
    update: new TextEncoder().encode(JSON.stringify({ cursor: 3, entries: [[row.id, 'existing']] })),
  });
  capability.mockResolvedValueOnce({ ok: true, privacyVersion: 1, cursor: 0, mirrorId: 'fresh-database' });
  await expect(enableAppLock(phrase, 5)).rejects.toThrow(/reconnect/i);
  expect(native).not.toHaveBeenCalled();
  native.mockResolvedValueOnce({ ok: true, suspended: true, mirrorId: 'synthetic-mirror' });
  await enableAppLock(phrase, 5);
  expect(native.mock.calls[0]![1]).toMatchObject({ action: 'suspendAgents', mirrorId: 'synthetic-mirror' });
  expect((await db.lock.status()).locked).toBe(true);
  await db.lock.unlock(phrase);
  await db.lock.disable(phrase);
}, 15000);

it('keeps local markup and memory images when a companion edits only its supported fields', async () => {
  const local = {
    ...row, collection:'Removed remotely', mark:'symbol' as const, symbol:'✿', meaning:'Pollinator',
    memory:{kind:'icon' as const, title:'Leaf', creator:'Lucide contributors', license:'ISC' as const, source:'https://lucide.dev/icons/leaf',data:'data:image/webp;base64,AA=='},
    reflection:'Only in my library',shared:true
  };
  await db.annotations.put(local);
  native.mockResolvedValueOnce({ok:true,cursor:2,rows:[{...row,note:'Edited by companion'}],deleted:[]});
  await syncCompanion();
  const outbound=native.mock.calls[0]![1].rows[0];
  expect(outbound).not.toHaveProperty('memory');
  expect(outbound).not.toHaveProperty('meaning');
  const current=await db.annotations.get(row.id);
  expect(current).toMatchObject({note:'Edited by companion',mark:'symbol',symbol:'✿',meaning:local.meaning,memory:local.memory,reflection:local.reflection,shared:true});
  expect(current?.collection).toBeUndefined();
});
