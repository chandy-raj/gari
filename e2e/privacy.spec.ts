// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor,openSettings,pick} from './v2-navigation';
import {test,expect} from './fixture';
import {readRows} from './vault';
test('Partial P-06 excluded domains and their subdomains have no annotation UI',async({library,extension})=>{
 const page=await extension.newPage();
 await page.route('https://**/*',r=>r.fulfill({contentType:'text/html',body:'<main>Sample</main>'}));
 await openSettings(library,'Privacy & security');
 await library.locator('summary').filter({hasText:'Excluded sites'}).click();
 await library.getByLabel('Excluded sites').fill('research.example.org');
 await library.getByRole('button',{name:'Save exclusions'}).click();
 await expect(library.getByText('Site preferences saved. Reload open sites.')).toBeVisible();
 for(const host of ['mail.google.com','vault.bitwarden.com','secure.chase.com','mychart.org','login.gov','one.research.example.org']){
  await page.goto('https://'+host+'/');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-gari]')).toHaveCount(0);
 }
 await page.goto('https://notresearch.example.org/');
 await expect(page.locator('[data-gari]')).toHaveCount(1);
});
test('P-07 snapshots, selectors and URLs omit form fields, tracking and tokens',async({library,article})=>{
 await article.route('https://example.org/field?**',r=>r.fulfill({contentType:'text/html',body:'<main><p>Even in deep shade, moss holds water.</p></main>'}));
 await article.goto('https://example.org/field?token=private-set&session_id=private-set&utm_medium=private-set&ok=1');
 await article.locator('[data-gari]').waitFor({state:'attached'});
 await article.evaluate(()=>{
   document.querySelector('p')!.insertAdjacentHTML('beforebegin','<form><input type="password" value="private-set"><input value="private-set"><textarea>private-set</textarea></form><div hidden>private-set</div><div contenteditable>private-set</div>');
 });
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Yellow'}).click();
 await expect(article.getByText('Saved')).toBeVisible();
 const rows=await readRows(library);
 expect(rows[0]?.url).toBe('https://example.org/field?ok=1');
 expect(rows[0]?.anchor?.quote.exact).toContain('moss');
 expect(JSON.stringify(rows)).not.toContain('private-set');
});
test('P-16 hostile page scripts cannot read note, tags, library or highlight IDs',async({library,article})=>{
 await article.evaluate(()=>{
  const w=window as Window&{seen?:string[]}; w.seen=[];
  addEventListener('message',e=>w.seen!.push(JSON.stringify(e.data)));
  const observer=new MutationObserver(changes=>{for(const c of changes)w.seen!.push(c.target.textContent||'')});
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
 });
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Highlight + Sticky Note',exact:true}).click();
 const frame=(await panelFor(article));
 await frame.getByRole('textbox',{name:'Note',exact:true}).fill('canary-private-92');
 await frame.locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
 await pick(frame.getByRole('combobox',{name:'Tags',exact:true}),'canary-tag-92');
 await expect(frame.locator('output').first()).toHaveText('Saved');
 const row=(await readRows(library))[0]!;
 expect(row.note).toBe('canary-private-92');expect(row.tags).toContain('canary-tag-92');
 const evidence=await article.evaluate(()=>{
  const output=[document.documentElement.outerHTML,...(window as unknown as Window&{seen:string[]}).seen];
  function walk(root:Document|ShadowRoot){
   for(const node of root.querySelectorAll('*')){
    if(node.shadowRoot){output.push(node.shadowRoot.innerHTML);walk(node.shadowRoot)}
    if(node instanceof HTMLIFrameElement)output.push(node.contentDocument?.body.innerHTML??'');
   }
  }
  walk(document);
  for(const name of Object.keys(window)){
    try { const value=Reflect.get(window,name);if(typeof value==='string')output.push(value);else if(/gari|annotation|tags|notes/i.test(name))output.push(JSON.stringify(value)); }catch{ /* cross-origin */ }
  }
  return output.join(' ');
 });
 for(const secret of [row.id,row.note,...row.tags])expect(evidence).not.toContain(secret);
});
test('P-15 full week of signed-out saving, offline reading and search has no sign-in prompt or server contact',async({library,extension,article})=>{
 const network:string[]=[];
 extension.on('request',r=>{if(/^https?:/.test(r.url()))network.push(new URL(r.url()).host)});
 await library.clock.install();
 for(let day=0;day<7;day++){
  await article.locator('p').first().selectText();await article.keyboard.press('Alt+h');
  await expect.poll(async()=>(await readRows(library)).length).toBe(day+1);
  await library.reload();await library.getByRole('searchbox').fill('moss');
  await expect(library.getByRole('article')).toHaveCount(day+1);
  await expect(library.getByRole('dialog')).toHaveCount(0);
  await expect(library.getByText(/^(sign in|create account|connect|send code)$/i)).not.toBeVisible();
  await library.clock.fastForward(86400000);
 }
 expect(network).toEqual([]);
});
test("diagnostics preview omits saved content, tags, URLs and identifiers", async ({
  library,
  article,
}) => {
  await article.keyboard.press("Alt+l");
  await expect(article.getByText("Added to Later")).toBeVisible();
  await library.reload();
  await openSettings(library,'About');
  await library.getByRole("button", { name: "Report", exact: true }).click();
  const preview = await library.locator(".preference-content pre").innerText();
  expect(preview).toContain("Gari");
  expect(preview).not.toMatch(/example|moss|forest|http|[a-z0-9]{16,}/i);
});

test('the page cannot reveal an annotation shell before or after opening the panel',async({article})=>{
  await article.locator('p').first().selectText();
  await article.getByRole('button',{name:'Green',exact:true}).click();
  await expect(article.getByText('Saved')).toBeVisible();
  const embed=article.locator('iframe[title="Page annotations"]');
  await expect(embed).toHaveCount(0);
  await article.keyboard.press('Alt+s');
  const panel=await panelFor(article);
  await expect(panel.locator('blockquote')).toContainText('moss holds water');
  await expect(embed).toHaveCount(0);
  await panel.getByRole('button',{name:'Back to page'}).click();
  await expect(embed).toHaveCount(0);
});
