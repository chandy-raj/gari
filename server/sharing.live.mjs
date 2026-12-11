// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import PocketBase, { BaseAuthStore } from 'pocketbase';

export async function accessChecks(alice, bob) {
  const anonymous = new PocketBase(alice.baseURL, new BaseAuthStore());
  const owner = alice.authStore.record.id;
  const viewer = bob.authStore.record.id;
  const data = {owner, payload: 'opaque'};
  const share = await alice.collection('shares').create(data);
  assert.equal((await anonymous.collection('shares').getOne(share.id)).payload, 'opaque');
  assert.deepEqual(await anonymous.collection('shares').getFullList(), []);
  await assert.rejects(anonymous.collection('shares').create(data));
  await assert.rejects(bob.collection('shares').delete(share.id));
  await alice.collection('shares').delete(share.id);
  await assert.rejects(anonymous.collection('shares').getOne(share.id));

  const group = await alice.collection('circles').create(data);
  const message = {author: owner, circle: group.id, payload: 'ciphertext'};
  await alice.collection('posts').create(message);
  assert.equal((await bob.collection('posts').getFullList()).length, 0);
  const join = token => bob.send('/api/gari/join', {method:'POST', body:{token, envelope:'wrapped'}});
  const invite = await alice.collection('invites').create({circle: group.id, role:'viewer', token:crypto.randomUUID()});
  await assert.rejects(bob.collection('invites').getOne(invite.id));
  await assert.rejects(join('bogus'));
  await join(invite.token);
  await assert.rejects(join(invite.token));
  assert.equal((await bob.collection('posts').getFullList()).length, 1);
  await assert.rejects(bob.collection('posts').create({...message,author:viewer}));
  await assert.rejects(bob.collection('invites').create({circle:group.id,role:'editor',token:crypto.randomUUID()}));
  const editor = await alice.collection('invites').create({circle:group.id, role:'editor',token:crypto.randomUUID()});
  await join(editor.token);
  await bob.collection('posts').create({...message, author:viewer});
  await assert.rejects(bob.collection('posts').create(message));
  assert.equal((await alice.collection('posts').getFullList()).length, 2);
  await assert.rejects(bob.collection('circles').delete(group.id));
  await alice.collection('circles').delete(group.id);
  assert.equal((await bob.collection('posts').getFullList()).length, 0);
}
