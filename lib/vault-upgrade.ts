// SPDX-License-Identifier: AGPL-3.0-or-later
import { originalVault } from './v1-compat';
import Dexie from 'dexie';
import {
  blind,
  keyField,
  pack,
  primary,
  seal,
  unseal,
  wait,
  type DeviceKeys,
  type Sealed,
} from './vault-codec';

export const previousNames = [originalVault, 'Gari'].flatMap((base) =>
  ['', ' attachments', ' classroom', ' research'].map((part) => base + part),
);
const conflict = () =>
  new Error(
    'Local upgrade conflict. The original data is preserved. Close other tabs and check your backups.',
  );
async function verify(keys: DeviceKeys, name: string, plain: object, record: Sealed | undefined) {
  if (!record) throw conflict();
  const [source, copy] = await Promise.all([
    pack(name, plain),
    unseal(keys, name, record).then((item) => pack(name, item)),
  ]);
  if (source.length !== copy.length || source.some((value, i) => value !== copy[i])) throw conflict();
}

// Keep a version-change transaction on the source until an independent, committed
// readback from the new database succeeds. No other source writer can race deletion.
async function move(source: string, version: number, target: Dexie, keys: DeviceKeys) {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(source, version + 1);
    let failed: unknown;
    let retired = false;
    request.onblocked = () => {
      failed = conflict();
      reject(failed);
    };
    request.onerror = () => reject(failed ?? request.error);
    request.onsuccess = () => {
      request.result.close();
      if (!retired) {
        reject(conflict());
        return;
      }
      const drop = indexedDB.deleteDatabase(source);
      drop.onsuccess = () => resolve();
      drop.onerror = () => reject(drop.error);
      drop.onblocked = () => reject(conflict());
    };
    request.onupgradeneeded = () => {
      const transaction = request.transaction!;
      const names = Array.from(request.result.objectStoreNames);
      if (failed || names.some((n) => n === 'keys' || !target.tables.some((t) => t.name === n))) {
        failed = conflict();
        transaction.abort();
        return;
      }
      if (!names.length) {
        retired = true;
        return;
      }
      let complete = false;
      function keepAlive() {
        // Only an active IDB event handler may drop object stores.
        if (failed) {
          transaction.abort();
          return;
        }
        if (complete) {
          for (const name of names) request.result.deleteObjectStore(name);
          retired = true;
          return;
        }
        transaction.objectStore(names[0]!).count().onsuccess = keepAlive;
      }
      keepAlive();
      const reads = names.map(
        (name) =>
          new Promise<[string, object[]]>((ok, fail) => {
            const old = transaction.objectStore(name);
            if (old.keyPath !== keyField(name)) {
              fail(conflict());
              return;
            }
            const scan = old.getAll();
            scan.onsuccess = () => ok([name, scan.result]);
            scan.onerror = () => fail(scan.error);
          }),
      );
      void Promise.all(reads)
        .then(async (entries) => {
          const copy = async (write: boolean) => {
            for (const [name, rows] of entries) {
              const store = target.table<Sealed, string>(name);
              let checked = 0;
              for (let i = 0; i < rows.length; i += 256) {
                const batch = rows.slice(i, i + 256);
                const ids = await wait(
                  Promise.all(batch.map((r) => blind(keys, name, 'id', primary(name, r)))),
                );
                const existing = await store.bulkGet(ids);
                const add: Sealed[] = [];
                await wait(
                  Promise.all(
                    batch.map(async (r, j) => {
                      if (write && !existing[j]) add.push(await seal(keys, name, r));
                      else await verify(keys, name, r, existing[j]);
                    }),
                  ),
                );
                if (add.length) await store.bulkAdd(add);
                checked += batch.length;
              }
              if (!write && (checked !== rows.length || (await store.count()) < checked)) throw conflict();
            }
          };
          await target.transaction('rw', names, () => copy(true));
          await target.transaction('r', names, () => copy(false));
          complete = true;
        })
        .catch((error) => {
          failed = error;
        });
    };
  });
}
export async function upgrade(target: Dexie, keys: DeviceKeys, sources: string[]) {
  if (!sources.length) return;
  const list = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : undefined;
  for (const name of sources) {
    const entry = list?.find((db) => db.name === name);
    if (list && !entry) continue;
    if (!list && !(await Dexie.exists(name))) continue;
    let version = entry?.version;
    if (!version) {
      const current = new Dexie(name);
      await current.open();
      version = current.backendDB().version;
      current.close();
    }
    await move(name, version, target, keys);
  }
}
