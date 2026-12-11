// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1ServerKey } from '../lib/v1-compat';
import { test, expect, chromium, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'vite';
import PocketBase, { BaseAuthStore } from 'pocketbase';
import { openSettings, back } from '../e2e/v2-navigation';
import { isolatedServer } from './isolated.mjs';

async function delivered(temp: string, previous = '') {
  const file = join(temp, 'test-message.html.code');
  let text = '';
  await expect
    .poll(async () => {
      text = await readFile(file, 'utf8').catch(() => '');
      return text !== previous && /<strong>\d{8}<\/strong>/.test(text);
    })
    .toBe(true);
  expect(text).not.toMatch(/<img|<a |https?:|tracking/i);
  return { text, code: text.match(/<strong>(\d{8})<\/strong>/)![1]! };
}
async function configuredLibrary(page: Page, base: string, optIn=true) {
  // Compile the same library with an ephemeral endpoint, entirely in memory.
  const bundle = await build({
    configFile: false,
    logLevel: 'error',
    base: '/app/',
    root: resolve('entrypoints/library'),
    publicDir: false,
    define: { 'import.meta.env.WXT_GARI_SYNC_URL': JSON.stringify(base) },
    build: { write: false },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!result || !('output' in result)) throw new Error('Missing web build.');
  await page.route(base + '/app/**', async (route) => {
    const name = new URL(route.request().url()).pathname.slice('/app/'.length) || 'index.html';
    if (name === 'quill.svg' || name === 'quill-light.svg') {
      return route.fulfill({ contentType: 'image/svg+xml', body: await readFile(join('public', name)) });
    }
    const item = result.output.find((chunk) => chunk.fileName === name);
    if (!item) return route.fulfill({ status: 404 });
    const contentType = name.endsWith('.js')
      ? 'text/javascript'
      : name.endsWith('.css')
        ? 'text/css'
        : name.endsWith('.html')
          ? 'text/html'
          : 'application/octet-stream';
    await route.fulfill({ contentType, body: item.type === 'chunk' ? item.code : Buffer.from(item.source) });
  });
  await page.goto(base + '/app/#account');
  await expect(page.getByRole('button',{name:'Sign in by email',exact:true})).toBeVisible();
  if(optIn)await page.getByRole('button',{name:'Sign in by email',exact:true}).click();
}
test('configured email signup and returning sign-in use only a one-time numeric code', async ({
  page,
}, info) => {
  const fixture = await isolatedServer();
  const requests: string[] = [];
  const metadata: Promise<boolean>[] = [];
  await page.context().addCookies([{ url: fixture.base, name: 'unrelated', value: 'do-not-send' }]);
  page.on('request', (req) => {
    if (req.url().startsWith(fixture.base + '/api/gari/email/'))
      metadata.push(req.allHeaders().then((headers) => !headers.cookie && !headers.referer));
  });
  page.on('request', (request) => {
    if (request.url().startsWith(fixture.base + '/api/')) requests.push(request.url());
  });
  const email = 'email-flow@example.test';
  const db = new DatabaseSync(join(fixture.temp, 'data.db'), { readOnly: true });
  try {
    await configuredLibrary(page, fixture.base);
    await expect(page.getByLabel('Sync server')).toHaveCount(0);
    await expect(page.getByLabel('Account password')).toHaveCount(0);
    const address = page.getByLabel('Account email');
    const send = page.getByRole('button', { name: 'Send code', exact: true });
    const verify = page.getByRole('button', { name: 'Verify code', exact: true });
    const input = page.getByLabel('Email code', { exact: true });
    await address.fill(email);
    expect(requests).toEqual([]);
    await send.click();
    await expect(input).toBeVisible();
    await page.screenshot({ path: info.outputPath('email-code.png'), fullPage: true });
    const first = await delivered(fixture.temp);
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get()!.n).toBe(0);
    await input.fill(first.code === '00000000' ? '11111111' : '00000000');
    await verify.click();
    await expect(page.getByText('Incorrect or expired code.')).toBeVisible();
    await input.fill(first.code);
    await verify.click();
    const key = page.getByLabel('Sync key', { exact: true });
    await expect(key).toHaveValue(/.{44}/);
    expect(db.prepare('SELECT COUNT(*) AS n FROM users WHERE verified = 1').get()!.n).toBe(1);
    const secret = await key.inputValue();
    await page.getByRole('button', { name: 'Start sync' }).click();
    await expect(page.getByText('0 synced')).toBeVisible();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await address.fill(email);
    await send.click();
    const second = await delivered(fixture.temp, first.text);
    await page.getByRole('button', { name: 'Resend code', exact: true }).click();
    const third = await delivered(fixture.temp, second.text);
    await input.fill(third.code);
    await verify.click();
    await expect(key).toHaveValue('');
    await key.fill(secret);
    await page.getByRole('button', { name: 'Start sync' }).click();
    await expect(page.getByText('0 synced')).toBeVisible();
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get()!.n).toBe(1);
    expect(metadata.length).toBeGreaterThanOrEqual(5);
    expect((await Promise.all(metadata)).every(Boolean)).toBe(true);
    for (const url of requests) expect(url.includes(email) || url.includes(third.code)).toBe(false);
  } finally {
    db.close();
    await fixture.close();
  }
});

