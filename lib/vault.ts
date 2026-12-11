// SPDX-License-Identifier: AGPL-3.0-or-later
import Dexie, { cmp, type Table } from 'dexie';
import { blind, primary, seal, unseal, valueAt, wait, type DeviceKeys, type Sealed } from './vault-codec';
import { previousNames } from './vault-upgrade';
import { vaultLock } from './vault-lock';

const names = [
  'annotations',
  'support',
  'captures',
  'backups',
  'syncState',
  'pdfs',
  'outlines',
  'readings',
  'members',
  'drafts',
  'settings',
] as const;
export type StoreName = (typeof names)[number];
type Ready = () => Promise<DeviceKeys>;
class Results<T extends object> {
  constructor(
    private readonly table: VaultTable<T>,
    private readonly read: () => Promise<T[]>,
  ) {}
  async toArray() {
    return this.read();
  }
  reverse() {
    return new Results(this.table, async () => (await this.read()).reverse());
  }
  offset(amount: number) {
    return new Results(this.table, async () => (await this.read()).slice(amount));
  }
  async primaryKeys() {
    return (await this.read()).map((row) => primary(this.table.name, row));
  }
  async sortBy(field: string) {
    return (await this.read()).sort(
      (a, b) =>
        cmp(valueAt(a, field), valueAt(b, field)) ||
        cmp(primary(this.table.name, a), primary(this.table.name, b)),
    );
  }
  async modify(update: (row: T) => boolean | void) {
    return this.table.atomic(async () => {
      const changed = (await this.read()).filter((row) => update(row) !== false);
      await this.table.bulkPut(changed);
      return changed.length;
    });
  }
  async delete() {
    return this.table.atomic(async () => {
      const keys = await this.primaryKeys();
      await this.table.bulkDelete(keys);
      return keys.length;
    });
  }
}

// Expose only operations used by the application. Raw Dexie methods would bypass
// encryption. Primary keys and URL equality use separate keyed blind indexes.
class VaultTable<T extends object> {
  private readonly store: Table<Sealed, string>;
  constructor(
    readonly name: StoreName,
    private readonly database: Dexie,
    private readonly ready: Ready,
  ) {
    this.store = database.table(name);
  }
  async atomic<R>(task: () => Promise<R>) {
    await this.ready();
    if (Dexie.currentTransaction?.db === this.database) return task();
    return this.database.transaction('rw', ['keys', this.name], async () => {
      await this.ready();
      return task();
    });
  }
  async bulkGet(ids: string[]) {
    const keys = await this.ready();
    const hashed = await wait(Promise.all(ids.map((id) => blind(keys, this.name, 'id', id))));
    const records = await this.store.bulkGet(hashed);
    return wait(Promise.all(records.map((row) => (row ? unseal<T>(keys, this.name, row) : undefined))));
  }
  async get(id: string) {
    return (await this.bulkGet([id]))[0];
  }
  private async write(rows: T[], add: boolean) {
    const keys = await this.ready();
    const encrypted = await wait(Promise.all(rows.map((row) => seal(keys, this.name, row))));
    await this.atomic(async () => {
      if ((await this.ready()).cipher !== keys.cipher)
        throw new Error('Library keys changed. Retry the save.');
      if (add) await this.store.bulkAdd(encrypted);
      else await this.store.bulkPut(encrypted);
    });
  }
  bulkPut(rows: T[]) {
    return this.write(rows, false);
  }
  bulkAdd(rows: T[]) {
    return this.write(rows, true);
  }
  put(row: T) {
    return this.bulkPut([row]);
  }
  add(row: T) {
    return this.bulkAdd([row]);
  }
  async update(id: string, changes: Partial<T>) {
    return this.atomic(async () => {
      const row = await this.get(id);
      if (!row) return 0;
      const next = { ...row, ...changes };
      if (primary(this.name, next) !== id) throw new Error('Cannot change a record identifier.');
      await this.put(next);
      return 1;
    });
  }
  async bulkDelete(ids: string[]) {
    const keys = await this.ready();
    return this.atomic(async () => {
      if ((await this.ready()).cipher !== keys.cipher)
        throw new Error('Library keys changed. Retry the deletion.');
      return this.store.bulkDelete(
        await wait(Promise.all(ids.map((id) => blind(keys, this.name, 'id', id)))),
      );
    });
  }
  delete(id: string) {
    return this.bulkDelete([id]);
  }
  async clear() {
    await this.ready();
    await this.atomic(() => this.store.clear());
  }
  async count() {
    await this.ready();
    return this.store.count();
  }
  async toArray() {
    const keys = await this.ready();
    const rows = await this.store.toArray();
    const plain = await wait(Promise.all(rows.map((row) => unseal<T>(keys, this.name, row))));
    return plain.sort((a, b) => cmp(primary(this.name, a), primary(this.name, b)));
  }
  async each(callback: (row: T) => void) {
    for (const row of await this.toArray()) callback(row);
  }
  toCollection() {
    return new Results(this, () => this.toArray());
  }
  orderBy(field: string) {
    return new Results(this, () => this.toCollection().sortBy(field));
  }
  where(field: string) {
    return {
      equals: (value: string) =>
        new Results(this, async () => {
          if (this.name !== 'annotations' || field !== 'url') throw new Error('Unsupported local index.');
          const keys = await this.ready();
          const lookup = await wait(blind(keys, this.name, 'url', value));
          const rows = await this.store.where('lookup').equals(lookup).toArray();
          return wait(Promise.all(rows.map((row) => unseal<T>(keys, this.name, row))));
        }),
      below: (value: number) =>
        new Results(this, async () =>
          (await this.toArray()).filter((row) => {
            const actual = valueAt(row, field);
            return typeof actual === 'number' && actual < value;
          }),
        ),
    };
  }
}

export function createVault(name = 'Gari vault', sources = previousNames) {
  const database = new Dexie(name);
  database.version(1).stores({
    keys: 'id',
    ...Object.fromEntries(names.map((table) => [table, table === 'annotations' ? 'id,lookup' : 'id'])),
  });
  const lock = vaultLock(database, sources);
  const ready = lock.ready;
  return {
    lock,
    table: <T extends object>(name: StoreName) => new VaultTable<T>(name, database, ready),
    close: () => {
      database.close();
      lock.close();
    },
    async transaction<R>(
      mode: 'rw' | 'r',
      ...params: [...tables: { name: string }[], scope: () => Promise<R>]
    ): Promise<R> {
      const scope = params.pop() as () => Promise<R>;
      await ready();
      return database.transaction(mode, ['keys', ...params.map((t) => t.name)], scope);
    },
  };
}
