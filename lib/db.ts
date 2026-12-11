// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Annotation } from './model';
import { createVault } from './vault';

const local = createVault();
export const db = {
  ...local,
  support: local.table<{ id: string; count: number; seen: boolean }>('support'),
  annotations: local.table<Annotation>('annotations'),
  backups: local.table<{ day: string; rows: Annotation[] }>('backups'),
  captures: local.table<{ id: string; url: string; title: string; image: string; created?: number }>(
    'captures',
  ),
  syncState: local.table<{ id: string; update: Uint8Array; pending: Uint8Array[]; owner: string }>(
    'syncState',
  ),
};

const settings = local.table<{ id: string; value: unknown }>('settings');
export async function getSetting<T>(id: string): Promise<T | undefined> {
  return (await settings.get(id))?.value as T | undefined;
}
export function setSetting<T>(id: string, value: T): Promise<void> {
  return settings.put({ id, value });
}
export function deleteSetting(id: string): Promise<void> {
  return settings.delete(id);
}

export const onVaultLock = local.lock.onChange;
export const lockVault = local.lock.lock;
export const noteVaultActivity = local.lock.touch;
export async function isVaultLocked() {
  try {
    return (await local.lock.status()).locked;
  } catch {
    return true;
  }
}
