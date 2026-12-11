// SPDX-License-Identifier: AGPL-3.0-or-later
import {chooseCustom} from './account-fixture';
import { test, expect, chromium, type Page, type BrowserContext } from '@playwright/test';
import path from 'node:path';
import { createServer } from 'node:http';
import {openSettings} from '../e2e/v2-navigation';
import { isolatedServer } from './isolated.mjs';

let fixture: Awaited<ReturnType<typeof isolatedServer>>;
const contexts: BrowserContext[] = [];
let publisher: Page;
let follower: Page;
let reopenPublisher:()=>Promise<void>;
async function account(seed = false) {
  const url = fixture.base;
  if (!url || new URL(url).hostname !== '127.0.0.1') throw Error('Use the isolated integration harness.');
  const directory = path.resolve('.output/chrome-mv3');
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory],
  });
  contexts.push(browser);
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
  const page = await browser.newPage();
  await page.goto(new URL('/library.html#account', worker.url()).href);
  if (seed) {
    await expect(page.getByRole('navigation',{name:'Settings'})).toBeVisible();
    await openSettings(page,'Import & export');
    const input =
      'URL,Title,Tags,Highlights,Sticky notes,Folder\nhttps://example.org/a?token=secretword,Public A,science,personal quote,private note,Reading\nhttps://example.org/b,Public B,science,Another,Second,Reading\nhttps://example.org/private,Hidden article,private,Private quote,Private note,Private';
    await page
      .getByLabel('Import files')
      .setInputFiles({ name: 'public.csv', mimeType: 'text/csv', buffer: Buffer.from(input) });
    await page.getByRole('button', {name:'Import 6 items',exact:true}).click();
    await expect(page.getByText('6 added',{exact:true})).toBeVisible();
    await openSettings(page,'Account & devices');
    if(!await page.locator('#account').evaluate(el=>(el as HTMLDetailsElement).open))await page.locator('#account > summary').click();
  }
  const email=crypto.randomUUID()+'@example.test', password=crypto.randomUUID();
  let key='';
  async function start(){
  await chooseCustom(page);
  await page.getByLabel('Sync server').fill(url);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByLabel('Account email').fill(email);
  await page.getByLabel('Account password').fill(password);
  await page.getByRole('button', { name:key?'Sign in':'Create account',exact:true }).click();
  const field=page.getByLabel('Sync key',{exact:true});
  if(key)await field.fill(key);
  else key=await field.inputValue();
  await page.getByRole('button', { name: 'Start sync' }).click();
  await page.getByText('Publishing', { exact: true }).click();
  }
  await start();
  if(seed)reopenPublisher=async()=>{
    await page.goto('about:blank');
    await page.goto(new URL('/library.html#account',worker.url()).href);
    await start();
  };
  return page;
}
test.beforeAll(async () => {
  fixture = await isolatedServer();
  publisher = await account(true);
  follower = await account();
});
test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  await fixture?.close();
});

