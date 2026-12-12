// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import PocketBase, {BaseAuthStore} from 'pocketbase';

export async function checkDevices(base) {
  const first = new PocketBase(base,new BaseAuthStore());
  const second = new PocketBase(base,new BaseAuthStore());
  const stranger = new PocketBase(base,new BaseAuthStore());
  const email = 'isolated-sessions@example.test';
  const password = crypto.randomUUID();
  await first.collection('users').create({email,password,passwordConfirm:password});
  await first.collection('users').authWithPassword(email,password);
  await second.collection('users').authWithPassword(email,password);
  const path = '/api/gari/devices';
  const records = await first.send(path,{method:'GET'});
  assert.equal(records.length,2);
  assert.equal(records.filter(item => item.current).length,1);
  const other = records.find(item => !item.current);
  assert.deepEqual(Object.keys(other).sort(), ['current','id','label','seen']);
  await assert.rejects(stranger.send(path,{method:'GET'}));
  const previous = new PocketBase(base,new BaseAuthStore());
  previous.authStore.save(second.authStore.token,second.authStore.record);
  await second.collection('users').authRefresh();
  await assert.rejects(previous.collection('users').authRefresh());
  assert.equal((await second.send(path,{method:'GET'})).find(item => item.current).id, other.id);
  await first.send(path+'/'+other.id,{method:'DELETE'});
  await assert.rejects(second.collection('changes').getFullList());
  await assert.rejects(second.collection('users').authRefresh());
  assert.equal((await first.send(path,{method:'GET'})).length,1);
  await first.send(path+'/current',{method:'DELETE'});
  await assert.rejects(first.send(path,{method:'GET'}));
  console.log('Device isolation, rotation, refresh rejection and server-side sign-out passed.');
}
