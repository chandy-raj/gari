// SPDX-License-Identifier: AGPL-3.0-or-later
import Dexie from 'dexie';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { blind, generateKeys, pack, seal, unseal, wait, type DeviceKeys, type Sealed } from './vault-codec';
import { upgrade } from './vault-upgrade';

type Header = { id: 'device'; check: Sealed; epoch?: string };
type Protected = Header & {
  version: 1;
  epoch: string;
  minutes: number;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  box: ArrayBuffer;
};
type Device = (Header & DeviceKeys) | Protected;
const protectedKey = (record: Device): record is Protected => 'version' in record;
const invalid = () => Error('Device key unavailable. Keep this profile and restore a backup.');
const locked = () => Error('Library locked.');
const incorrect = () => Error('Incorrect passphrase or damaged key.');
const encoder = new TextEncoder();
const durations = [1, 5, 15, 30, 60];
async function check(keys: DeviceKeys, header: Header) {
  if (keys.cipher?.extractable !== false || keys.index?.extractable !== false) throw invalid();
  const data = await unseal<{ id: string }>(keys, 'keys', header.check);
  if (data.id !== 'device' || (await blind(keys, 'keys', 'id', 'device')) !== header.check.id)
    throw invalid();
}
async function wrapKey(passphrase: string, salt: Uint8Array) {
  const password = encoder.encode(passphrase.normalize('NFC'));
  try {
    const derived = await argon2idAsync(password, salt, {
      m: 19456,
      t: 2,
      p: 1,
      dkLen: 32,
      version: 0x13,
      asyncTick: 8,
    });
    try {
      return await crypto.subtle.importKey('raw', derived, 'AES-GCM', false, ['encrypt', 'decrypt']);
    } finally {
      derived.fill(0);
    }
  } finally {
    password.fill(0);
  }
}
const aad = (minutes: number) => encoder.encode('gari-lock-v1/' + minutes);
async function importKeys(raw: Uint8Array<ArrayBuffer>) {
  if (raw.length !== 64) throw invalid();
  return {
    cipher: await crypto.subtle.importKey('raw', raw.subarray(0, 32), 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]),
    index: await crypto.subtle.importKey('raw', raw.subarray(32), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
    ]),
  };
}
async function protect(passphrase: string, minutes: number) {
  if (!durations.includes(minutes) || passphrase.trim().length < 12)
    throw Error('Use at least 12 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapping = await wrapKey(passphrase, salt);
  const raw = crypto.getRandomValues(new Uint8Array(64));
  try {
    const keys = await importKeys(raw);
    const box = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad(minutes) },
      wrapping,
      raw,
    );
    const header: Protected = {
      id: 'device',
      version: 1,
      epoch: crypto.randomUUID(),
      minutes,
      salt,
      iv,
      box,
      check: await seal(keys, 'keys', { id: 'device' }),
    };
    const reread = await unwrap(header, passphrase);
    return { keys: reread, header };
  } finally {
    raw.fill(0);
  }
}
async function unwrap(header: Protected, passphrase: string) {
  if (
    header.version !== 1 ||
    !durations.includes(header.minutes) ||
    header.salt.length !== 16 ||
    header.iv.length !== 12 ||
    header.box.byteLength !== 80
  )
    throw invalid();
  const key = await wrapKey(passphrase, header.salt);
  try {
    const raw = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: header.iv, additionalData: aad(header.minutes) },
        key,
        header.box,
      ),
    );
    try {
      const keys = await importKeys(raw);
      await check(keys, header);
      return keys;
    } finally {
      raw.fill(0);
    }
  } catch {
    throw incorrect();
  }
}

async function initial(database: Dexie) {
  return database.transaction('rw', database.tables, async () => {
    const store = database.table<Device, string>('keys');
    const saved = await store.get('device');
    if (saved) {
      if (!protectedKey(saved)) await wait(check(saved, saved));
      else if (saved.version !== 1 || !saved.epoch || !durations.includes(saved.minutes)) throw invalid();
      return saved;
    }
    for (const table of database.tables) if (await table.count()) throw invalid();
    const keys = await wait(generateKeys());
    const header: Device = {
      id: 'device',
      ...keys,
      epoch: crypto.randomUUID(),
      check: await wait(seal(keys, 'keys', { id: 'device' })),
    };
    await store.add(header);
    return header;
  });
}

