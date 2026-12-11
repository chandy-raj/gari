// SPDX-License-Identifier: AGPL-3.0-or-later
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import {
  accessSync,
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { hostManifest } from './native.js';

function fileOnly(path: string) {
  if (!lstatSync(path).isFile()) throw Error('Expected a regular file. Resolve links before migrating.');
}
function syncFile(file: string) {
  const fd = openSync(file, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function verify(db: DatabaseSync) {
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok')
    throw Error('Database integrity check failed.');
  return db
    .prepare('SELECT count(*) AS entries, count(body) AS notes, max(sequence) AS cursor FROM entries')
    .get();
}
function checkTarget(target: string) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    if (existsSync(target + suffix))
      throw Error('Both profiles contain data. Close the hosts and reconcile the files before upgrading.');
  }
}
// Acquire a SQLite lock before copying. Switching out of WAL mode requires other hosts to be closed.
// A checkpoint recovers committed frames even when a previous process exited uncleanly.
export function migrateDatabase(old: string, target: string) {
  if (resolve(old) === resolve(target)) return;
  if (!existsSync(old)) {
    if (['-wal', '-shm', '-journal'].some((suffix) => existsSync(old + suffix)))
      throw Error('Orphaned SQLite files need recovery.');
    return;
  }
  fileOnly(old);
  for (const suffix of ['-wal', '-shm', '-journal']) if (existsSync(old + suffix)) fileOnly(old + suffix);
  checkTarget(target);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  const staging = target + '.' + randomUUID() + '.tmp';
  const db = new DatabaseSync(old, { open: true });
  try {
    db.exec('PRAGMA busy_timeout=1000');
    if (
      db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy !== 0 ||
      db.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode !== 'delete'
    )
      throw Error('Close other companion processes before migrating.');
    db.exec('BEGIN EXCLUSIVE');
    const expected = verify(db);
    copyFileSync(old, staging, constants.COPYFILE_EXCL);
    syncFile(staging);
    const copy = new DatabaseSync(staging, { readOnly: true });
    try {
      if (JSON.stringify(verify(copy)) !== JSON.stringify(expected))
        throw Error('Migration counts do not match.');
    } finally {
      copy.close();
    }
    checkTarget(target);
    // Hard-link publication is atomic and fails if another process has created the target.
    linkSync(staging, target);
    if (process.platform !== 'win32') syncFile(dirname(target));
    unlinkSync(old);
  } finally {
    db.close();
    if (existsSync(staging)) unlinkSync(staging);
  }
}

// Stable identifiers for locating mirrors and host registrations from v1.
export const v1Profile = 'larder';
export const v1Host = 'org.' + v1Profile + '.companion';
export const v1Environment = v1Profile.toUpperCase() + '_';

export function profilePath(env: NodeJS.ProcessEnv) {
  const old = join(homedir(), '.' + v1Profile, 'library.sqlite');
  const next = join(homedir(), '.gari', 'library.sqlite');
  const custom = env.GARI_DB || env[v1Environment + 'DB'];
  if (custom && resolve(custom) !== old && resolve(custom) !== next) return custom;
  migrateDatabase(old, next);
  return next;
}

export function migrateHost(old: string, launcher: string) {
  if (basename(old) !== v1Host + '.json')
    throw Error('Specify the original native host manifest.');
  fileOnly(old);
  accessSync(launcher, constants.X_OK);
  const target = join(dirname(old), 'org.gari.companion.json');
  const manifest = JSON.parse(readFileSync(old, 'utf8'));
  const extension =
    manifest.allowed_extensions?.[0] ??
    manifest.allowed_origins?.[0]?.match(/^chrome-extension:\/\/([a-p]{32})\/$/)?.[1];
  const next: Record<string, unknown> = hostManifest(launcher, extension ?? '');
  if (
    manifest.name !== v1Host ||
    manifest.type !== 'stdio' ||
    JSON.stringify(manifest.allowed_extensions) !== JSON.stringify(next.allowed_extensions) ||
    JSON.stringify(manifest.allowed_origins) !== JSON.stringify(next.allowed_origins)
  )
    throw Error('Check the existing extension allowlist.');
  const text = JSON.stringify(next, null, 2) + '\n';
  writeFileSync(target, text, { flag: 'wx', mode: 0o600 });
  syncFile(target);
  if (readFileSync(target, 'utf8') !== text) throw Error('Host verification failed.');
  if (process.platform !== 'win32') syncFile(dirname(target));
  unlinkSync(old);
}
