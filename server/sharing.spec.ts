// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from '../e2e/card-actions';
import {chooseCustom} from './account-fixture';
import {readRows,vaultFixture,writeRows} from '../e2e/vault';
import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map(context => context.close()));
});

async function account(populated = false) {
  const endpoint = process.env.GARI_TEST_URL;
  if (!endpoint) throw new Error('Launch via node server/integration.mjs --browser');
  const directory = path.resolve('.output/chrome-mv3');
  const browser = await chromium.launchPersistentContext('', {channel: 'chromium', headless: true,
    args:['--disable-extensions-except=' + directory, '--load-extension=' + directory]});
  contexts.push(browser);
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const page = await browser.newPage();
  await page.goto(new URL('/library.html#account', worker.url()).href);
  await chooseCustom(page);
  await page.getByLabel('Sync server').fill(endpoint);
  await page.getByRole('button', {name:'Connect', exact:true}).click();
  await page.getByLabel('Account email').fill(crypto.randomUUID() + '@example.test');
  await page.getByLabel('Account password').fill(crypto.randomUUID());
  await page.getByRole('button', {name:'Create account'}).click();
  await expect(page.getByLabel('Sync key', {exact:true})).toHaveValue(/.{44}/);
  if (populated) await seed(page);
  await page.getByRole('button', {name:'Start sync'}).click();
  await expect(page.getByText(populated ? '3 synced' : '0 synced')).toBeVisible();
  if (populated) await page.getByText('Sharing', {exact:true}).click();
  return page;
}
async function seed(page: Page) {
  await writeRows(page,['one','two','private'].map(id=>({
     id,title:'Page '+id,note:'Note '+id,color:'clay' as const,tags:[],created:'2026-12-01',
     url:'https://example.test/'+id,collection:id==='private'?'Private':'Moss',
     ...(id==='one'?{mark:'symbol' as const,symbol:'★'}:{}),
     snapshot:'Page text with highlighted '+id,
     anchor:{quote:{type:'TextQuoteSelector' as const,exact:'highlighted '+id,prefix:'',suffix:''},position:{type:'TextPositionSelector' as const,start:15,end:32}},
  })));
}
async function shared(page: Page, recipient: Page, option: string) {
  const previous=await page.getByLabel('Private link').count()?await page.getByLabel('Private link').inputValue():'';
  await page.getByLabel('Share selection').selectOption(option);
  await page.getByLabel('Include notes',{exact:true}).check();
  await page.getByLabel('Include source title and URL').check();
  await page.getByLabel('Include color key').check();
  if(option.startsWith('page:'))await page.getByLabel('Include saved page text').check();
  await page.getByRole('button', {name:'Create link'}).click();
  const field = page.getByLabel('Private link');
  await expect(field).toHaveValue(/share\.html#/);
  await expect(field).not.toHaveValue(previous);
  await recipient.goto(await field.inputValue());
  await expect(recipient.getByText('Note one', {exact:true})).toBeVisible();
  await expect(recipient.getByText('Note private')).toHaveCount(0);
}
test('D-32 L-15 signed-out reader sees the selected page and encrypted meanings only', async ({page: recipient}) => {
  const sender = await account(true);
  await vaultFixture(sender,"fixtures.setSetting('annotation-meanings',arg)",{clay:'Evidence canary','★':'Important canary',moss:'Unrelated canary'});
  const response=recipient.waitForResponse(r=>r.url().includes('/api/collections/shares/records/'));
  await shared(sender, recipient, 'page:https://example.test/one');
  const raw=await(await response).text();
  expect(raw).not.toMatch(/canary|highlighted one|Page text with/i);
  await expect(recipient.getByLabel('Color key')).toContainText('clay · Evidence canary');
  await expect(recipient.getByLabel('Color key')).toContainText('★ · Important canary');
  await expect(recipient.getByText(/Unrelated canary/)).toHaveCount(0);
  await expect.poll(async()=>vaultFixture(sender,"fixtures.getSetting('sharing-receipts-v2').then(list=>list[0].ids)")).toEqual(['one']);
  expect((await readRows(sender)).some(row=>row.shared)).toBe(false);
  await sender.getByRole('button',{name:'Back to library',exact:true}).click();
  await sender.getByLabel('Search notes and highlights').fill('is:shared');
  await expect(sender.locator('.results article .source')).toHaveText(['Page one']);
  await expect(recipient.locator('mark')).toHaveText('highlighted one');
  await expect(recipient.getByText('Page text with highlighted one')).toBeVisible();
  await recipient.screenshot({path:'server/test-results/private-share.png'});
});
test('D-33 item and collection links disclose only selected records', async ({page: recipient}) => {
  const sender = await account(true);
  await shared(sender, recipient, 'item:one');
  await expect(recipient.locator('article')).toHaveCount(1);
  await expect(recipient.getByText('Page text with highlighted one')).toHaveCount(0);
  await shared(sender, recipient, 'collection:Moss');
  await expect(recipient.locator('article')).toHaveCount(2);
  await expect(recipient.getByText('Note two')).toBeVisible();
  await expect(recipient.getByText('Page text with highlighted two')).toHaveCount(0);
  await sender.getByRole('button', {name:'Revoke', exact:true}).click();
  await expect(sender.getByText('Revoked', {exact:true})).toBeVisible();
  await recipient.reload();
  await expect(recipient.getByText('Link unavailable or invalid.')).toBeVisible();
  await expect(recipient.locator('article')).toHaveCount(0);
});
test('D-38 group invitations and access roles, D-41 encrypted topic threads', async () => {
  const owner = await account();
  const member = await account();
  for (const page of [owner, member]) await page.getByText('Groups', {exact:true}).click();
  await owner.getByLabel('Group name').fill('Field notes');
  await owner.getByRole('button', {name:'Create group'}).click();
  await expect(owner.getByText('Owner',{exact:true})).toBeVisible();
  const invite = async (role: string) => {
    const previous = await owner.getByLabel('Invite link').count() ? await owner.getByLabel('Invite link').inputValue() : '';
    await owner.getByLabel('Invite role').selectOption(role);
    await owner.getByRole('button', {name:'Invite',exact:true}).click();
    const link = owner.getByLabel('Invite link');
    await expect(link).toHaveValue(/join\.html#/);
    await expect(link).not.toHaveValue(previous);
    let invitation=await link.inputValue();
    if (role==='editor') {
      // Capture the actual compose action in this profile. Never launch a desktop mail app.
      const compose=owner.getByRole('link',{name:'Email invitation'});
      await compose.evaluate(anchor=>anchor.addEventListener('click',event=>{
        event.preventDefault();
        anchor.setAttribute('data-mail-draft',(anchor as HTMLAnchorElement).href);
      },{once:true}));
      await compose.click();
      const draft=new URL((await compose.getAttribute('data-mail-draft'))!);
      expect(draft.protocol).toBe('mailto:');
      expect(draft.pathname).toBe('');
      expect(draft.searchParams.get('subject')).toBe('Field notes');
      expect(draft.searchParams.get('body')).toBe(invitation);
      invitation=draft.searchParams.get('body')!;
      const destination=new URL(invitation);
      expect(destination.origin).toBe(new URL(process.env.GARI_TEST_URL!).origin);
      expect(destination.pathname).toBe('/join.html');
      expect(destination.search).toBe('');
      expect(destination.hash.length).toBeGreaterThan(30);
    }
    await member.getByLabel('Invitation', {exact:true}).fill(invitation);
    await member.getByRole('button', {name:'Join',exact:true}).click();
  };
  await invite('viewer');
  await expect(member.getByText('Viewer', {exact:true})).toBeVisible();
  await expect(member.getByRole('button',{name:'Invite',exact:true})).toHaveCount(0);
  await expect(member.getByRole('button',{name:'Post',exact:true})).toHaveCount(0);
  await invite('editor');
  await expect(member.getByText('Editor', {exact:true})).toBeVisible();
  await expect(member.getByRole('button',{name:'Invite',exact:true})).toHaveCount(0);
  await member.getByLabel('Topic').fill('Where is the moss?');
  await member.getByRole('button', {name:'Post',exact:true}).click();
  await expect(owner.getByText('Where is the moss?')).toBeVisible();
  await owner.getByRole('button', {name:'Reply',exact:true}).click();
  await owner.getByLabel('Reply text').fill('Under the trees.');
  await owner.getByRole('button', {name:'Post',exact:true}).click();
  await expect(member.getByText('Under the trees.')).toBeVisible();
  await owner.screenshot({path:'server/test-results/group.png', fullPage:true, mask:[owner.getByLabel('Invite link')]});
});

test('V2-07 a fixed private link excludes notes and can be previewed and revoked after restart',async({page:reader})=>{
  const endpoint=process.env.GARI_TEST_URL!;
  const folder=path.resolve('.output/chrome-mv3');
  const browser=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
    args:['--disable-extensions-except='+folder,'--load-extension='+folder,'--disable-background-networking']});
  contexts.push(browser);
  const worker=browser.serviceWorkers()[0]??await browser.waitForEvent('serviceworker');
  const sender=await browser.newPage();
  const url=new URL('/library.html#account',worker.url()).href;
  const email=crypto.randomUUID()+'@example.test', password=crypto.randomUUID();
  let key='';
  async function start(){
    await sender.goto(url);
    if(!key){await seed(sender);await sender.reload()}
    await chooseCustom(sender);
    await sender.getByLabel('Sync server').fill(endpoint);
    await sender.getByRole('button',{name:'Connect',exact:true}).click();
    await sender.getByLabel('Account email').fill(email);
    await sender.getByLabel('Account password').fill(password);
    await sender.getByRole('button',{name:key?'Sign in':'Create account',exact:true}).click();
    const field=sender.getByLabel('Sync key',{exact:true});
    if(key)await field.fill(key);
    else {key=await field.inputValue()}
    await sender.getByRole('button',{name:'Start sync'}).click();
    await sender.getByText('Sharing',{exact:true}).click();
  }
  await start();
  await sender.getByRole('button',{name:'Back to library'}).click();
  const source=sender.locator('.results article').filter({hasText:'highlighted one'});
  await cardAction(source, 'Share');
  await source.getByRole('button',{name:'Encrypted link…'}).click();
  const select=sender.getByLabel('Share selection',{exact:true});
  await expect(select).toHaveValue('selected');
  const preview=sender.getByRole('region',{name:'Recipient preview'});
  await expect(preview).toContainText('highlighted one');
  await expect(preview).not.toContainText('Note one');
  await expect(preview).not.toContainText('example.test');
  const sends:string[]=[];
  sender.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/shares/records'))sends.push(r.method())});
  await sender.getByRole('button',{name:'Cancel',exact:true}).click();
  expect(sends).toHaveLength(0);
  await select.selectOption('item:one');
  await sender.getByRole('button',{name:'Create link',exact:true}).click();
  const link=await sender.getByLabel('Private link').inputValue();
  await reader.goto(link);
  await expect(reader.locator('mark')).toHaveText('highlighted one');
  expect(await reader.locator('main').textContent()).not.toMatch(/Note one|Page one|Note private|example\.test/);
  await vaultFixture(sender,"db.annotations.update('one',{note:'Subsequent private edit',anchor:undefined})");
  await sender.goto('about:blank');
  await start();
  await sender.getByText('Shared links',{exact:true}).click();
  await sender.getByRole('button',{name:'Preview snapshot'}).click();
  const inventory=sender.locator('details').filter({has:sender.locator('summary').filter({hasText:/^Shared links$/})}).last();
  await expect(inventory).toContainText('highlighted one');
  await expect(inventory).not.toContainText('Subsequent private edit');
  await sender.getByRole('button',{name:'Revoke link',exact:true}).click();
  await expect(sender.getByText('Revoked',{exact:true})).toBeVisible();
  await reader.reload();
  await expect(reader.locator('article')).toHaveCount(0);
  await expect(reader.getByText('Link unavailable or invalid.')).toBeVisible();
});
