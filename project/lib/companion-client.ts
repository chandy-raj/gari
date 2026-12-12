// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1Host } from './v1-compat';
import { browser } from 'wxt/browser';
import { db, getSetting, setSetting } from './db';
import type { Annotation } from './model';

export interface AccessEntry {
  id: number;
  time: string;
  client: string;
  tool: string;
  count: number;
  denied: number;
}

export interface AgentGrant {
  lastRead?: { time: string; count: number };
  id: string;
  name: string;
  collections: string[];
  write: boolean;
}

interface Reply {
  agents?: AgentGrant[];
  lastSync?: string;
  legacy?: boolean;
  token?: string;
  id?: string;
  mirrorId?: string;
  privacyVersion?: number;
  suspended?: boolean;
  entries: AccessEntry[];
  collections: string[] | null;
  rows: Annotation[];
  deleted: string[];
  cursor: number;
  more: boolean;
  decks: string[];
  noteTypes: string[];
  count: number;
  uris?: string[];
}
async function send(request: Record<string, unknown>): Promise<Reply> {
  let response;
  try {
    response = await browser.runtime.sendNativeMessage('org.gari.companion', request);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !/host not found|no such native application|native messaging host.*not found/i.test(error.message)
    )
      throw error;
    const host = v1Host;
    const support = await browser.runtime.sendNativeMessage(host, { action: 'capabilities' });
    if (!support?.ok || support.privacyVersion !== 1)
      throw new Error('Upgrade the local companion before syncing.', { cause: error });
    if (request.action === 'capabilities') return support;
    if (request.mirrorId && support.mirrorId !== request.mirrorId)
      throw Error('Reconnect the original companion.', { cause: error });
    response = await browser.runtime.sendNativeMessage(host, request);
  }
  if (!response?.ok) throw new Error(response?.error ?? 'Companion unavailable.');
  return response;
}

const bindingName = 'companionMirror';
type Binding = { mirrorId?: string; key?: string };
const binding = () => getSetting<Binding>(bindingName);
const unavailable = 'Companion paused. Disable app lock, then sync to resume.';
const reconnect = 'App lock is still off. Reconnect or update the original companion and try again.';
const exclusive = async <R>(task: () => Promise<R>): Promise<R> => {
  if (globalThis.navigator?.locks) return await navigator.locks.request('gari:companion', task);
  // Never race an in-flight native operation in a browser without Web Locks.
  if (typeof location !== 'undefined' && location.protocol.endsWith('-extension:'))
    return Promise.reject(new Error('This browser cannot coordinate companion access.'));
  return task();
};

async function available() {
  const status = await db.lock.status();
  if (status.locked || status.enabled) throw Error(unavailable);
}

export async function companionStatus() {
  const status = await db.lock.status();
  if (status.locked || status.enabled) return 'paused';
  return (await binding())?.key ? 'resume' : 'ready';
}

// Reading a privacy summary must never create a mirror on a fresh profile.
export async function pairedCount() {
  if (!(await binding())?.mirrorId) return undefined;
  const result = await nativeRequest({ action: 'agentAccess' });
  return (
    (result.agents?.filter((agent) => agent.collections.length > 0).length ?? 0) +
    Number(!!result.legacy && (result.collections === null || result.collections.length > 0))
  );
}

export function nativeRequest(request: Record<string, unknown>): Promise<Reply> {
  return exclusive(async () => {
    await available();
    const prior = await binding();
    if (
      prior?.key ||
      ![
        'agentAccess',
        'pairAgent',
        'configureAgent',
        'rotateAgent',
        'testAgent',
        'revokeAgent',
        'disconnectAgents',
        'setAgentScope',
        'clearAgentAccess',
        'suppressPrivate',
        'anki',
        'obsidian',
        'ankiOptions',
      ].includes(String(request.action))
    )
      throw Error(unavailable);
    if (/Agent|agentAccess|suppressPrivate/.test(String(request.action))) {
      const result = await send({ ...request, mirrorId: prior?.mirrorId });
      if (request.action === 'agentAccess' && result.mirrorId) {
        if (prior?.mirrorId && prior.mirrorId !== result.mirrorId)
          throw Error('Reconnect the original companion.');
        if (!prior?.mirrorId) await setSetting(bindingName, { mirrorId: result.mirrorId });
      }
      return result;
    }
    return send(request);
  });
}

