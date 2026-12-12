// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'preact/hooks';
import type PocketBase from 'pocketbase';
import { encrypt, decrypt, generateSecret, importSecret } from './sync';

type Keys = { secret: string; past: string[] };
export type Group = Keys & { id: string; name: string; role: 'owner' | 'editor' | 'viewer' };
type Member = { id: string; account: string; slot: string; wrapping: string; role: 'editor' | 'viewer' };
type Roster = { epoch: number; members: Member[] };
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const unseal = async (key: CryptoKey, aad: string, data: string) =>
  JSON.parse(new TextDecoder().decode(await decrypt(key, aad, data)));
const wrapContext = (id: string, slot: string) => 'group-wrap:' + id + ':' + slot;
const packetContext = (id: string, slot: string, epoch: number) =>
  'group-keys:' + id + ':' + slot + ':' + epoch;
export const postContext = (id: string, author: string, epoch: number) =>
  'post:' + id + ':' + author + (epoch ? ':' + epoch : '');

export async function memberCredit(group: string, author: string) {
  const digest = await crypto.subtle.digest('SHA-256', bytes(['gari-member-v1', group, author]));
  return (
    'Member ' + Array.from(new Uint8Array(digest, 0, 6), (n) => n.toString(16).padStart(2, '0')).join('')
  );
}
export function verifyKeys(value: Keys, epoch: number): Keys {
  const past = value.past ?? [];
  if (
    !Array.isArray(past) ||
    past.length !== epoch ||
    ![...past, value.secret].every((key) => typeof key === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(key))
  )
    throw Error('Could not verify the group key history.');
  return { past, secret: value.secret };
}
export async function openMembership(
  details: Group & { slot?: string },
  row: { packet?: string; epoch?: number; slot?: string },
): Promise<Group> {
  if ((details.slot || '') !== (row.slot || '')) throw Error('Group invitation mismatch.');
  if (!details.slot) return { ...details, ...verifyKeys(details, row.epoch || 0) };
  const { key } = await importSecret(details.secret);
  const epoch = row.epoch || 0;
  const value = await unseal(key, packetContext(details.id, details.slot, epoch), row.packet!);
  return { ...details, ...verifyKeys(value, epoch) };
}

// The URL fragment contains an independent random secret for this invitation.
// It never contains an owner vault key. Each retained account can unwrap only
// its own encrypted key history even if every other member knows the old group key.
export async function makeInvite(client: PocketBase, vault: CryptoKey, group: Group, role: string) {
  const token = crypto.randomUUID();
  const secret = generateSecret();
  const epoch = group.past.length;
  const wrapping = await encrypt(vault, wrapContext(group.id, token), bytes(secret));
  const { key } = await importSecret(secret);
  const packet = await encrypt(
    key,
    packetContext(group.id, token, epoch),
    bytes({ secret: group.secret, past: group.past }),
  );
  const invite = await client
    .collection('invites')
    .create({ circle: group.id, role, token, epoch, wrapping, packet });
  if (invite.packet !== packet || invite.wrapping !== wrapping || invite.epoch !== epoch) {
    await client.collection('invites').delete(invite.id);
    throw Error('Update the server before inviting members.');
  }
  const params = new URLSearchParams({ token, id: group.id, role, name: group.name, secret, v: '2' });
  return client.baseURL + '/join.html#' + params.toString();
}

export function GroupMembers({
  client,
  vault,
  group,
  refresh,
}: {
  client: PocketBase;
  vault: CryptoKey;
  group: Group;
  refresh: () => Promise<void>;
}) {
  const [members, setMembers] = useState<(Member & { credit: string })[]>();
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const path = '/api/gari/groups/' + group.id;
  const epoch = group.past.length;
  async function load() {
    setMembers(undefined);
    setPending('');
    setStatus('');
    setBusy(true);
    try {
      const list = await client.send<Roster>(path + '/members', { method: 'GET' });
      if (list.epoch !== epoch) throw Error();
      setMembers(
        await Promise.all(
          list.members.map(async (m) => ({ ...m, credit: await memberCredit(group.id, m.account) })),
        ),
      );
    } catch {
      setStatus('Could not verify the group. Refresh groups and try again.');
    } finally {
      setBusy(false);
    }
  }
  async function rotate(removed: Member) {
    if (!members || busy || pending !== removed.id) return;
    const keep = members.filter((member) => member.id !== removed.id);
    if (keep.some((m) => !m.wrapping || !m.slot)) {
      setStatus(
        'Re-invite the remaining legacy members and have them join before removing this member. No keys changed.',
      );
      return;
    }
    setBusy(true);
    setStatus('');
    try {
      const next = { past: [...group.past, group.secret], secret: generateSecret() };
      const payload = await encrypt(
        vault,
        'membership:' + client.authStore.record!.id,
        bytes({ name: group.name, ...next }),
      );
      const remaining = await Promise.all(
        keep.map(async (m) => {
          const wrap = await unseal(vault, wrapContext(group.id, m.slot), m.wrapping);
          const { key } = await importSecret(wrap);
          const packet = await encrypt(key, packetContext(group.id, m.slot, epoch + 1), bytes(next));
          return { id: m.id, slot: m.slot, packet };
        }),
      );
      await client.send(path + '/rotate', {
        method: 'POST',
        body: { epoch, payload, remaining, remove: removed.id, slot: removed.slot },
      });
      setMembers(undefined);
      setPending('');
      await refresh();
    } catch {
      setMembers(undefined);
      setPending('');
      setStatus('Could not confirm removal. Refresh groups and check membership before posting.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Group members">
      <button disabled={busy} onClick={() => void load()}>
        Manage members
      </button>
      {members && !members.length && <p>No other members.</p>}
      {members?.map((m) => (
        <div key={m.id} class="controls">
          <span>
            {m.credit} · {m.role}
            {m.wrapping ? '' : ' · legacy invitation'}
          </span>
          {pending === m.id ? (
            <>
              <p>
                Removing this member rotates the key and cancels unused invitations. Remaining members keep
                earlier messages. Copies already read cannot be recalled.
              </p>
              <button disabled={busy} onClick={() => void rotate(m)}>
                Remove and rotate key
              </button>
              <button disabled={busy} onClick={() => setPending('')}>
                Cancel removal
              </button>
            </>
          ) : (
            <button disabled={busy} aria-label={'Remove ' + m.credit} onClick={() => setPending(m.id)}>
              Remove
            </button>
          )}
        </div>
      ))}
      {status && <output role="status">{status}</output>}
    </section>
  );
}