async function publish(scope: string, titles: string[]) {
  await publisher.getByLabel('Public scope').selectOption(scope);
  for (const name of ['Public A', 'Public B']) {
    const checkbox = publisher.getByRole('checkbox', { name: 'Publish ' + name, exact: true });
    await checkbox.setChecked(titles.includes(name));
  }
  await publisher.getByRole('button', { name: 'Publish selection', exact: true }).click();
  await expect(publisher.getByText('Public · ' + titles.length, { exact: true })).toBeVisible();
  return publisher.getByLabel('Permalink', { exact: true }).inputValue();
}
test('D-02 private by default, opt-in public page exposes only approved titles and sanitized URLs', async ({
  page,
}) => {
  await expect(publisher.getByRole('checkbox', { name: 'Publish Public A', exact: true })).not.toBeChecked();
  const link = await publish('profile', ['Public A']);
  await page.goto(link);
  await expect(page.getByRole('link', { name: 'Public A' })).toHaveAttribute('href', 'https://example.org/a');
  expect(await page.content()).not.toMatch(
    /secretword|personal quote|private note|Hidden article|Public B|@example.test/,
  );
  await publish('profile', []);
  await page.reload();
  await expect(page.locator('a')).toHaveCount(0);
});
test('D-36 list and tag RSS validates as XML and reflects the latest selection', async ({ page }) => {
  for (const scope of ['collection:Reading', 'tag:science']) {
    const permalink=await publish(scope, ['Public A']);
    const url = await publisher.getByLabel('RSS link').inputValue();
    const read = async () => {
      const response = await page.request.get(url);
      expect(response.headers()['content-type']).toContain('application/rss+xml');
      expect(await response.text()).not.toMatch(/secretword|personal quote|private note|Hidden article|Private quote|@example.test/i);
      const result = await page.evaluate(
        (xml) => {
          const doc = new DOMParser().parseFromString(xml, 'application/xml');
          const channel=doc.querySelector('rss > channel');
          const fields=(parent:Element|null,selector:string)=>Array.from(parent?.querySelectorAll(':scope > '+selector) ?? [],el=>el.textContent?.trim());
          return {
            error: !!doc.querySelector('parsererror'),
            root:doc.documentElement.localName,version:doc.documentElement.getAttribute('version'),
            channels:doc.querySelectorAll('rss > channel').length,
            titles:fields(channel,'title'),descriptions:fields(channel,'description'),links:fields(channel,'link'),
            items:Array.from(doc.querySelectorAll('rss > channel > item'),item=>({
              titles:fields(item,'title'),links:fields(item,'link'),guids:fields(item,'guid'),
            })),
          };
        },
        await response.text(),
      );
      expect(result.error).toBe(false);
      expect(result.root).toBe('rss');
      expect(result.version).toBe('2.0');
      expect(result.channels).toBe(1);
      expect(result.titles).toEqual([expect.stringMatching(/\S/)]);
      expect(result.descriptions).toEqual([expect.stringMatching(/\S/)]);
      expect(result.links).toHaveLength(1);
      const canonical=new URL(result.links[0]!);
      expect(canonical.protocol).toMatch(/^https?:$/);
      expect(canonical.pathname).toBe(new URL(permalink).pathname);
      const links=new Set<string>();
      for(const item of result.items){
        expect(item.titles).toEqual([expect.stringMatching(/^Public [AB]$/)]);
        const target='https://example.org/'+item.titles[0]!.slice(-1).toLowerCase();
        expect(item.links).toEqual([target]);
        expect(item.guids).toEqual([target]);
        links.add(target);
      }
      expect(links.size).toBe(result.items.length);
      return result.items.map(item=>item.titles[0]).sort();
    };
    expect(await read()).toEqual(['Public A']);
    await publish(scope, ['Public A', 'Public B']);
    expect(await read()).toEqual(['Public A', 'Public B']);
    await publish(scope, ['Public B']);
    expect(await read()).toEqual(['Public B']);
  }
});
test('D-37 L-31 signed-out publication, RSS, permalink, independent embed and timely withdrawal', async ({ page }) => {
  const link = await publish('collection:Reading', ['Public B']);
  const rss=await publisher.getByLabel('RSS link').inputValue();
  const html = await publisher.getByLabel('Embed code').inputValue();
  const forbidden=/secretword|personal quote|private note|Hidden article|Another|Second|@example.test/i;
  const xml=await page.request.get(rss);
  expect(xml.headers()['content-type']).toContain('application/rss+xml');
  expect(await xml.text()).not.toMatch(forbidden);
  expect(await page.evaluate(raw=>{
    const doc=new DOMParser().parseFromString(raw,'application/xml');
    return {valid:!doc.querySelector('parsererror')&&doc.querySelector('rss')?.getAttribute('version')==='2.0',
      link:doc.querySelector('channel > link')?.textContent,description:doc.querySelector('channel > description')?.textContent,
      entries:Array.from(doc.querySelectorAll('channel > item'),node=>['title','link','guid'].map(tag=>node.querySelector(tag)?.textContent))};
  },await xml.text())).toEqual({valid:true,link,description:expect.stringMatching(/\S/),entries:[['Public B','https://example.org/b','https://example.org/b']]});
  await page.goto(link);
  await expect(page.getByRole('heading',{name:'Gari',exact:true})).toBeVisible();
  await expect(page.locator('main li a')).toHaveText(['Public B']);
  await expect(page.locator('main li a')).toHaveAttribute('href','https://example.org/b');
  expect(await page.evaluate(async()=>{
    await document.fonts.ready;
    return {fonts:[...document.fonts].filter(font=>font.status==='loaded').map(font=>font.family).sort(),paper:getComputedStyle(document.documentElement).backgroundColor};
  })).toEqual({fonts:['Montserrat','Nunito'],paper:'rgb(0, 0, 0)'});
  const response = await page.request.get(link);
  expect(response.headers()['x-frame-options']).toBeUndefined();
  expect(await response.text()).not.toMatch(/secretword|personal quote|private note|Hidden article|Another|Second|@example.test/i);
  const host = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    response.end('<!doctype html><title>Embedded reading list</title>' + html);
  });
  await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve));
  try {
    const address = host.address();
    if (!address || typeof address === 'string') throw Error('Missing test port');
    await page.goto('http://127.0.0.1:' + address.port + '/article');
    const embed=page.frameLocator('iframe');
    await expect(embed.getByRole('link', { name: 'Public B' })).toBeVisible();
    await expect(embed.locator('main')).not.toContainText(forbidden);
    await expect(embed.locator('main li a')).toHaveCount(1);
  } finally {
    host.close();
  }
  const updated = await publish('collection:Reading', ['Public A']);
  expect(updated).toBe(link);
  await page.goto(link);
  await expect(page.getByRole('link', { name: 'Public A' })).toBeVisible();
  await page.screenshot({ path: 'server/test-results/public-list.png' });
  await reopenPublisher();
  await publisher.getByRole('button', { name: 'Manage public pages' }).click();
  const publication = publisher.locator('a[href="' + link + '"]').locator('..');
  await publication.getByText('Preview published list',{exact:true}).click();
  await expect(publication).toContainText('Public A');
  await expect(publication).not.toContainText(forbidden);
  const began=Date.now();
  await publication.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(publisher.getByText('Withdrawn', { exact: true })).toBeVisible();
  for(const url of [link,rss,link.replace(/\/page$/,'/feed')]){
    expect((await page.request.get(url)).status()).toBe(404);
  }
  expect(Date.now()-began).toBeLessThan(60000);
});
test('D-42 following shows new opt-in public items and supports unfollowing', async () => {
  const link = await publish('profile', ['Public A']);
  await follower.getByLabel('Public page URL').fill(link);
  await follower.getByRole('button', { name: 'Follow', exact: true }).click();
  const following = follower.getByRole('region', { name: 'Following' });
  await expect(following.getByRole('link', { name: 'Public A' })).toBeVisible();
  await publish('profile', ['Public B']);
  await follower.getByRole('button', { name: 'Refresh following' }).click();
  await expect(following.getByRole('link', { name: 'Public B' })).toBeVisible();
  await expect(following.getByRole('link', { name: 'Public A' })).toHaveCount(0);
  await following.getByRole('button', { name: 'Unfollow' }).click();
  await expect(following.getByRole('link')).toHaveCount(0);
});
