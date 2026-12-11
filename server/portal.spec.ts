// SPDX-License-Identifier: AGPL-3.0-or-later
import {chooseCustom} from './account-fixture';
import {
  test,
  expect,
  chromium,
  firefox,
  webkit,
  type BrowserContext,
  type Page,
  type Browser,
} from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import {back,openSettings,panelFor} from '../e2e/v2-navigation';
import {writeRows,readRows} from '../e2e/vault';
import { isolatedServer } from "./isolated.mjs";

let fixture: Awaited<ReturnType<typeof isolatedServer>>;
const contexts: BrowserContext[] = [];
// Keep account rate limits intact. Each scenario represents a separate installation.
test.beforeEach(async () => {
  fixture = await isolatedServer();
});
test.afterEach(async () => {
  try {
    await Promise.all(contexts.splice(0).map((context) => context.close()));
  } finally {
    await fixture?.close();
  }
});

async function library(seed = false, note='Shade note 7F9') {
  const folder = path.resolve(".output/chrome-mv3");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [
      '--host-resolver-rules=MAP study.example ~NOTFOUND',
      "--disable-extensions-except=" + folder,
      "--load-extension=" + folder,
    ],
  });
  contexts.push(context);
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const page = await context.newPage();
  await page.goto(new URL("/library.html#account", worker.url()).href);
  if (seed) await writeRows(page,[{id:'bracken',url:'https://study.example/notes?secret=absent',title:'Field notes',note,color:'clay',tags:[],created:'2026-12-01',anchor:{quote:{type:'TextQuoteSelector',exact:'Bracken in the shade',prefix:'',suffix:''},position:{type:'TextPositionSelector',start:0,end:20}}}]);
  await authenticate(page);
  return page;
}
async function authenticate(
  page: Page,
  previous?: { email: string; password: string; key: string },
) {
  const email = previous?.email ?? crypto.randomUUID() + "@example.test";
  const password = previous?.password ?? crypto.randomUUID();
  await chooseCustom(page);
  await page.getByLabel('Sync server').fill(fixture.base);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByLabel("Account email").fill(email);
  await page.getByLabel("Account password").fill(password);
  await page
    .getByRole("button", {
      name: previous ? "Sign in" : "Create account",
      exact: true,
    })
    .click();
  const recovery = page.getByLabel("Sync key", { exact: true });
  if (previous) await recovery.fill(previous.key);
  await expect(recovery).toHaveValue(/.{44}/);
  const key = await recovery.inputValue();
  await page.getByRole("button", { name: "Start sync" }).click();
  await expect(page.getByRole("button", { name: "Sync now" })).toBeVisible();
  return { email, password, key };
}
// V2 removes sharing and reading other members' data from the page panel.
test("D-39 V2 replacement sends a selected highlight from Library, D-40 threaded replies and member notifications", async () => {
  const owner = await library(true);
  const editor = await library();
  for (const page of [owner, editor])
    await page.getByRole("button", { name: "My Groups" }).click();
  await owner.getByLabel("Group name").fill("Watershed");
  await owner.getByRole("button", { name: "Create group" }).click();
  await owner.getByLabel("Invite role").selectOption("editor");
  await owner.getByRole("button", { name: "Invite", exact: true }).click();
  const url = owner.getByLabel("Invite link");
  await expect(url).toHaveValue(/join\.html#/);
  await editor
    .getByLabel("Invitation", { exact: true })
    .fill(await url.inputValue());
  await editor.getByRole("button", { name: "Join", exact: true }).click();
  await expect(editor.getByText("Editor", { exact: true })).toBeVisible();

  await owner.getByLabel('Group selection').selectOption('item:bracken');
  const preview=owner.getByRole('region',{name:'Recipient preview'});
  await expect(preview).toContainText('Bracken in the shade');
  await expect(preview).not.toContainText('Shade note 7F9');
  await owner.getByRole('button',{name:'Send to group'}).click();
  const received=editor.locator('#shared-groups article');
  await expect(received.first()).toContainText('Bracken in the shade');
  await expect(received.first()).not.toContainText('Shade note 7F9');
  await owner.getByLabel('Group selection').selectOption('item:bracken');
  await owner.getByLabel('Include notes',{exact:true}).check();
  await expect(preview).toContainText('Shade note 7F9');
  await owner.getByRole('button',{name:'Send to group'}).click();
  await expect(editor.getByText('Shade note 7F9',{exact:true})).toBeVisible();
  await expect(editor.locator('#shared-groups article mark')).toHaveText(['Bracken in the shade','Bracken in the shade']);
  await editor.getByRole("button", { name: "Reply", exact: true }).last().click();
  await editor.getByLabel("Reply text").fill("Shaded bank");
  await editor.getByRole("button", { name: "Post", exact: true }).click();
  await expect(
    owner.getByRole("status").filter({ hasText: "New reply" }),
  ).toBeVisible();
  await expect(
    owner.locator("article article").getByText("Shaded bank"),
  ).toBeVisible();
  await owner
    .locator("article article")
    .getByRole("button", { name: "Reply", exact: true })
    .click();
  await owner.getByLabel("Reply text").fill("Agreed");
  await owner.getByRole("button", { name: "Post", exact: true }).click();
  await expect(
    editor.locator("article article article").getByText("Agreed"),
  ).toBeVisible();
});
test("D-43 signed-in navigation opens the library, network and groups", async () => {
  const page = await library();
  await page.getByRole("button", { name: "My Network" }).click();
  await expect(page.getByText("Publishing", { exact: true })).toBeVisible();
  await expect(page.getByText("Follow", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "My Groups" }).click();
  await expect(page.getByLabel("Group name")).toBeVisible();
  await page.getByRole("button", { name: "My Library" }).click();
  await expect(page.getByRole("searchbox")).toBeFocused();
});

async function webPage(browser: Browser, address: string) {
  const context = await browser.newContext();
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(address + "/#account");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  return page;
}
for (const engine of [chromium, firefox, webkit])
  test(
    "D-49 standalone signed-in PWA retrieves another browser’s library and searches offline in " +
      engine.name(),
    async ({ browser }) => {
      const root = path.resolve(".output/pwa");
      const host = createServer(async (request, response) => {
        try {
          const url = new URL(request.url!, "http://localhost");
          const file = path.join(
            root,
            url.pathname === "/" ? "index.html" : url.pathname,
          );
          if (!file.startsWith(root + path.sep)) throw new Error();
          const mime: Record<string, string> = {
            ".js": "text/javascript",
            ".html": "text/html",
            ".css": "text/css",
            ".woff2": "font/woff2",
          };
          const body = await readFile(file);
          response.setHeader(
            "content-type",
            mime[path.extname(file)] || "application/octet-stream",
          );
          response.end(body);
        } catch {
          response.writeHead(404).end();
        }
      });
      await new Promise<void>((resolve) =>
        host.listen(0, "127.0.0.1", resolve),
      );
      try {
        const address = host.address();
        if (!address || typeof address === "string")
          throw new Error("Missing port");
        const origin = "http://127.0.0.1:" + address.port;
        const source = await webPage(browser, origin);
        const vault = await authenticate(source);
        await openSettings(source,'Import & export');
        await source
          .getByLabel("Import files")
          .setInputFiles({
            name: "source.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(
              "URL,Title,Highlights,Sticky notes\nhttps://learn.example,Reading,Woodland example,Oak note",
            ),
          });
        await source.getByRole('button', {name:'Import 2 items',exact:true}).click();
        await expect(source.getByText('2 added',{exact:true})).toBeVisible();
        await openSettings(source,'Account & devices');
        await expect(source.getByText(/[1-9]\d* synced/)).toBeVisible();
        const engineBrowser =
          engine === chromium
            ? browser
            : await engine.launch({ channel: undefined });
        try {
          const other = await webPage(engineBrowser, origin);
          await authenticate(other, vault);
          await back(other);
          await expect(
            other
              .locator("article")
              .getByText("Woodland example", { exact: true }),
          ).toBeVisible();
          await other.context().setOffline(true);
          await other.reload();
          await other.getByRole("searchbox").fill("woodland");
          await expect(other.locator("article").first()).toContainText(
            "Woodland example",
          );
          await other.screenshot({
            path: "server/test-results/web-account-" + engine.name() + ".png",
          });
        } finally {
          if (engineBrowser !== browser) await engineBrowser.close();
        }
      } finally {
        host.close();
      }
    },
  );