test('email challenges expire, supersede older requests, resist guessing and never disclose account presence', async () => {
  const fixture = await isolatedServer();
  const database = new DatabaseSync(join(fixture.temp, 'data.db'));
  const call = (route: string, body: object) =>
    fetch(fixture.base + '/api/gari/email/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const email = 'first-login@example.test';
  const send = async () => {
    const response = await call('request', { email });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(Object.keys(data)).toEqual(['challenge']);
    return data.challenge;
  };
  try {
    const old = await send();
    const a = await delivered(fixture.temp);
    const second = await send();
    const b = await delivered(fixture.temp, a.text);
    expect((await call('verify', { email, challenge: old, code: a.code })).status).toBe(400);
    const wrong = b.code === '00000000' ? '11111111' : '00000000';
    for (let i = 0; i < 5; i++)
      expect((await call('verify', { email, challenge: second, code: wrong })).status).toBe(400);
    expect((await call('verify', { email, challenge: second, code: b.code })).status).toBe(400);
    const third = await send();
    const c = await delivered(fixture.temp, b.text);
    expect((await call('request', { email })).status).toBe(429);
    database.exec('UPDATE email_codes SET issued=issued-601');
    expect((await call('verify', { email, challenge: third, code: c.code })).status).toBe(400);
    database.exec('UPDATE email_codes SET windowStart=windowStart-901');
    const current = await send();
    const d = await delivered(fixture.temp, c.text);
    const verify = () => call('verify', { email, challenge: current, code: d.code });
    expect((await Promise.all([verify(), verify()])).map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await verify()).status).toBe(400);
    const again = await send();
    expect(again.length).toBe(current.length);
    expect(database.prepare('SELECT COUNT(*) AS n FROM users').get()!.n).toBe(1);
    const raw = JSON.stringify(database.prepare('SELECT * FROM email_codes').all());
    expect(raw.includes(email) || raw.includes(d.code)).toBe(false);
    expect((await fetch(fixture.base + '/api/collections/email_codes/records')).status).toBe(403);
  } finally {
    database.close();
    await fixture.close();
  }
});

test('a verified account can set a password and sign back in without another code', async ({ page }) => {
  const fixture = await isolatedServer(false,false);
  try {
    const email = 'existing-password@example.test';
    const password = crypto.randomUUID();
    await configuredLibrary(page,fixture.base);
    const address = page.getByLabel('Account email');
    await address.fill(email);
    await address.press('Enter');
    const message = await delivered(fixture.temp);
    await page.getByLabel('Email code',{exact:true}).fill(message.code);
    await page.getByRole('button',{name:'Verify code',exact:true}).click();
    await expect(page.getByLabel('Sync key', { exact: true })).toHaveValue(/.{44}/);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Use password', exact: true }).click();
    await address.fill(email);
    await page.getByRole('button', {name:'Set or reset password'}).click();
    const file=join(fixture.temp,'test-message.html.reset');
    const reset=async()=> (await readFile(file,'utf8').catch(()=>'')).match(/confirm-password-reset\/([A-Za-z0-9._-]+)/)?.[1] || '';
    await expect.poll(async()=> !!(await reset())).toBe(true);
    const client=new PocketBase(fixture.base, new BaseAuthStore());
    await client.collection('users').confirmPasswordReset(await reset(),password,password);
    const input=page.getByLabel('Account password');
    await input.fill(crypto.randomUUID());
    await input.press('Enter');
    await expect(page.getByText('Check your email and password, or use an email code.')).toBeVisible();
    await input.fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByLabel('Sync key', { exact: true })).toHaveValue(/.{44}/);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Send code', exact: true })).toBeVisible();
    expect((await readFile(join(fixture.temp,'test-message.html.code'),'utf8'))===message.text).toBe(true);
  } finally {
    await fixture.close();
  }
});