// The companion has its own SQLite mirror. Suspend it and verify the receipt
// before rotating any vault key. Nothing runs on profiles that never synced.
export function enableAppLock(passphrase: string, minutes: number) {
  return exclusive(async () => {
    if (passphrase.trim().length < 12) throw Error('Use at least 12 characters.');
    await available();
    const prior = await binding();
    const synced = await db.syncState.get('companion');
    if (prior || synced) {
      try {
        const info = await send({ action: 'capabilities' });
        const { mirrorId } = info;
        if (!mirrorId || (prior?.mirrorId && mirrorId !== prior.mirrorId)) throw Error(reconnect);
        if (synced) {
          const journal = JSON.parse(new TextDecoder().decode(synced.update));
          if (
            !Number.isSafeInteger(info.cursor) ||
            !Number.isSafeInteger(journal.cursor) ||
            info.cursor < journal.cursor
          )
            throw Error(reconnect);
        }
        const key =
          prior?.key ??
          Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
            byte.toString(16).padStart(2, '0'),
          ).join('');
        // Persist first so even a lost receipt can be retried with the same key.
        await setSetting(bindingName, { mirrorId, key });
        const result = await send({ action: 'suspendAgents', mirrorId, key });
        if (result.suspended !== true || result.mirrorId !== mirrorId) throw Error(reconnect);
      } catch {
        throw Error(reconnect);
      }
    }
    await db.lock.enable(passphrase, minutes);
  });
}

function metadata(row: Annotation) {
  const {
    id,
    url,
    title,
    note,
    tags,
    color,
    created,
    collection,
    later,
    source,
    author,
    location,
    description,
    collections,
    book,
    kindleUrl,
    parentId,
    unread,
    pdfPage,
    pdfQuads,
    pin,
    updated,
    private: isPrivate,
  } = row;
  const bookFields = row as Annotation & { bookId?: string; edition?: string; conflictOf?: string };
  const copy: Annotation & { bookId?: string; edition?: string; conflictOf?: string } = {
    bookId: bookFields.bookId,
    edition: bookFields.edition,
    conflictOf: bookFields.conflictOf,
    id,
    url,
    title,
    note,
    tags,
    color,
    created,
    collection,
    later,
    source,
    author,
    location,
    description,
    collections,
    book,
    kindleUrl,
    parentId,
    unread,
    pdfPage,
    pdfQuads,
    pin,
    updated,
    private: isPrivate,
  };
  if (row.anchor) {
    const { quote, position, path } = row.anchor;
    copy.anchor = {
      quote: {
        type: quote.type,
        exact: quote.exact,
        prefix: quote.prefix,
        suffix: quote.suffix,
      },
      position: {
        type: position.type,
        start: position.start,
        end: position.end,
      },
      path: path && { type: path.type, value: path.value, offset: path.offset },
    };
  }
  return copy;
}

const encoder = new TextEncoder();
async function fingerprint(row: Annotation) {
  const buffer = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(metadata(row))));
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}
async function fingerprints(rows: Annotation[]) {
  return new Map(await Promise.all(rows.map(async (row) => [row.id, await fingerprint(row)] as const)));
}

export async function suppressPrivate(id: string) {
  // The hold covers every row. On resume a complete privacy refresh precedes release.
  if ((await db.lock.status()).enabled && (await binding())?.key) return;
  const saved = await db.syncState.get('companion');
  if (!saved) return;
  const state = JSON.parse(new TextDecoder().decode(saved.update)) as { entries: [string, string][] };
  if (!state.entries.some(([key]) => key === id)) return;
  await nativeRequest({ action: 'suppressPrivate', ids: [id] });
}