async function groupPair(withPassage = false) {
  const owner = await library(withPassage, 'In shade the fronds are longer.');
  const editor = await library(withPassage, 'Late sunlight reaches the bank.');
  for (const page of [owner, editor])
    await page.getByRole('button', {name: 'My Groups'}).click();
  await owner.getByLabel('Group name').fill('Forest seminar');
  await owner.getByRole('button', {name:'Create group'}).click();
  await owner.getByLabel('Invite role').selectOption('editor');
  await owner.getByRole('button',{name:'Invite',exact:true}).click();
  const invitation = await owner.getByLabel('Invite link').inputValue();
  await editor.getByLabel('Invitation',{exact:true}).fill(invitation);
  await editor.getByRole('button',{name:'Join',exact:true}).click();
  await expect(editor.getByText('Editor',{exact:true})).toBeVisible();
  return {owner,editor};
}

test('L-16 Four skills tags a passage, then a custom reading lens reaches an invited group member', async () => {
  const {owner,editor} = await groupPair();
  const source = await owner.context().newPage();
  const url='https://study.example/ecology';
  await source.route(url,route=>route.fulfill({contentType:'text/html',
    body:'<!doctype html><html lang="en"><title>Plant growth</title><main><p>Even in shade, fern leaves unfold.</p></main></html>'}));
  await source.goto(url);
  await source.locator('[data-gari]').waitFor({state:'attached'});
  await source.locator('p').selectText();
  await source.getByRole('button',{name:'Blue',exact:true}).click();
  await expect(source.getByRole('button',{name:'Undo',exact:true})).toBeVisible();
  const panel=await panelFor(source);
  await panel.getByText('Reading lens',{exact:true}).click();
  const choice=panel.getByLabel('Choose a lens');
  await choice.selectOption('Four skills');
  for(const [skill,prompt] of [
    ['Identify','What is the main idea?'],['Analyze','Which details support the main idea?'],
    ['Evaluate','How reliable is the evidence?'],['Create','What would you add or change?'],
  ] as const){
    await expect(panel.getByText(prompt,{exact:true})).toBeVisible();
    await panel.getByRole('button',{name:skill,exact:true}).click();
    await expect.poll(async()=> (await readRows(owner)).find(row=>row.url===url)?.tags).toContain(skill);
  }
  await choice.selectOption('New lens');
  await panel.getByLabel('Lens name').fill('Plant ecology');
  const prompts=['Roots | How deep are the roots?', 'Leaves | What absorbs light?', 'Soil | Where does water collect?'];
  await panel.getByLabel('Questions and tags').fill(prompts.join('\n'));
  await panel.getByRole('button',{name:'Save lens'}).click();
  await expect(choice).toHaveValue('Plant ecology');
  await panel.reload();
  await expect(choice).toHaveValue('Plant ecology');
  await owner.bringToFront();
  await owner.getByText('Share a reading lens',{exact:true}).click();
  await owner.getByLabel('Custom lens').selectOption('Plant ecology');
  const preview=owner.locator('details').filter({has:owner.locator('summary').filter({hasText:/^Share a reading lens$/})}).last();
  for(const prompt of prompts)await expect(preview).toContainText(prompt.replace('|','·'));
  await expect(editor.locator('#shared-groups article')).toHaveCount(0);
  await owner.getByRole('button',{name:'Share lens with this group'}).click();
  await expect(owner.getByText('Lens shared',{exact:true})).toBeVisible();
  const post=editor.locator('#shared-groups article');
  await expect(post).toHaveCount(1);
  await expect(post).toContainText('Plant ecology');
  for(const prompt of prompts)await expect(post).toContainText(prompt.replace('|','·'));
  await expect(post).not.toContainText(/fern leaves|study\.example|Analyze/);
});