test('a configured HTTPS account offers password sign-in without contacting it on open', async ({page})=>{
  const fixture=await isolatedServer(false,false);
  try {
    const email='https-account@example.test';
    const password=crypto.randomUUID();
    const admin=await fixture.admin();
    await admin.collection('users').create({email,password,passwordConfirm:password,verified:true});
    const account='https://accounts.gari.test';
    const requests:string[]=[];
    // Route the synthetic HTTPS origin only to our disposable loopback instance.
    await page.route(account+'/api/**',async route=>{
      const url=new URL(route.request().url());
      requests.push(url.pathname);
      const response=await route.fetch({url:fixture.base+url.pathname+url.search,maxRedirects:0});
      await route.fulfill({response});
    });
    await configuredLibrary(page,account,false);
    expect(requests).toEqual([]);
    await page.getByRole('button',{name:'Use password',exact:true}).click();
    await page.getByLabel('Account email').fill(email);
    await page.getByLabel('Account password').fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(page.getByLabel('Sync key',{exact:true})).toHaveValue(/.{44}/);
    expect(requests).toContain('/api/collections/users/auth-with-password');
    expect(requests).not.toContain('/api/gari/email/request');
  } finally {
    await fixture.close();
  }
});

test('the extension migrates the old endpoint to the encrypted vault and signs up by email code', async () => {
  const fixture = await isolatedServer();
  const folder = resolve('.output/chrome-mv3');
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder],
  });
  try {
    const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
    const page = await browser.newPage();
    let contacted = false;
    page.on('request', (r) => {
      if (r.url().startsWith(fixture.base)) contacted = true;
    });
    await page.goto(new URL('/library.html#account',worker.url()).href);
    await expect(page.getByRole('button',{name:'Use custom server',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Sign in by email',exact:true})).toHaveCount(0);
    await expect(page.getByLabel('Account email')).toHaveCount(0);
    await expect(page.getByLabel('Sync server')).toHaveCount(0);
    expect(contacted).toBe(false);
    await page.goto('about:blank');
    await page.addInitScript(({endpoint,key}) => {
      if (!sessionStorage.getItem('initialized')) {
        sessionStorage.setItem('initialized', 'yes');
        localStorage.setItem(key, endpoint);
      }
    }, {endpoint:fixture.base,key:v1ServerKey});
    await page.goto(new URL('/library.html#account', worker.url()).href);
    await expect(page.getByLabel('Sync server')).toHaveValue(fixture.base);
    expect(
      await page.evaluate(key => ['gari-server', key].map((k) => localStorage.getItem(k)),v1ServerKey),
    ).toEqual([null, null]);
    await page.reload();
    await expect(page.getByLabel('Sync server')).toHaveValue(fixture.base);
    expect(contacted).toBe(false);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByLabel('Account email').fill('extension-code@example.test');
    await page.getByRole('button', { name: 'Send code', exact: true }).click();
    const capture = await delivered(fixture.temp);
    await page.getByLabel('Email code', { exact: true }).fill(capture.code);
    await page.getByRole('button', { name: 'Verify code', exact: true }).click();
    await expect(page.getByLabel('Sync key', { exact: true })).toHaveValue(/.{44}/);
  } finally {
    await browser.close();
    await fixture.close();
  }
});

test('normal server refuses direct password registration even on loopback and accepts verified code registration',async()=>{
 const fixture=await isolatedServer(false,false);
 try{
  const client=new PocketBase(fixture.base,new BaseAuthStore());
  const email='unverified-owner@example.test';
  const password=crypto.randomUUID();
  const direct=await fetch(fixture.base+'/api/collections/users/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,passwordConfirm:password})});
  expect(direct.status).toBe(403);
  await expect(client.collection('users').authWithPassword(email,password)).rejects.toBeTruthy();
  const response=await client.send('/api/gari/email/request',{method:'POST',body:{email}});
  const {code}=await delivered(fixture.temp);
  const account=await client.send('/api/gari/email/verify',{method:'POST',body:{email,code,challenge:response.challenge}});
  expect(account.record.verified).toBe(true);
  expect(account.token.length).toBeGreaterThan(24);
  await expect(client.collection('users').authWithPassword(email,password)).rejects.toBeTruthy();
 }finally{await fixture.close()}
});


test('V2-09 offline saves, opt-in sign-in, expired code, and recovery on an authorized second device', async ({page,browser})=>{
  const fixture=await isolatedServer(false,false);
  const peer=await browser.newContext();
  const server=new DatabaseSync(join(fixture.temp,'data.db'));
  const address=crypto.randomUUID()+'@example.test';
  const apis:string[]=[];
  page.on('request',request=>{if(request.url().startsWith(fixture.base+'/api/'))apis.push(new URL(request.url()).pathname)});
  const send=async (device:Page,previous='')=>{
    await device.getByLabel('Account email').fill(address);
    await device.getByRole('button',{name:'Send code',exact:true}).click();
    await expect(device.getByLabel('Email code',{exact:true})).toBeVisible();
    return delivered(fixture.temp,previous);
  };
  const verify=async(device:Page,code:string)=>{
    await device.getByLabel('Email code',{exact:true}).fill(code);
    await device.getByRole('button',{name:'Verify code',exact:true}).click();
  };
  try{
    await configuredLibrary(page,fixture.base,false);
    await expect(page.getByLabel('Account email')).toHaveCount(0);
    await expect(page.getByLabel('Sync server')).toHaveCount(0);
    await page.getByRole('button',{name:'Stay on this device'}).click();
    await page.context().setOffline(true);
    await openSettings(page,'Import & export');
    await page.getByLabel('Import files').setInputFiles({name:'offline.csv',mimeType:'text/csv',buffer:Buffer.from(
      'URL,Title,Highlights,Sticky notes\nhttps://forest.example/offline,Offline source,Offline grass,Local private note')});
    await page.getByRole('button', {name:'Import 2 items',exact:true}).click();
    await expect(page.getByText('2 added',{exact:true})).toBeVisible();
    await back(page);
    await expect(page.locator('.results')).toContainText('Offline grass');
    expect(apis).toEqual([]);
    await page.context().setOffline(false);
    await openSettings(page,'Account & devices');
    if(!await page.locator('#account').evaluate(el=>(el as HTMLDetailsElement).open))await page.locator('#account > summary').click();
    await page.getByRole('button',{name:'Sign in by email'}).click();
    await expect(page.getByText(/Email cannot recover your sync key/)).toBeVisible();
    expect(apis).toEqual([]);
    const stale=await send(page);
    server.exec('UPDATE email_codes SET issued=issued-601');
    await verify(page,stale.code);
    await expect(page.getByText('Incorrect or expired code.')).toBeVisible();
    await expect(page.getByLabel('Sync key',{exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Resend code'}).click();
    const fresh=await delivered(fixture.temp,stale.text);
    await verify(page,fresh.code);
    const key=await page.getByLabel('Sync key',{exact:true}).inputValue();
    await page.getByRole('button',{name:'Start sync'}).click();
    await expect(page.getByText('2 synced',{exact:true})).toBeVisible();

    const other=await peer.newPage();
    await configuredLibrary(other,fixture.base);
    const latest=await send(other,fresh.text);
    await verify(other,latest.code);
    const input=other.getByLabel('Sync key',{exact:true});
    const start=other.getByRole('button',{name:'Start sync'});
    await expect(input).toHaveValue('');
    await expect(start).toBeDisabled();
    await expect(other.locator('.results')).not.toContainText('Offline grass');
    await input.fill(Buffer.alloc(32).toString('base64'));
    await start.click();
    await expect(other.getByText('Sync key did not match.')).toBeVisible();
    await expect(other.locator('.results')).not.toContainText('Offline grass');
    await input.fill(key);
    await start.click();
    await expect(other.getByText('2 synced',{exact:true})).toBeVisible();
    await back(other);
    await expect(other.locator('.results')).toContainText('Offline grass');
    await expect(other.locator('.results')).toContainText('Local private note');
  }finally{
    await page.context().setOffline(false);
    await peer.close();
    server.close();
    await fixture.close();
  }
});
