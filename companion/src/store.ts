// SPDX-License-Identifier: AGPL-3.0-or-later
import { Protection, fileIdentity } from './protection.js';
import { Permissions, digest, pathSchema } from './permissions.js';
export { digest } from './permissions.js';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

const id = z.string().min(1).max(1024);
const url = z.url({ protocol: /^https?$/ }).refine((value) => {
  const parsed = new URL(value);
  return !parsed.username && !parsed.password;
}, 'Use a URL without embedded credentials.');
const common = {
  title: z.string(),
  url,
  note: z.string(),
  color: z.enum(['ochre', 'fjord', 'moss', 'clay']),
  tags: z.array(z.string()),
  collection: z.string().optional(),
  collections: z.array(z.string()).optional(),
  source: z.string().optional(),
  author: z.string().optional(),
  book: z.string().optional(),
  bookId: z.string().optional(),
  edition: z.string().optional(),
};
export const annotation = z.object({
  ...common,
  private: z.boolean().optional(),
  id,
  created: z.string(),
  anchor: z
    .object({
      quote: z.object({
        type: z.literal('TextQuoteSelector').optional(),
        exact: z.string(),
        prefix: z.string().optional(),
        suffix: z.string().optional(),
      }),
      position: z
        .object({ type: z.literal('TextPositionSelector'), start: z.number(), end: z.number() })
        .optional(),
      path: z.object({ type: z.literal('XPathSelector'), value: z.string(), offset: z.number() }).optional(),
    })
    .optional(),
  description: z.string().optional(),
  location: z.string().optional(),
  pin: z.number().optional(),
  later: z.boolean().optional(),
  unread: z.boolean().optional(),
  pdfPage: z.number().optional(),
  pdfQuads: z.array(z.array(z.number())).optional(),
  updated: z.string().optional(),
  parentId: z.string().optional(),
  conflictOf: z.string().optional(),
  kindleUrl: z.string().optional(),
});
export type Row = z.infer<typeof annotation>;
const label = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .regex(/^[^\p{Cc}]+$/u);
export const createInput = z.strictObject({
  ...common,
  title: label,
  url: url.max(8192).refine((raw) => {
    const parsed = new URL(raw);
    return ![...parsed.searchParams.keys()].some((name) =>
      /^(?:auth|token|access_token|refresh_token|secret|password|session(?:_id)?|api[_-]?key|signature|x-amz-signature)$/i.test(
        name,
      ),
    );
  }, 'Remove credentials from the URL.'),
  note: z.string().max(200000).default(''),
  quote: z
    .string()
    .min(1)
    .max(200000)
    .refine((value) => !!value.trim())
    .optional(),
  tags: z.array(label.max(128)).max(128).default([]),
  collection: pathSchema.optional(),
  collections: z.array(pathSchema).max(256).optional(),
  source: label.optional(),
  author: label.optional(),
  book: label.optional(),
  bookId: label.optional(),
  edition: label.optional(),
  color: common.color.default('ochre'),
});
export function isBook(row: Row) {
  return (
    !!row.bookId ||
    !!row.book ||
    /kindle|kobo|apple.?books|google.?play.?books|ebook|ereader/i.test(row.source ?? '')
  );
}
export function resourceUri(row: Row) {
  if (!isBook(row)) return 'gari://page/' + digest(row.url);
  const identity = row.bookId
    ? ['id', row.bookId, row.edition]
    : ['title', row.book || row.title || row.url, row.author, row.edition];
  return 'gari://book/' + digest(JSON.stringify(identity));
}
// Preserve old URL-based links only when there is one unambiguous permitted book.
export function resolveResource(rows: Row[], uri: string) {
  const direct = rows.filter((row) => resourceUri(row) === uri);
  if (direct.length || !uri.startsWith('gari://book/')) return direct;
  const identities = new Set(
    rows.filter((row) => isBook(row) && 'gari://book/' + digest(row.url) === uri).map(resourceUri),
  );
  return identities.size === 1 ? rows.filter((row) => identities.has(resourceUri(row))) : [];
}
const envelope = z.object({
  rows: z.array(annotation),
  deleted: z.array(id),
  cursor: z.number().int().nonnegative(),
});

export class Store {
  private db: DatabaseSync;