// Legacy default keys are non-extractable, so enabling protection must rotate
// both the content key and the keyed indexes. All stores switch or none do.
async function rotate(
  database: Dexie,
  previous: Device,
  oldKeys: DeviceKeys,
  next: Device,
  keys: DeviceKeys,
) {
  await database.transaction('rw', database.tables, async () => {
    const store = database.table<Device, string>('keys');
    const current = await store.get('device');
    if (!current || current.epoch !== previous.epoch) throw locked();
    await wait(check(oldKeys, current));
    for (const table of database.tables) {
      if (table.name === 'keys') continue;
      const rows = (await table.toArray()) as Sealed[];
      await table.clear();
      for (let i = 0; i < rows.length; i += 128) {
        const source = rows.slice(i, i + 128);
        const plain = await wait(Promise.all(source.map((row) => unseal(oldKeys, table.name, row))));
        const sealed = await wait(Promise.all(plain.map((row) => seal(keys, table.name, row))));
        await table.bulkAdd(sealed);
        const verified = (await table.bulkGet(sealed.map((row) => row.id))) as Sealed[];
        await wait(
          Promise.all(
            verified.map(async (row, j) => {
              const a = await pack(table.name, plain[j]!);
              const b = await pack(table.name, await unseal(keys, table.name, row));
              if (a.length !== b.length || a.some((byte, k) => byte !== b[k])) throw invalid();
            }),
          ),
        );
      }
      if ((await table.count()) !== rows.length) throw invalid();
    }
    await store.put(next);
    const stored = await store.get('device');
    if (!stored || stored.epoch !== next.epoch) throw invalid();
    await wait(check(keys, stored));
  });
}
export function vaultLock(database: Dexie, sources: string[]) {
  const store = database.table<Device, string>('keys');
  const subscribers = new Set<(locked: boolean) => void>();
  const broadcast =
    typeof BroadcastChannel !== 'undefined' &&
    typeof indexedDB !== 'undefined' &&
    typeof location !== 'undefined'
      ? new BroadcastChannel(database.name + ':access-v1')
      : null;
  let starting: Promise<void> | undefined;
  let header: Device | undefined;
  let active: DeviceKeys | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let until = 0;
  let lastSent = 0;
  let receive: (() => void) | undefined;
  const exclusive = async <R>(task: () => Promise<R>): Promise<R> =>
    globalThis.navigator?.locks ? await navigator.locks.request(database.name + ' upgrade', task) : task();
  function signal(value: boolean) {
    for (const listener of subscribers) listener(value);
  }
  function forget() {
    active = undefined;
    until = 0;
    clearTimeout(timer);
  }
  function arm(expiry: number) {
    clearTimeout(timer);
    until = expiry;
    timer = setTimeout(
      () => {
        if (Date.now() >= until) void lock().catch(() => {});
        else arm(until);
      },
      Math.max(1, expiry - Date.now()),
    );
    if (typeof timer === 'object') timer.unref?.();
  }
  async function initialize() {
    await exclusive(async () => {
      await database.open();
      header = await initial(database);
      if (!protectedKey(header)) {
        await upgrade(database, header, sources);
        active = header;
      }
    });
    if (header && protectedKey(header) && broadcast && !active) {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 180);
        receive = () => {
          clearTimeout(timeout);
          resolve();
        };
        broadcast.postMessage({ kind: 'request', epoch: header!.epoch });
      });
      receive = undefined;
    }
  }
  const start = () => (starting ??= initialize());
  async function refresh() {
    const current = await store.get('device');
    if (!current) throw invalid();
    if (header?.epoch !== current.epoch || !header || protectedKey(header) !== protectedKey(current)) {
      forget();
      header = current;
      if (!protectedKey(current)) {
        await wait(check(current, current));
        active = current;
      }
      signal(!active);
    }
    return current;
  }
  async function status() {
    await start();
    const current = await refresh();
    if (active && protectedKey(current) && Date.now() >= until) {
      forget();
      signal(true);
      if (!Dexie.currentTransaction) await lock();
    }
    return {
      enabled: protectedKey(current),
      locked: !active,
      minutes: protectedKey(current) ? current.minutes : 5,
    };
  }
  async function ready() {
    if ((await status()).locked || !active) throw locked();
    return active;
  }
  async function lock() {
    await start();
    if (!header || !protectedKey(header)) return;
    const epoch = header.epoch;
    forget();
    signal(true);
    broadcast?.postMessage({ kind: 'lock', epoch });
    await database.transaction('rw', 'keys', async () => {
      const current = await store.get('device');
      if (!current || !protectedKey(current) || current.epoch !== epoch) return;
      const next = { ...current, epoch: crypto.randomUUID() };
      await store.put(next);
      header = next;
    });
    broadcast?.postMessage({ kind: 'refresh' });
  }
  function touch() {
    if (!header || !protectedKey(header) || !active) return;
    const now = Date.now();
    if (now >= until) {
      void lock().catch(() => {});
      return;
    }
    arm(now + header.minutes * 60000);
    if (now - lastSent > 500) {
      lastSent = now;
      broadcast?.postMessage({ kind: 'activity', epoch: header.epoch, until });
    }
  }
  if (broadcast)
    broadcast.onmessage = (event) => {
      const message = event.data;
      if (!message || typeof message !== 'object') return;
      if (message.kind === 'lock' && header?.epoch === message.epoch) {
        forget();
        signal(true);
        return;
      }
      if (message.kind === 'refresh') {
        if (starting)
          void start()
            .then(refresh)
            .catch(() => {
              forget();
              signal(true);
            });
        return;
      }
      if (!header || !protectedKey(header) || message.epoch !== header.epoch) {
        if (message.kind === 'session' && starting)
          void start()
            .then(refresh)
            .then(() => {
              if (header && protectedKey(header) && header.epoch === message.epoch)
                broadcast.postMessage({ kind: 'request', epoch: header.epoch });
            })
            .catch(() => {});
        return;
      }
      if (message.kind === 'request' && active && Date.now() < until) {
        broadcast.postMessage({ kind: 'session', epoch: header.epoch, until, keys: active });
      }
      if (message.kind === 'activity' && active && Date.now() < until && message.until > until)
        arm(Math.min(message.until, Date.now() + header.minutes * 60000));
      if (message.kind === 'session' && message.until > Date.now() && !active) {
        const expected = header;
        void check(message.keys, expected)
          .then(async () => {
            const current = await store.get('device');
            if (
              !current ||
              current.epoch !== expected.epoch ||
              header !== expected ||
              message.until <= Date.now()
            )
              return;
            active = message.keys;
            arm(Math.min(message.until, Date.now() + expected.minutes * 60000));
            receive?.();
            signal(false);
          })
          .catch(() => {});
      }
    };
  async function enable(passphrase: string, minutes: number) {
    const previousKeys = await ready();
    const previous = header!;
    if (protectedKey(previous)) throw Error('App lock is already enabled.');
    const next = await protect(passphrase, minutes);
    await exclusive(() => rotate(database, previous, previousKeys, next.header, next.keys));
    forget();
    header = next.header;
    signal(true);
    broadcast?.postMessage({ kind: 'refresh' });
  }
  async function unlock(passphrase: string) {
    await start();
    const expected = await refresh();
    if (!protectedKey(expected)) return;
    const keys = await unwrap(expected, passphrase);
    await exclusive(async () => {
      const current = await store.get('device');
      if (!current || current.epoch !== expected.epoch) throw locked();
      await upgrade(database, keys, sources);
      header = expected;
      active = keys;
      arm(Date.now() + expected.minutes * 60000);
    });
    broadcast?.postMessage({ kind: 'session', epoch: expected.epoch, until, keys });
    signal(false);
  }
  async function disable(passphrase: string) {
    await ready();
    const old = header!;
    if (!protectedKey(old)) return;
    const original = await unwrap(old, passphrase);
    const keys = await generateKeys();
    const next: Device = {
      ...keys,
      id: 'device',
      epoch: crypto.randomUUID(),
      check: await seal(keys, 'keys', { id: 'device' }),
    };
    await exclusive(() => rotate(database, old, original, next, keys));
    forget();
    header = next;
    active = keys;
    signal(false);
    broadcast?.postMessage({ kind: 'refresh' });
  }
  return {
    ready,
    status,
    enable,
    disable,
    unlock,
    lock,
    touch,
    onChange(listener: (blocked: boolean) => void) {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    close() {
      forget();
      header = undefined;
      starting = undefined;
      broadcast?.close();
      subscribers.clear();
    },
  };
}