async function exchange(resume: boolean) {
  await available();
  const prior = await binding();
  if (prior?.key && !resume) throw Error('Choose Sync and resume in Companion first.');
  const info = await send({ action: 'capabilities' });
  if (info.privacyVersion !== 1) throw Error('Upgrade the local companion before syncing.');
  if (prior?.mirrorId && prior.mirrorId !== info.mirrorId) throw Error('Reconnect the original companion.');
  const target = { mirrorId: info.mirrorId, key: prior?.key };
  // A first write may reach the native host even if its response is lost.
  if (!prior || prior.mirrorId !== info.mirrorId) await setSetting(bindingName, target);
  const saved = await db.syncState.get('companion');
  const state: { cursor: number; entries: [string, string][] } = saved
    ? JSON.parse(new TextDecoder().decode(saved.update))
    : { cursor: 0, entries: [] };
  const previous = new Map(state.entries);
  const rows = await db.annotations.toArray();
  const hidden = new Set(rows.filter((row) => row.private).map((row) => row.id));
  let size;
  do {
    size = hidden.size;
    for (const row of rows) {
      const conflict = (row as Annotation & { conflictOf?: string }).conflictOf;
      if ((row.parentId && hidden.has(row.parentId)) || (conflict && hidden.has(conflict)))
        hidden.add(row.id);
    }
  } while (hidden.size !== size);
  const originals = new Map(rows.map((row) => [row.id, row]));
  const baseline = await fingerprints(rows);
  const changed = rows
    .filter((row) => !hidden.has(row.id) && baseline.get(row.id) !== previous.get(row.id))
    .map(metadata);
  const removed = [...previous.keys()].filter((id) => !baseline.has(id));
  const incoming: Annotation[] = [];
  const deletions: string[] = [];
  let response = await send({
    ...target,
    action: 'sync',
    rows: changed,
    deleted: removed,
    hidden: [...hidden],
    cursor: state.cursor,
  });
  for (;;) {
    incoming.push(...response.rows.filter((row) => !row.private && !hidden.has(row.id)));
    deletions.push(...response.deleted.filter((id) => !hidden.has(id)));
    if (!response.more) break;
    response = await send({
      ...target,
      action: 'sync',
      rows: [],
      cursor: response.cursor,
    });
  }
  for (const [key, hash] of await fingerprints(incoming)) baseline.set(key, hash);
  for (const id of deletions) baseline.delete(id);
  const update = encoder.encode(JSON.stringify({ cursor: response.cursor, entries: [...baseline] }));
  await db.transaction('rw', db.annotations, db.syncState, async () => {
    const current = await db.annotations.bulkGet([...incoming.map((row) => row.id), ...deletions]);
    const unchanged = (row: Annotation | undefined, id: string) =>
      JSON.stringify(row) === JSON.stringify(originals.get(id));
    const writes = incoming.flatMap((row, index) => {
      const local = current[index];
      if (!unchanged(local, row.id)) return [];
      return [
        {
          // Keep local-only annotations and attachments, even when the companion
          // edits a note. Project incoming fields through the same allowlist.
          ...local,
          anchor: undefined,
          ...metadata(row),
        },
      ];
    });
    await db.annotations.bulkPut(writes);
    await db.annotations.bulkDelete(
      deletions.filter((id, index) => unchanged(current[incoming.length + index], id)),
    );
    await db.syncState.put({
      id: 'companion',
      update,
      pending: [],
      owner: 'local',
    });
  });
  if (target.key) {
    await available();
    const result = await send({ action: 'resumeAgents', ...target });
    if (result.suspended !== false || result.mirrorId !== target.mirrorId)
      throw Error('Could not resume companion.');
    await setSetting(bindingName, { mirrorId: target.mirrorId });
  }
  return baseline.size;
}

export const syncCompanion = (resume = false) => exclusive(() => exchange(resume));

export async function sendAnki(id: string | string[]) {
  const saved = await browser.storage.local.get(['ankiDeck', 'ankiType']);
  await syncCompanion();
  return nativeRequest({
    action: 'anki',
    ids: Array.isArray(id) ? id : [id],
    deck: saved.ankiDeck || 'Default',
    noteType: saved.ankiType || 'Basic',
  });
}
