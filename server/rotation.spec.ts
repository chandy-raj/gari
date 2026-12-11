// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1AuthPrefix } from '../lib/v1-compat';
import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import PocketBase, { BaseAuthStore } from 'pocketbase';
import { chooseCustom } from './account-fixture';
import { isolatedServer } from './isolated.mjs';

// Independently open the wire format, including authenticated post metadata.
// Only the synthetic member profile and this test ever see invitation secrets.
async function read(secret: string, scope: string, packet: string) {
  const bytes = Buffer.from(packet, 'base64');
  const key = await crypto.subtle.importKey('raw', Buffer.from(secret, 'base64'), 'AES-GCM', false, [
    'decrypt',
  ]);
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes.subarray(0, 12),
      additionalData: new TextEncoder().encode(v1AuthPrefix + scope),
    },
    key,
    bytes.subarray(12),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
async function status(call: Promise<unknown>) {
  try {
    await call;
    return 200;
  } catch (error) {
    return (error as { status?: number }).status;
  }
}
test('P-09 a removed offline member cannot read new posts after reconnect, even given their ciphertext', async () => {
  const fixture = await isolatedServer();
  const profiles: BrowserContext[] = [];
  async function device() {
    const folder = resolve('.output/chrome-mv3');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [
        '--disable-background-networking',
        '--disable-sync',
        '--no-first-run',
        '--disable-extensions-except=' + folder,
        '--load-extension=' + folder,
      ],
    });
    profiles.push(context);
    await context.route(/^https?:/, (route) =>
      new URL(route.request().url()).origin === fixture.base ? route.continue() : route.abort(),
    );
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    await page.goto(new URL('/library.html#account', worker.url()).href);
    await chooseCustom(page);
    await page.getByLabel('Sync server').fill(fixture.base);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByLabel('Account email').fill(crypto.randomUUID() + '@example.test');
    await page.getByLabel('Account password').fill(crypto.randomUUID());
    const login = page.waitForResponse((r) =>
      new URL(r.url()).pathname.endsWith('/users/auth-with-password'),
    );
    await page.getByRole('button', { name: 'Create account' }).click();
    const record = await (await login).json();
    const api = new PocketBase(fixture.base, new BaseAuthStore());
    api.authStore.save(record.token, record.record);
    await page.getByRole('button', { name: 'Start sync' }).click();
    await page.getByRole('button', { name: 'My Groups' }).click();
    return { page, api, context };
  }
  async function topic(page: Page, text: string) {
    await page.getByLabel('Topic', { exact: true }).fill(text);
    await page.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page.locator('#shared-groups article').getByText(text, { exact: true })).toBeVisible();
  }
  try {
    const owner = await device(),
      removed = await device(),
      retained = await device();
    const page = owner.page;
    await page.getByLabel('Group name').fill('Wetland review');
    await page.getByRole('button', { name: 'Create group' }).click();
    await page.getByLabel('Invite role').selectOption('editor');
    let prior = '';
    const invite = async (peer?: Page) => {
      await page.getByRole('button', { name: 'Invite', exact: true }).click();
      const field = page.getByLabel('Invite link');
      await expect
        .poll(async () => {
          const next = await field.inputValue();
          return !!next && next !== prior;
        })
        .toBe(true);
      prior = await field.inputValue();
      if (peer) {
        await peer.getByLabel('Invitation', { exact: true }).fill(prior);
        await peer.getByRole('button', { name: 'Join', exact: true }).click();
        await expect(peer.getByText('Editor', { exact: true })).toBeVisible();
      }
      return Object.fromEntries(new URLSearchParams(new URL(prior).hash.slice(1)));
    };
    const first = await invite(removed.page);
    const second = await invite(retained.page);
    const pending = await invite();
    expect(first.secret === second.secret).toBe(false);
    const id = first.id!;
    const path = '/api/gari/groups/' + id;
    const [oldSeat] = await removed.api.collection('memberships').getFullList();
    const former = await read(first.secret!, 'group-keys:' + id + ':' + first.token + ':0', oldSeat!.packet);
    const oldText = 'Observation by the north pool';
    await topic(removed.page, oldText);
    for (const actor of [owner, retained])
      await expect(actor.page.locator('#shared-groups article')).toContainText(oldText);
    const [original] = await removed.api.collection('posts').getFullList();
    expect((await read(former.secret, 'post:' + id + ':' + original!.author, original!.payload)).text).toBe(
      oldText,
    );
    const credit = await page.locator('#shared-groups article strong').innerText();
    expect(await status(removed.api.send(path + '/members', { method: 'GET' }))).toBe(403);
    const roster = await owner.api.send<{ members: { id: string; account: string; slot: string }[] }>(
      path + '/members',
      { method: 'GET' },
    );
    const left = roster.members.find((m) => m.account === removed.api.authStore.record!.id)!;
    const incomplete = {
      epoch: 0,
      payload: Buffer.alloc(64).toString('base64'),
      remove: left.id,
      slot: left.slot,
      remaining: [],
    };
    expect(await status(removed.api.send(path + '/rotate', { method: 'POST', body: incomplete }))).toBe(403);
    expect(await status(owner.api.send(path + '/rotate', { method: 'POST', body: incomplete }))).toBe(400);
    expect((await owner.api.collection('circles').getOne(id)).epoch).toBe(0);
    await removed.context.setOffline(true);
    await page.getByRole('button', { name: 'Manage members' }).click();
    await page.getByRole('button', { name: 'Remove ' + credit, exact: true }).click();
    await page.getByRole('button', { name: 'Remove and rotate key' }).click();
    await expect(page.getByText('Member removed. Group key rotated.', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Invite link')).toHaveCount(0);
    await expect(page.locator('#shared-groups article')).toContainText(oldText);
    const next = 'Reeds after the December freeze';
    await topic(page, next);
    await retained.page.getByRole('button', { name: 'Refresh groups' }).click();
    await expect(retained.page.getByRole('button', { name: 'Refresh groups' })).toBeEnabled();
    const kept = retained.page.locator('#shared-groups article');
    await expect(kept).toHaveCount(2);
    await expect(kept.first()).toContainText(oldText);
    await expect(kept.last()).toContainText(next);
    await topic(retained.page, 'New shoots');
    await expect(page.locator('#shared-groups article').last()).toContainText('New shoots');
    await removed.context.setOffline(false);
    await expect(removed.page.getByLabel('Group', { exact: true })).toHaveCount(0);
    await expect(removed.page.locator('#shared-groups article')).toHaveCount(0);
    await expect(removed.page.getByRole('button', { name: 'Sync now' })).toBeVisible();
    expect((await removed.api.collection('users').authRefresh()).record.id).toBe(left.account);
    expect(await removed.api.collection('memberships').getFullList()).toHaveLength(0);
    expect(await removed.api.collection('posts').getFullList()).toHaveLength(0);
    const fresh = await owner.api.collection('posts').getFullList({ filter: 'epoch = 1' });
    expect(fresh).toHaveLength(2);
    const [keptSeat] = await retained.api.collection('memberships').getFullList();
    const wrapped = 'group-keys:' + id + ':' + second.token + ':1';
    await expect(read(first.secret!, wrapped, keptSeat!.packet)).rejects.toMatchObject({
      name: 'OperationError',
    });
    const now = await read(second.secret!, wrapped, keptSeat!.packet);
    expect(now.secret === former.secret).toBe(false);
    for (const post of fresh) {
      expect(await status(removed.api.collection('posts').getOne(post.id))).toBe(404);
      const scope = 'post:' + id + ':' + post.author + ':1';
      await expect(read(former.secret, scope, post.payload)).rejects.toMatchObject({
        name: 'OperationError',
      });
      expect([next, 'New shoots']).toContain((await read(now.secret, scope, post.payload)).text);
    }
    const stale = { epoch: 0, payload: original!.payload };
    expect(await status(retained.api.send(path + '/post', { method: 'POST', body: stale }))).toBe(400);
    expect(
      await status(removed.api.send(path + '/post', { method: 'POST', body: { ...stale, epoch: 1 } })),
    ).toBe(403);
    expect(
      await status(
        owner.api
          .collection('posts')
          .create({ circle: id, author: owner.api.authStore.record!.id, payload: original!.payload }),
      ),
    ).toBe(400);
    expect((await owner.api.collection('invites').getFullList()).length).toBe(0);
    expect(
      await status(
        removed.api.send('/api/gari/join', {
          method: 'POST',
          body: { token: pending.token, slot: pending.token, circle: id, envelope: oldSeat!.payload },
        }),
      ),
    ).not.toBe(200);
    expect(await removed.api.collection('memberships').getFullList()).toHaveLength(0);
  } finally {
    await Promise.all(profiles.map((p) => p.close()));
    await fixture.close();
  }
});
