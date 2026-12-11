// SPDX-License-Identifier: AGPL-3.0-or-later
import {chooseCustom} from './account-fixture';
import {test,expect,chromium,type BrowserContext} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {isolatedServer} from './isolated.mjs';
import PocketBase, {BaseAuthStore} from 'pocketbase';

test('manage a second device and authenticate with one-use local email links', async () => {
  const fixture = await isolatedServer();
  const contexts:BrowserContext[] = [];
  const email = 'synthetic@example.test';
  const password = crypto.randomUUID();
  async function device(){
    const folder=resolve('.output/chrome-mv3');
    const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[
      '--disable-extensions-except='+folder,'--load-extension='+folder,
    ]});
    contexts.push(context);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page=await context.newPage();
    await page.goto(new URL('/library.html#account',worker.url()).href);
    await chooseCustom(page);
    await page.getByLabel('Sync server').fill(fixture.base);
    await page.getByRole('button',{name:'Connect',exact:true}).click();
    await page.getByLabel('Account email').fill(email);
    return page;
  }
  try {
    const seed = new PocketBase(fixture.base,new BaseAuthStore());
    await seed.collection('users').create({email,password,passwordConfirm:password});
    await seed.collection('users').requestVerification(email);
    const verification = join(fixture.temp,'test-message.html.verify');
    await expect.poll(async () => (await readFile(verification,'utf8').catch(() => '')).includes('confirm-verification/')).toBe(true);
    const token = (await readFile(verification,'utf8')).match(/confirm-verification\/([a-zA-Z0-9._-]+)/)![1]!;
    await seed.collection('users').confirmVerification(token);
    const second = await device();
    await second.getByRole('button',{name:'Email link'}).click();
    await expect(second.getByText('Check your email.')).toBeVisible();
    const capture = join(fixture.temp,'test-message.html');
    await expect.poll(async () => (await readFile(capture,'utf8').catch(() => '')).includes('#gari-login=')).toBe(true);
    const html = await readFile(capture,'utf8');
    const link = new URL(html.match(/href="([^"]+)"/)![1]!);
    expect(link.origin).toBe(fixture.base);
    expect(link.search).toBe('');
    const landing = await second.context().newPage();
    await landing.goto(link.href);
    await expect(second.getByLabel('Sync key',{exact:true})).toHaveValue(/.{44}/);
    const key = await second.getByLabel('Sync key',{exact:true}).inputValue();
    await second.getByRole('button',{name:'Start sync'}).click();
    await expect(second.getByText('0 synced')).toBeVisible();
    const [id, pin] = link.hash.slice('#gari-login='.length).split('.');
    const replay = new PocketBase(fixture.base, new BaseAuthStore());
    await expect(replay.collection('users').authWithOTP(id!,pin!)).rejects.toThrow();
    const first = await device();
    await first.getByLabel('Account password').fill(password);
    await first.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(first.getByLabel('Sync key',{exact:true})).toBeVisible();
    await first.getByLabel('Sync key',{exact:true}).fill(key);
    await first.getByRole('button',{name:'Start sync'}).click();
    await first.getByRole('button',{name:'Devices',exact:true}).click();
    await expect(first.getByText('This device',{exact:true})).toBeVisible();
    await first.getByRole('button',{name:'Revoke device'}).click();
    await expect(first.getByRole('button',{name:'Revoke device'})).toHaveCount(0);
    await second.getByRole('button',{name:'Sync now'}).click();
    await expect(second.getByText('Session ended.')).toBeVisible();
    await first.getByRole('button',{name:'Sign out',exact:true}).click();
    await expect(first.getByRole('button',{name:'Connect',exact:true})).toBeVisible();
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await fixture.close();
  }
});
