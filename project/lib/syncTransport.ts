// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1ReplayContext } from './v1-compat';
import PocketBase, { BaseAuthStore } from 'pocketbase';
import type { db } from './db';
import { decrypt, encrypt, importSecret, reconcile, validateServer } from './sync';

export function accountClient(server: string) {
  // Never store bearer tokens in localStorage. Closing the tab locks sync.
  const client=new PocketBase(validateServer(server),new BaseAuthStore());
  client.beforeSend=(url,options)=>({url,options:{...options,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'}});
  return client;
}

export async function connectVault(client: PocketBase, secret: string, storage: typeof db) {
  const owner = client.authStore.record?.id;
  if (!owner || !client.authStore.isValid) throw new Error('Sign in again.');
  const scope = client.baseURL + '/' + owner;
  const { key, verifier } = await importSecret(secret);
  const vaults = client.collection('vaults');
  const [existing] = await vaults.getFullList();
  if (!existing) await vaults.create({ owner, verifier });
  else if (existing.verifier !== verifier) throw new Error('Sync key did not match.');
  const changes = client.collection('changes');
  // A private batch identifier makes retries deterministic without publishing a
  // predictable hash of the plaintext. Each upload still uses a random AES nonce.
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret.trim()),
    'HKDF', false, ['deriveKey']);
  const signing = await crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode(owner),
    info: new TextEncoder().encode(v1ReplayContext),
  }, material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const seen = new Set<string>();
  async function sync() {
    if (client.authStore.record?.id !== owner || !client.authStore.isValid) throw new Error('Sign in again.');
    const records = await changes.getFullList({ sort: 'created,id' });
    const batches = new Set<string>(records.map(record => record.batch));
    const remote = await Promise.all(records.filter(record => !seen.has(record.id))
      .map(record => decrypt(key, owner + ':' + record.batch, record.payload)));
    // Capture the newest local edits only after the network read. Atomically
    // persist our new common ancestor, pending local patch and merged rows.
    const { pending, count, changed } = await storage.transaction('rw', storage.annotations, storage.syncState, async () => {
      const saved = await storage.syncState.get('library');
      if (saved && saved.owner !== scope) throw new Error('This library is linked to a different account.');
      const rows = await storage.annotations.toArray();
      const result = reconcile(saved?.update, rows, remote);
      const pending = saved?.pending ?? [];
      if (result.patch) pending.push(result.patch);
      const current = new Map(rows.map(row => [row.id, row]));
      const edits = result.rows.filter(row => JSON.stringify(row) !== JSON.stringify(current.get(row.id)));
      for (const row of result.rows) current.delete(row.id);
      if (edits.length) await storage.annotations.bulkPut(edits);
      if (current.size) await storage.annotations.bulkDelete([...current.keys()]);
      if (!saved || result.patch || remote.length) {
        await storage.syncState.put({id: 'library', owner: scope, update: result.update, pending});
      }
      return { pending, count: result.rows.length, changed: !!(edits.length || current.size) };
    });
    for (const record of records) seen.add(record.id);
    for (const patch of pending) {
      const mac = await crypto.subtle.sign('HMAC', signing, patch.slice());
      const batch = Array.from(new Uint8Array(mac), byte => byte.toString(16).padStart(2, '0')).join('');
      if (batches.has(batch)) continue;
      const payload = await encrypt(key, owner + ':' + batch, patch);
      const record = await changes.create({owner, batch, payload});
      seen.add(record.id);
    }
    if (pending.length) {
      await storage.transaction('rw', storage.syncState, async () => {
        const state = await storage.syncState.get('library');
        if (state?.owner === scope) {
          // Retain any edits enqueued during network I/O.
          const outstanding = state.pending.filter(item => !pending.some(sent =>
            item.length === sent.length && item.every((byte, index) => byte === sent[index])));
          await storage.syncState.update('library', { pending: outstanding });
        }
      });
    }
    return {count, changed};
  }
  return () => globalThis.navigator?.locks
    ? navigator.locks.request('gari-sync:' + scope, sync)
    : sync();
}
