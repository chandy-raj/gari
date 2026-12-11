// SPDX-License-Identifier: AGPL-3.0-or-later
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

// A copied or replaced database cannot inherit the active profile's grants.
// This is not an OS-account boundary. A local administrator can modify files.
export function fileIdentity(path: string) {
  if (path === ':memory:') return 'memory';
  const { dev, ino } = statSync(path, { bigint: true });
  return createHash('sha256')
    .update([realpathSync(path), dev, ino].join('\0'))
    .digest('hex');
}
export class Protection {
  private key?: Buffer;
  constructor(
    private file: string,
    private db: DatabaseSync,
  ) {}
  private getKey(create = false) {
    if (this.key) return this.key;
    const hash = this.db.prepare("SELECT value FROM agent_settings WHERE name='cipherKey'").get()?.value;
    if (!create && !hash) return;
    const path = this.file + '.key';
    if (!hash && !existsSync(path)) {
      const fd = openSync(path, 'wx', 0o600);
      try {
        writeFileSync(fd, randomBytes(32));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    }
    if (!existsSync(path)) throw Error('Restore the original mirror key before continuing.');
    const info = lstatSync(path);
    if (!info.isFile() || info.size !== 32 || (process.platform !== 'win32' && (info.mode & 0o077) !== 0))
      throw Error('Protect the mirror key with owner-only permissions.');
    const key = readFileSync(path);
    const actual = createHash('sha256').update(key).digest('hex');
    if (hash && actual !== hash) throw Error('Wrong mirror key.');
    if (!hash) this.db.prepare("INSERT INTO agent_settings(name,value) VALUES ('cipherKey',?)").run(actual);
    this.key = key;
    return key;
  }
  seal(id: string, body: string) {
    const key = this.getKey();
    if (!key) return body;
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(Buffer.from(id));
    const data = Buffer.concat([nonce, cipher.update(body, 'utf8'), cipher.final(), cipher.getAuthTag()]);
    return JSON.stringify({ sealed: data.toString('base64') });
  }
  open(id: string, body: string) {
    const key = this.getKey();
    if (!key) return body;
    const sealed = JSON.parse(body).sealed;
    if (typeof sealed !== 'string')
      throw Error('Update every companion process before opening this mirror.');
    const bytes = Buffer.from(sealed, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(id));
    cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8');
  }
  enable() {
    if (this.file === ':memory:' || this.getKey()) return;
    this.db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
    try {
      if (!this.getKey()) {
        this.getKey(true);
        const write = this.db.prepare('UPDATE entries SET body=? WHERE id=?');
        for (const row of this.db.prepare('SELECT id,body FROM entries WHERE body IS NOT NULL').all()) {
          const id = String(row.id),
            body = String(row.body);
          const sealed = this.seal(id, body);
          if (this.open(id, sealed) !== body) throw Error('Mirror encryption verification failed.');
          write.run(sealed, id);
        }
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.key = undefined;
      this.db.exec('ROLLBACK');
      throw error;
    }
    // Old snapshots, backups and storage media may still contain prior plaintext.
    this.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
  }
}