test('L-18 optional Expand, Deepen and Challenge starters reach a two-author Gallery with credited copies', async () => {
  const {owner,editor}=await groupPair(true);
  for(const page of [owner,editor]){
    await page.getByLabel('Group selection').selectOption('item:bracken');
    await page.getByLabel('Include notes',{exact:true}).check();
    await page.getByRole('button',{name:'Send to group'}).click();
    await expect(page.getByLabel('Group selection')).toHaveValue('');
  }
  const passage='Bracken in the shade';
  const first=editor.locator('#shared-groups > article').filter({hasText:'In shade the fronds are longer.'});
  await expect(first).toContainText(passage);
  const replies=[
    ['Expand','This makes me think about…','forest cover.'],
    ['Deepen','I can connect this to…','water retention.'],
    ['Challenge','I wonder why…','frond length varies.'],
  ] as const;
  for(const [kind,starter,finish] of replies){
    await first.locator(':scope > button').filter({hasText:/^Reply$/}).click();
    await editor.getByLabel('Response type').selectOption(kind);
    const input=editor.getByLabel('Reply text');
    await expect(input).toHaveValue('');
    await editor.getByRole('button',{name:'Use starter'}).click();
    await expect(input).toHaveValue(starter);
    await input.fill(starter+' '+finish);
    await editor.getByRole('button',{name:'Post',exact:true}).click();
    const received=owner.locator('#shared-groups article article').filter({hasText:finish});
    await expect(received).toContainText(kind);
    await expect(received).toContainText(starter+' '+finish);
  }
  await first.locator(':scope > button').filter({hasText:/^Reply$/}).click();
  await editor.getByLabel('Response type').selectOption('Expand');
  await editor.getByLabel('Reply text').fill('An independent reply.');
  await editor.getByRole('button',{name:'Post',exact:true}).click();
  await owner.bringToFront();
  await owner.getByText('Gallery',{exact:true}).click();
  await owner.getByLabel('Gallery passage').selectOption(passage);
  const gallery=owner.locator('.gallery');
  await expect(gallery.locator('blockquote')).toHaveText([passage,passage]);
  const labels=gallery.locator('strong');
  await expect(labels).toHaveCount(2);
  const names=await labels.allTextContents();
  expect(new Set(names.map(name=>name.replace('You · ',''))).size).toBe(2);
  await expect(gallery).toContainText('In shade the fronds are longer.');
  await expect(gallery).toContainText('Late sunlight reaches the bank.');
  for(const [kind,starter,finish] of replies)
    await expect(gallery).toContainText(kind+' '+starter+' '+finish);
  await expect(gallery).toContainText('Expand An independent reply.');
  // Intercept only the final clipboard write. Do not replace the system clipboard.
  await owner.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async(value:string)=>{document.body.dataset.copied=value}
  }}));
  const peer=gallery.locator(':scope > div').filter({hasText:'Late sunlight reaches the bank.'});
  const byline=await peer.locator('strong').innerText();
  expect(byline).toMatch(/^Member [a-f0-9]{12}$/);
  await peer.getByRole('button',{name:'Copy with credit'}).click();
  await expect(owner.getByText('Copied with credit',{exact:true})).toBeVisible();
  expect(await owner.evaluate(()=>document.body.dataset.copied)).toBe(
    [passage,'Late sunlight reaches the bank.','Shared by '+byline].join('\n'));
});
