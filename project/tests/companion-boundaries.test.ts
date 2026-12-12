// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1Host } from '../lib/v1-compat';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { db, deleteSetting, getSetting, setSetting } from '../lib/db';
import {
  companionStatus,
  pairedCount,
  enableAppLock,
  nativeRequest,
  sendAnki,
  suppressPrivate,
  syncCompanion,
} from '../lib/companion-client';
import type { Annotation } from '../lib/model';

const { native } = vi.hoisted(() => ({ native: vi.fn() }));
vi.mock('wxt/browser', () => ({
  browser: { runtime: { sendNativeMessage: native }, storage: { local: { get: async () => ({}) } } },
}));
const binding = 'companionMirror';
const row: Annotation = {
  id: 'local',
  title: 'Tree',
  url: 'https://example.test/',
  created: '2026-02-11',
  note: 'Keep here',
  color: 'moss',
  tags: [],
};
const info = { ok: true, mirrorId: 'ours', privacyVersion: 1, cursor: 8 };
const empty = { ok: true, cursor: 8, rows: [], deleted: [] };
beforeEach(async () => {
  native.mockReset();
  await deleteSetting(binding);
  await db.syncState.clear();
  await db.annotations.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('refuses uncoordinated extension access, non-allowlisted operations and short passphrases before contacting native hosts', async () => {
  vi.stubGlobal('navigator', {});
  expect(await companionStatus()).toBe('ready');
  await expect(enableAppLock('tiny', 5)).rejects.toThrow(/12 characters/);
  await expect(nativeRequest({ action: 'sync' })).rejects.toThrow(/paused/);
  vi.stubGlobal('location', { protocol: 'chrome-extension:' });
  vi.stubGlobal('navigator', {});
  await expect(syncCompanion()).rejects.toThrow(/coordinate/);
  expect(native).not.toHaveBeenCalled();
});
it('binds the first agent list to the original mirror and rejects a different mirror even on a legacy fallback', async () => {
  native.mockResolvedValueOnce(info);
  await nativeRequest({ action: 'agentAccess' });
  expect(await getSetting(binding)).toEqual({ mirrorId: 'ours' });
  native.mockResolvedValueOnce(info);
  await nativeRequest({ action: 'agentAccess', mirrorId: 'spoofed' });
  expect(native.mock.calls[1]![1]).toEqual({ action: 'agentAccess', mirrorId: 'ours' });
  native.mockResolvedValueOnce({ ...info, mirrorId: 'replacement' });
  await expect(nativeRequest({ action: 'agentAccess' })).rejects.toThrow(/original/);
  native
    .mockRejectedValueOnce(Error('no such native application'))
    .mockResolvedValueOnce({ ...info, mirrorId: 'replacement' });
  await expect(nativeRequest({ action: 'configureAgent', id: 'test' })).rejects.toThrow(/original/);
  expect(native.mock.calls.at(-1)).toEqual([v1Host, { action: 'capabilities' }]);
  expect(await getSetting(binding)).toEqual({ mirrorId: 'ours' });
});
it('denied native permissions never trigger a legacy retry and missing host replies are redacted', async () => {
  native.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
  await expect(nativeRequest({ action: 'ankiOptions' })).rejects.toThrow(/denied/);
  expect(native).toHaveBeenCalledTimes(1);
  native.mockRejectedValueOnce('disconnected');
  await expect(nativeRequest({ action: 'ankiOptions' })).rejects.toBe('disconnected');
  native.mockResolvedValueOnce(undefined);
  await expect(nativeRequest({ action: 'obsidian' })).rejects.toThrow(/unavailable/);
  native.mockResolvedValueOnce({ ...info, privacyVersion: 0 });
  await expect(syncCompanion()).rejects.toThrow(/Upgrade/);
  await setSetting(binding, { mirrorId: 'earlier' });
  native.mockResolvedValueOnce(info);
  await expect(syncCompanion()).rejects.toThrow(/original/);
  expect(native.mock.calls.every(([host]) => host === 'org.gari.companion')).toBe(true);
});
it('withdraws only previously mirrored IDs and blocks private descendants from outgoing and incoming updates', async () => {
  await suppressPrivate(row.id);
  expect(native).not.toHaveBeenCalled();
  await db.annotations.bulkPut([
    row,
    { ...row, id: 'child', parentId: row.id },
    { ...row, id: 'grandchild', parentId: 'child' },
  ]);
  native.mockResolvedValueOnce(info).mockResolvedValueOnce(empty);
  await syncCompanion();
  await suppressPrivate('absent');
  expect(native).toHaveBeenCalledTimes(2);
  native.mockResolvedValueOnce({ ok: true });
  await suppressPrivate(row.id);
  expect(native.mock.calls.at(-1)![1]).toEqual({
    action: 'suppressPrivate',
    mirrorId: 'ours',
    ids: [row.id],
  });
  await db.annotations.update(row.id, { private: true });
  native.mockResolvedValueOnce(info).mockResolvedValueOnce({
    ...empty,
    rows: [
      { ...row, id: 'child', note: 'Not allowed' },
      { ...row, id: 'other', private: true },
    ],
    deleted: ['grandchild'],
  });
  await syncCompanion();
  const sent = native.mock.calls.at(-1)![1];
  expect(sent.rows).toEqual([]);
  expect(sent.hidden.sort()).toEqual(['child', 'grandchild', 'local']);
  expect((await db.annotations.get('child'))?.note).toBe(row.note);
  expect(await db.annotations.count()).toBe(3);
});
it('keeps the hold during locked states and bad resume receipts, then resumes only after successful sync', async () => {
  await setSetting(binding, { mirrorId: 'ours', key: 'temporary-hold' });
  expect(await companionStatus()).toBe('resume');
  const status = vi.spyOn(db.lock, 'status');
  const current = await db.lock.status();
  status.mockResolvedValue({ ...current, enabled: true });
  expect(await companionStatus()).toBe('paused');
  await suppressPrivate('unknown');
  await expect(nativeRequest({ action: 'agentAccess' })).rejects.toThrow(/paused/);
  status.mockRestore();
  await expect(nativeRequest({ action: 'ankiOptions' })).rejects.toThrow(/paused/);
  expect(native).not.toHaveBeenCalled();
  for (const receipt of [
    { suspended: true, mirrorId: 'ours' },
    { suspended: false, mirrorId: 'wrong' },
  ]) {
    native
      .mockResolvedValueOnce(info)
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({ ok: true, ...receipt });
    await expect(syncCompanion(true)).rejects.toThrow(/Could not resume/);
    expect(await companionStatus()).toBe('resume');
  }
  native
    .mockResolvedValueOnce(info)
    .mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ ...info, suspended: false });
  await syncCompanion(true);
  expect(await companionStatus()).toBe('ready');
  expect(await getSetting(binding)).toEqual({ mirrorId: 'ours' });
});
it('uses default Anki settings for batch sync and preserves supported XPath selectors', async () => {
  await db.annotations.put({
    ...row,
    anchor: {
      quote: { type: 'TextQuoteSelector', exact: 'moss', prefix: 'a', suffix: 'b' },
      position: { type: 'TextPositionSelector', start: 5, end: 9 },
      path: { type: 'XPathSelector', value: '/body/p', offset: 5 },
    },
  });
  native
    .mockResolvedValueOnce(info)
    .mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ ok: true, count: 1 });
  await sendAnki([row.id]);
  expect(native.mock.calls[1]![1].rows[0].anchor.path).toEqual({
    type: 'XPathSelector',
    value: '/body/p',
    offset: 5,
  });
  expect(native.mock.calls.at(-1)![1]).toEqual({
    action: 'anki',
    ids: ['local'],
    deck: 'Default',
    noteType: 'Basic',
  });
});
it('coordinates extension access under the companion Web Lock and never sends when the lock is denied', async () => {
  const request = vi.fn(async (_name: string, task: () => Promise<unknown>) => task());
  vi.stubGlobal('navigator', { locks: { request } });
  vi.stubGlobal('location', { protocol: 'chrome-extension:' });
  request.mockRejectedValueOnce(new DOMException('Lock denied', 'NotAllowedError'));
  await expect(nativeRequest({ action: 'agentAccess' })).rejects.toMatchObject({ name: 'NotAllowedError' });
  expect(native).not.toHaveBeenCalled();
  native.mockResolvedValueOnce(info);
  await nativeRequest({ action: 'agentAccess' });
  expect(request.mock.calls.map((call) => call[0])).toEqual(['gari:companion', 'gari:companion']);
  expect(native).toHaveBeenCalledTimes(1);
});
it('requires a verified suspension receipt even when pairing an agent preceded the first annotation sync', async () => {
  native
    .mockResolvedValueOnce(info)
    .mockResolvedValueOnce(info)
    .mockResolvedValueOnce({ ...info, suspended: true, mirrorId: 'other' });
  await nativeRequest({ action: 'agentAccess' });
  expect(await db.syncState.get('companion')).toBeUndefined();
  await expect(enableAppLock(crypto.randomUUID(), 5)).rejects.toThrow(/reconnect/i);
  expect(native.mock.calls.map(([, request]) => request.action)).toEqual([
    'agentAccess',
    'capabilities',
    'suspendAgents',
  ]);
  expect(await companionStatus()).toBe('resume');
  expect((await db.lock.status()).enabled).toBe(false);
});

it('only counts clients with a grant and skips native calls until paired with a mirror', async () => {
  expect(await pairedCount()).toBeUndefined();
  expect(native).not.toHaveBeenCalled();
  await setSetting(binding, { mirrorId: 'ours' });
  native.mockResolvedValueOnce({
    ...info,
    agents: [{ collections: [] }, { collections: ['Plants'] }],
    legacy: false,
  });
  expect(await pairedCount()).toBe(1);
  native.mockResolvedValueOnce({ ...info, agents: [], legacy: true, collections: null });
  expect(await pairedCount()).toBe(1);
  native.mockResolvedValueOnce({ ...info, agents: [], legacy: true, collections: [] });
  expect(await pairedCount()).toBe(0);
});
it('keeps conflicts and replies to private items outside the local mirror', async () => {
  await db.annotations.bulkPut([
    { ...row, private: true },
    { ...row, id: 'conflict', conflictOf: row.id } as Annotation & { conflictOf: string },
    { ...row, id: 'reply', parentId: 'conflict' },
  ]);
  native.mockResolvedValueOnce(info).mockResolvedValueOnce(empty);
  await syncCompanion();
  expect(native.mock.calls.at(-1)![1].rows).toEqual([]);
});
