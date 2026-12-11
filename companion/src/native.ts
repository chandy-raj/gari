// SPDX-License-Identifier: AGPL-3.0-or-later
import { isAbsolute } from 'node:path';
import { once } from 'node:events';
import { z } from 'zod';
import type { Store } from './store.js';
import { integrate, type Settings } from './integrations.js';

export function hostManifest(path: string, extension: string) {
  if (!isAbsolute(path)) throw new Error('Specify an absolute launcher path.');
  const base = { name: 'org.gari.companion', description: 'Gari local companion', type: 'stdio', path };
  if (/^[a-p]{32}$/.test(extension)) {
    return { ...base, allowed_origins: ['chrome-extension://' + extension + '/'] };
  }
  if (/^[\w.-]+@[\w.-]+$/.test(extension)) return { ...base, allowed_extensions: [extension] };
  throw new Error('Specify one installed Chromium or Firefox extension ID.');
}

const syncRequest = z.object({
  action: z.literal('sync'),
  rows: z.array(z.unknown()),
  deleted: z.array(z.string()).optional(),
  cursor: z.number().int().nonnegative().optional(),
  hidden: z.array(z.string()).optional(),
});

async function handle(db: Store, raw: Buffer, settings: Settings) {
  try {
    const data = JSON.parse(raw.toString('utf8'));
    if (data?.action === 'capabilities') return { ok: true, privacyVersion: 1, ...db.mirrorIdentity() };
    if (data?.action === 'suspendAgents' || data?.action === 'resumeAgents') {
      db.setSuspended(data.action === 'suspendAgents', data.key, data.mirrorId);
      return { ok: true, suspended: db.suspended(), ...db.mirrorIdentity() };
    }
    // Only a refresh from the original browser can precede reactivation.
    if (data?.action !== 'sync') db.checkMirror(undefined, data.mirrorId);
    if (data?.action === 'pairAgent') return { ok: true, ...db.agents.pair(data.name) };
    if (data?.action === 'rotateAgent') return { ok: true, ...db.agents.rotate(data.id) };
    if (data?.action === 'configureAgent') {
      db.agents.configure(data.id, data.collections, data.write);
      return { ok: true };
    }
    if (data?.action === 'revokeAgent') {
      db.agents.revoke(data.id);
      return { ok: true };
    }
    if (data?.action === 'disconnectAgents') {
      db.agents.disconnect();
      return { ok: true };
    }
    if (data?.action === 'testAgent') {
      const agent = db.agents.get(data.id);
      const count = db.inScope(agent.collections).length;
      db.log(agent.name, 'test access', count);
      return { ok: true, count };
    }
    if (data?.action === 'agentAccess') {
      const before = z.number().int().positive().optional().parse(data.before);
      return {
        ok: true,
        mirrorId: db.mirrorIdentity().mirrorId,
        collections: db.scope(),
        entries: db.access(before),
        agents: db.agents.accessSummary(),
        legacy: db.legacyPaired(),
        lastSync: db.lastSync(),
      };
    }
    if (data?.action === 'suppressPrivate') {
      db.suppress(data.ids);
      return { ok: true };
    }
    if (data?.action === 'setAgentScope') {
      db.setScope(data.collections);
      return { ok: true, collections: db.scope() };
    }
    if (data?.action === 'clearAgentAccess') {
      db.clearAccess();
      return { ok: true };
    }
    if (data?.action === 'sync') {
      const { rows, deleted, cursor, hidden } = syncRequest.parse(data);
      const result = db.sync(rows, deleted, cursor, hidden, data.key, data.mirrorId);
      if (!result.more) db.synced();
      return { ok: true, ...result };
    }
    return { ok: true, ...(await integrate(db, data, settings)) };
  } catch (error) {
    const message =
      error instanceof z.ZodError
        ? 'Invalid native message.'
        : error instanceof Error
          ? error.message
          : 'Companion operation failed.';
    return { ok: false, error: message };
  }
}

export async function native(db: Store, settings: Settings) {
  let buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const length = buffer.readUInt32LE();
      if (length > 64 * 1024 * 1024) throw new Error('Oversized native request.');
      if (buffer.length < length + 4) break;
      const response = await handle(db, buffer.subarray(4, length + 4), settings);
      buffer = buffer.subarray(length + 4);
      let data = Buffer.from(JSON.stringify(response));
      if (data.length > 1048576)
        data = Buffer.from(JSON.stringify({ ok: false, error: 'Split this batch into smaller requests.' }));
      const header = Buffer.alloc(4);
      header.writeUInt32LE(data.length);
      if (!process.stdout.write(Buffer.concat([header, data]))) await once(process.stdout, 'drain');
    }
  }
  if (buffer.length) throw new Error('Truncated native request.');
}
