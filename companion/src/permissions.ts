// SPDX-License-Identifier: AGPL-3.0-or-later
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

export const pathSchema = z
  .string()
  .min(1)
  .max(256)
  .refine((path) =>
    path
      .split('/')
      .every(
        (part) =>
          part.trim() === part && !!part && part !== '.' && part !== '..' && !/[\\\p{Cc}]/u.test(part),
      ),
  );
const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[\p{L}\p{N} _-]+$/u);
export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
export type Agent = { id: string; name: string; collections: string[]; write: boolean };
function agent(row: Record<string, unknown>): Agent {
  return {
    id: String(row.id),
    name: String(row.name),
    collections: JSON.parse(String(row.collections)),
    write: row.can_write === 1,
  };
}
const columns = 'id,name,collections,can_write';
export class Permissions {
  constructor(private db: DatabaseSync) {
    db.exec(
      "CREATE TABLE IF NOT EXISTS agent_grants(id TEXT PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,hash TEXT UNIQUE NOT NULL,collections TEXT NOT NULL DEFAULT '[]',can_write INTEGER NOT NULL DEFAULT 0)",
    );
    db.exec(`
      CREATE TABLE IF NOT EXISTS agent_reads(agent TEXT PRIMARY KEY,time TEXT NOT NULL,count INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS gari_read_update AFTER UPDATE ON agent_grants BEGIN
        DELETE FROM agent_reads WHERE agent=OLD.id;
      END;
      CREATE TRIGGER IF NOT EXISTS gari_read_delete AFTER DELETE ON agent_grants BEGIN
        DELETE FROM agent_reads WHERE agent=OLD.id;
      END;
    `);
  }
  // Keep transport evidence separate from browser-side grant simulations.
  // A new grant, credential rotation or a cleared log invalidates prior evidence.
  recordRead(token: string, count: number) {
    this.db
      .prepare(
        'INSERT OR REPLACE INTO agent_reads(agent,time,count) SELECT id,?,? FROM agent_grants WHERE hash=?',
      )
      .run(new Date().toISOString(), count, digest(token));
  }
  accessSummary() {
    const last = this.db.prepare('SELECT time,count FROM agent_reads WHERE agent=?');
    return this.list().map((item) => ({ ...item, lastRead: last.get(item.id) }));
  }
  list() {
    return this.db
      .prepare('SELECT ' + columns + ' FROM agent_grants ORDER BY name')
      .all()
      .map(agent);
  }
  find(token: string) {
    const row = this.db.prepare('SELECT ' + columns + ' FROM agent_grants WHERE hash=?').get(digest(token));
    return row ? agent(row) : undefined;
  }
  get(id: unknown) {
    const row = this.db
      .prepare('SELECT ' + columns + ' FROM agent_grants WHERE id=?')
      .get(z.uuid().parse(id));
    if (!row) throw Error('Agent unavailable. Refresh the list.');
    return agent(row);
  }
  pair(raw: unknown) {
    const name = nameSchema.parse(raw);
    const id = randomUUID(),
      token = 'gari_v2_' + randomBytes(32).toString('base64url');
    if (this.list().length >= 100) throw Error('Revoke unused agents before pairing another.');
    const result = this.db
      .prepare('INSERT OR IGNORE INTO agent_grants(id,name,hash) VALUES (?,?,?)')
      .run(id, name, digest(token));
    if (!result.changes) throw Error('Choose a different agent name.');
    return { id, token };
  }
  configure(target: unknown, raw: unknown, write: unknown) {
    const { id } = this.get(target);
    const collections = [...new Set(z.array(pathSchema).max(256).parse(raw))];
    if (z.boolean().parse(write) && !collections.length) throw Error('Choose a collection first.');
    this.db
      .prepare('UPDATE agent_grants SET collections=?,can_write=? WHERE id=?')
      .run(JSON.stringify(collections), Number(write), id);
  }
  rotate(target: unknown) {
    const { id } = this.get(target);
    const token = 'gari_v2_' + randomBytes(32).toString('base64url');
    if (!this.db.prepare('UPDATE agent_grants SET hash=? WHERE id=?').run(digest(token), id).changes)
      throw Error('Agent unavailable.');
    return { id, token };
  }
  revoke(target: unknown) {
    this.db.prepare('DELETE FROM agent_grants WHERE id=?').run(z.uuid().parse(target));
  }
  disconnect() {
    this.db.exec(
      "BEGIN IMMEDIATE; DELETE FROM agent_grants; DELETE FROM agent_settings WHERE name IN ('token','scope','pausedToken'); COMMIT",
    );
  }
}