  readonly agents: Permissions;
  private protection: Protection;
  private identity: string;
  constructor(private file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    if (file !== ':memory:' && process.platform !== 'win32') chmodSync(file, 0o600);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS entries (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT UNIQUE NOT NULL,
        body TEXT,
        created TEXT GENERATED ALWAYS AS (json_extract(body, '$.created')) STORED
      );
      CREATE INDEX IF NOT EXISTS newest ON entries(created DESC);
      CREATE TABLE IF NOT EXISTS agent_settings (name TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS suppressed (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS agent_log (id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL,
        client TEXT NOT NULL,tool TEXT NOT NULL,count INTEGER NOT NULL,denied INTEGER NOT NULL);
    `);
    this.identity = fileIdentity(file);
    this.agents = new Permissions(this.db);
    this.protection = new Protection(file, this.db);
  }

  private current() {
    try {
      const bound = this.db.prepare("SELECT value FROM agent_settings WHERE name='binding'").get()?.value;
      return (!bound || bound === this.identity) && fileIdentity(this.file) === this.identity;
    } catch {
      return false;
    }
  }

  protect() {
    if (!this.current()) throw Error('Reconnect the original mirror. A detached copy cannot grant access.');
    this.db
      .prepare("INSERT OR IGNORE INTO agent_settings(name,value) VALUES ('binding',?)")
      .run(this.identity);
    this.protection.enable();
  }

  // A restored copy may be explicitly adopted only after verifying every
  // record and removing all legacy and named access. Never clear a lock.
  recover() {
    if (this.file === ':memory:' || this.current()) throw Error('Recovery requires a detached backup.');
    if (this.db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok')
      throw Error('Integrity check failed.');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of this.rows()) annotation.parse(row);
      this.db.exec(
        "DELETE FROM agent_grants; DELETE FROM agent_settings WHERE name IN ('token','scope','pausedToken','lastSync')",
      );
      this.db
        .prepare("INSERT OR REPLACE INTO agent_settings(name,value) VALUES ('binding',?)")
        .run(this.identity);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close() {
    this.db.close();
  }

  mirrorIdentity() {
    this.db
      .prepare("INSERT OR IGNORE INTO agent_settings (name,value) VALUES ('mirrorId',?)")
      .run(randomUUID());
    const mirrorId = String(
      this.db.prepare("SELECT value FROM agent_settings WHERE name='mirrorId'").get()?.value,
    );
    const cursor = Number(
      this.db.prepare('SELECT coalesce(max(sequence),0) AS cursor FROM entries').get()?.cursor,
    );
    return { mirrorId, cursor };
  }

  suspended() {
    return !!this.db.prepare("SELECT 1 FROM agent_settings WHERE name='appLock'").get();
  }

  // The resume secret stays in the browser vault. Only the registered native
  // host handles it. MCP, HTTP and CLI token pairing cannot release the hold.
  checkMirror(key?: unknown, mirrorId?: unknown) {
    if (!this.current()) throw Error('Reconnect the original mirror.');
    if (mirrorId !== undefined && this.mirrorIdentity().mirrorId !== mirrorId)
      throw Error('Different companion database.');
    const hold = this.db.prepare("SELECT value FROM agent_settings WHERE name='appLock'").get();
    if (hold && (!mirrorId || typeof key !== 'string' || digest(key) !== hold.value))
      throw Error('App lock is enabled.');
  }

  setSuspended(value: boolean, key: unknown, mirrorId: unknown) {
    const secret = z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .parse(key);
    const identity = z.uuid().parse(mirrorId);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.checkMirror(secret, identity);
      if (value) {
        this.db
          .prepare("INSERT OR IGNORE INTO agent_settings (name,value) VALUES ('appLock',?)")
          .run(digest(secret));
        // Also invalidate older running clients which only consult the token.
        this.db.exec("UPDATE agent_settings SET name='pausedToken' WHERE name='token'");
      } else {
        this.db.exec(
          "DELETE FROM agent_settings WHERE name='appLock'; UPDATE agent_settings SET name='token' WHERE name='pausedToken'",
        );
      }
      if (this.suspended() !== value) throw Error('Could not update app lock.');
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  authorize(token: string) {
    if (this.suspended()) throw Error('App lock is enabled.');
    if (token.startsWith('gari_v2_')) throw Error('Use the existing paired credential without --authorize.');
    if (!token || token.trim().length < 32 || /\s/.test(token))
      throw Error('Set GARI_TOKEN to a random token of at least 32 characters.');
    this.db
      .prepare("INSERT OR REPLACE INTO agent_settings (name,value) VALUES ('token',?)")
      .run(digest(token));
  }

  authorized(token: string) {
    if (!this.current() || this.suspended() || token.length < 32 || token.length > 4096) return false;
    if (token.startsWith('gari_v2_')) return !!this.agents.find(token);
    const expected = this.db.prepare("SELECT value FROM agent_settings WHERE name='token'").get()?.value;
    return (
      typeof expected === 'string' &&
      token.length >= 32 &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(digest(token)))
    );
  }

  canWrite(token: string) {
    return (
      this.authorized(token) && (!token.startsWith('gari_v2_') || this.agents.find(token)?.write === true)
    );
  }
  legacyPaired() {
    return !!this.db.prepare("SELECT 1 FROM agent_settings WHERE name='token'").get();
  }
  lastSync() {
    return this.db.prepare("SELECT value FROM agent_settings WHERE name='lastSync'").get()?.value;
  }
  synced() {
    this.db
      .prepare("INSERT OR REPLACE INTO agent_settings(name,value) VALUES ('lastSync',?)")
      .run(new Date().toISOString());
  }

  setScope(collections: string[] | null) {
    const allowed = z.array(z.string().min(1).max(256)).max(2000).nullable().parse(collections);
    this.db
      .prepare("INSERT OR REPLACE INTO agent_settings (name,value) VALUES ('scope',?)")
      .run(JSON.stringify(allowed));
  }

  scope(): string[] | null {
    return JSON.parse(
      String(this.db.prepare("SELECT value FROM agent_settings WHERE name='scope'").get()?.value ?? '[]'),
    );
  }

  suppress(keys: string[]) {
    const statement = this.db.prepare('INSERT OR IGNORE INTO suppressed (id) VALUES (?)');
    for (const key of z.array(id).parse(keys)) statement.run(key);
  }

  agentRows(token?: string): Row[] {
    if (this.suspended() || !this.current() || (token !== undefined && !this.authorized(token))) return [];
    return this.inScope(
      token?.startsWith('gari_v2_') ? (this.agents.find(token)?.collections ?? []) : this.scope(),
    );
  }
  inScope(scope: string[] | null): Row[] {
    if (this.suspended() || !this.current()) return [];
    if (scope?.length === 0) return [];
    const allowed = scope === null ? null : new Set(scope);
    const rows = this.publicRows(true);
    const visible = rows.flatMap((row) => {
      if (!allowed) return [row];
      const paths = [
        ...new Set(
          [row.collection, ...(row.collections ?? [])].filter((p): p is string => !!p && allowed.has(p)),
        ),
      ];
      if (!paths.length) return [];
      const scoped = { ...row, collection: paths[0] };
      if (row.collections) scoped.collections = paths;
      return [scoped];
    });
    const ids = new Set(visible.map((row) => row.id));
    for (const row of visible) {
      if (row.parentId && !ids.has(row.parentId)) delete row.parentId;
      if (row.conflictOf && !ids.has(row.conflictOf)) delete row.conflictOf;
    }
    return visible;
  }

  publicRows(excludeConflicts = false) {
    const rows = this.rows();
    const hidden = this.hiddenIds(rows, excludeConflicts);
    return rows.filter((row) => !hidden.has(row.id));
  }

  private hiddenIds(rows = this.rows(), excludeConflicts = false) {
    const hidden = new Set(
      rows.filter((row) => row.private || (excludeConflicts && row.conflictOf)).map((row) => row.id),
    );
    for (const item of this.db.prepare('SELECT id FROM suppressed').all()) hidden.add(String(item.id));
    // A conflict copy or a reply can itself contain text from a private record.
    let size;
    do {
      size = hidden.size;
      for (const row of rows)
        if (hidden.has(row.parentId ?? '') || hidden.has(row.conflictOf ?? '')) hidden.add(row.id);
    } while (size !== hidden.size);
    return hidden;
  }

  agentCreate(input: unknown, token?: string) {
    if (this.suspended() || !this.current() || (token !== undefined && !this.canWrite(token)))
      throw Error('Write access denied.');
    const values = createInput.parse(input);
    const scope = token?.startsWith('gari_v2_') ? (this.agents.find(token)?.collections ?? []) : this.scope();
    const paths = [...(values.collection ? [values.collection] : []), ...(values.collections ?? [])];
    if (scope !== null && (!paths.length || paths.some((path) => !scope.includes(path))))
      throw Error('Choose an allowed collection.');
    return this.create(values, token);
  }

  log(client: string, tool: string, count = 0, denied = false) {
    const result = this.db
      .prepare('INSERT INTO agent_log (time,client,tool,count,denied) VALUES (?,?,?,?,?)')
      .run(new Date().toISOString(), client, tool, count, Number(denied));
    return Number(result.lastInsertRowid);
  }

  finishLog(id: number, count: number, denied: boolean) {
    this.db.prepare('UPDATE agent_log SET count=?, denied=? WHERE id=?').run(count, Number(denied), id);
  }

  access(before = Number.MAX_SAFE_INTEGER) {
    return this.db
      .prepare(
        'SELECT id,time,client,tool,count,denied FROM agent_log WHERE id < ? ORDER BY id DESC LIMIT 200',
      )
      .all(before);
  }

  clearAccess() {
    this.db.exec('BEGIN IMMEDIATE; DELETE FROM agent_log; DELETE FROM agent_reads; COMMIT');
  }

  rows(): Row[] {
    return this.db
      .prepare('SELECT id,body FROM entries WHERE body IS NOT NULL ORDER BY sequence DESC')
      .all()
      .map((entry) => JSON.parse(this.protection.open(String(entry.id), String(entry.body))) as Row)
      .sort((a, b) => b.created.localeCompare(a.created));
  }

  search(query: string, rows = this.rows()) {
    const terms = query.trim().toLowerCase().split(/\s+/u);
    return rows.filter((row) => {
      const text = [
        row.title,
        row.url,
        row.note,
        row.anchor?.quote.exact,
        row.author,
        row.collection,
        row.book,
        ...row.tags,
        ...(row.collections ?? []),
        row.description,
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  }

  create(input: unknown, agentToken?: string) {
    const { quote, ...values } = createInput.parse(input);
    const row: Row = { ...values, id: randomUUID(), created: new Date().toISOString() };
    if (quote)
      row.anchor = {
        quote: { type: 'TextQuoteSelector', exact: quote, prefix: '', suffix: '' },
        position: { type: 'TextPositionSelector', start: 0, end: quote.length },
      };
    this.sync([row], [], 0, [], undefined, undefined, agentToken);
    return row;
  }

  sync(
    incoming: unknown[],
    removals: string[] = [],
    since = 0,
    hidden: string[] = [],
    key?: unknown,
    mirrorId?: unknown,
    agentToken?: string,
  ) {
    const input = envelope.parse({ rows: incoming, deleted: removals, cursor: since });
    const seen = new Set([...input.rows.map((row) => row.id), ...input.deleted]);
    if (seen.size !== input.rows.length + input.deleted.length) throw new Error('Duplicate change ID.');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.checkMirror(key, mirrorId);
      // Recheck within the write transaction, serializing it against revocation.
      if (agentToken !== undefined) {
        if (!this.canWrite(agentToken)) throw Error('Write access denied.');
        const scope = agentToken.startsWith('gari_v2_')
          ? (this.agents.find(agentToken)?.collections ?? [])
          : this.scope();
        if (scope !== null)
          for (const row of input.rows) {
            const paths = [...(row.collection ? [row.collection] : []), ...(row.collections ?? [])];
            if (!paths.length || paths.some((p) => !scope.includes(p)))
              throw Error('Choose an allowed collection.');
          }
      }
      this.suppress(hidden);
      const lookup = this.db.prepare('SELECT sequence, body FROM entries WHERE id = ?');
      const write = this.db.prepare('INSERT OR REPLACE INTO entries(id,body) VALUES (?,?)');
      const max = Number(
        this.db.prepare('SELECT coalesce(max(sequence),0) AS cursor FROM entries').get()?.cursor,
      );
      if (since > max) throw new Error('Companion database changed. Start a fresh sync.');
      for (const row of input.rows) {
        if (row.private) this.db.prepare('INSERT OR IGNORE INTO suppressed (id) VALUES (?)').run(row.id);
        else if (row.private === false) this.db.prepare('DELETE FROM suppressed WHERE id=?').run(row.id);
        let serialized = JSON.stringify(row);
        const current = lookup.get(row.id);
        if (current?.body && this.protection.open(row.id, String(current.body)) === serialized) continue;
        if (current && Number(current.sequence) > since) {
          // Keep both edits. Content-derived IDs also make delivery retries idempotent.
          const conflict = { ...row, id: 'conflict-' + digest(serialized), conflictOf: row.id };
          serialized = JSON.stringify(conflict);
          if (!lookup.get(conflict.id)) write.run(conflict.id, this.protection.seal(conflict.id, serialized));
        } else {
          write.run(row.id, this.protection.seal(row.id, serialized));
        }
      }
      for (const key of input.deleted) {
        const current = lookup.get(key);
        if (current?.body === null) continue;
        if (current && Number(current.sequence) > since) continue;
        write.run(key, null);
      }
      const rows: Row[] = [];
      const deleted: string[] = [];
      let cursor = since;
      let bytes = 0;
      let more = false;
      const hiddenIds = this.hiddenIds();
      const changes = this.db.prepare(
        'SELECT sequence,id,body FROM entries WHERE sequence > ? ORDER BY sequence',
      );
      for (const entry of changes.iterate(since)) {
        if (hiddenIds.has(String(entry.id))) {
          cursor = Number(entry.sequence);
          continue;
        }
        const decoded =
          entry.body === null ? null : this.protection.open(String(entry.id), String(entry.body));
        const size = Buffer.byteLength(decoded ?? JSON.stringify(entry.id)) + 1;
        if (size > 990000)
          throw new Error('Record exceeds native message limit. Exclude attachments and snapshots.');
        if (bytes + size > 990000) {
          more = true;
          break;
        }
        bytes += size;
        cursor = Number(entry.sequence);
        if (decoded === null) deleted.push(String(entry.id));
        else rows.push(JSON.parse(decoded));
      }
      this.db.exec('COMMIT');
      return { rows, deleted, cursor, more };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
