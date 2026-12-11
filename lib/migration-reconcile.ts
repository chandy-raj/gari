// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from './db';
import type { Annotation } from './model';
import { makeRow } from './migration-common';

// Only parsers can enroll rows. Restoring a backup must never request a source update.
export const kindleInputs = new WeakMap<Annotation, 'notebook' | 'clippings'>();
export const revisions = db.table<{ id: string; value: string }>('settings');
const key = (row: Annotation) => JSON.stringify([row.parentId, row.location]);
const exact = (row: Annotation) => row.anchor?.quote.exact ?? '';
const revision = (row: Annotation) => makeRow({ ...row, id: undefined, collection: undefined }).id;
export async function reconcileKindle(rows: Annotation[], issues: string[], apply = true) {
  const handled = new Set<Annotation>(),
    changes: Annotation[] = [];
  let duplicates = 0;
  const incoming = rows.filter((row) => kindleInputs.has(row) && row.location && row.parentId);
  if (!incoming.length) return { handled, changes, duplicates };
  const positions = new Map<string, Annotation[]>(),
    counts = new Map<string, number>();
  for (const item of incoming) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  for (const url of new Set(incoming.map((row) => row.url))) {
    for (const row of await db.annotations.where('url').equals(url).toArray()) {
      if (row.source !== 'Kindle' || !row.parentId || !row.location) continue;
      const k = key(row);
      const group = positions.get(k) ?? [];
      group.push(row);
      positions.set(k, group);
    }
  }
  const candidates = incoming.filter((row) => {
    const matches = positions.get(key(row));
    if (!matches) return false;
    if (matches.length === 1 && counts.get(key(row)) === 1) return true;
    if (!matches.some((old) => old.id === row.id))
      issues.push('Ambiguous Kindle location ' + row.location + ' · review entries separately');
    return false;
  });
  const previous = candidates.map((row) => positions.get(key(row))![0]!);
  const ids = previous.map((row) => 'kindle-revision:' + row.id);
  const baselines = await revisions.bulkGet(ids);
  const next: { id: string; value: string }[] = [];
  candidates.forEach((item, i) => {
    const prior = previous[i]!,
      oldText = exact(prior),
      newText = exact(item);
    const clipping = kindleInputs.get(item) === 'clippings';
    if (clipping && newText && oldText && !oldText.startsWith(newText) && !newText.startsWith(oldText))
      return;
    handled.add(item);
    const anchor =
      !newText || newText === oldText || (clipping && oldText.startsWith(newText))
        ? prior.anchor
        : item.anchor;
    const note = item.note || prior.note;
    if ((anchor?.quote.exact ?? '') === oldText && note === prior.note) {
      duplicates++;
      return;
    }
    if (
      revision(prior) !== (baselines[i]?.value ?? prior.id) ||
      (clipping && prior.note && note !== prior.note)
    ) {
      issues.push('Kindle location ' + item.location + ' · conflict, kept local copy');
      return;
    }
    const changed = {
      ...prior,
      anchor,
      note,
      updated: new Date().toISOString(),
    };
    changes.push(changed);
    next.push({ id: ids[i]!, value: revision(changed) });
  });
  if (apply && changes.length) {
    await db.annotations.bulkPut(changes);
    await revisions.bulkPut(next);
  }
  return { handled, changes, duplicates };
}
