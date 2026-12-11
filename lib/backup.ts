// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from './db';
export function localDay(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}
export async function backup(day = localDay()) {
  return db.transaction('rw', db.annotations, db.backups, async () => {
    if ((await db.backups.get(day)) || !(await db.annotations.count())) return;
    const rows = await db.annotations.toArray();
    await db.backups.add({ day, rows });
    const older = await db.backups.orderBy('day').reverse().offset(3).primaryKeys();
    await db.backups.bulkDelete(older);
  });
}
export async function restoreBackup(day: string) {
  return db.transaction('rw', db.annotations, db.backups, async () => {
    const point = await db.backups.get(day);
    if (!point) throw Error('Backup unavailable');
    const ids = new Set(await db.annotations.toCollection().primaryKeys());
    const missing = point.rows.filter((row) => !ids.has(row.id));
    // Recovery must not restart a former watch or re-establish publication.
    await db.annotations.bulkAdd(missing.map((row) => ({ ...row, watch: undefined, shared: undefined })));
    return missing.length;
  });
}
