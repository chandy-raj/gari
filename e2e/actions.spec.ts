// SPDX-License-Identifier: AGPL-3.0-or-later
import { readRows } from './vault';
import { cardAction } from './card-actions';
import {panelFor,openSettings,pick,colorName} from './v2-navigation';
import {test,expect} from './fixture';
test('D-08 cached text retains highlights when disconnected',async({library,article,extension})=>{
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Green'}).click();
 await expect(article.getByText('Saved')).toBeVisible();
 await extension.setOffline(true);
 await library.reload();
 await cardAction(library.getByRole('article').first(), 'Open offline copy');
 await expect(library.locator('.snapshot mark')).toHaveText(/moss holds water/);
});
test('D-16 add, edit and clear a Markdown note on a highlight',async({article})=>{
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Highlight + Sticky Note'}).click();
 const note=(await panelFor(article)).getByRole('textbox',{name:'Note'});
 await note.fill('**Moss**');
 await note.press('Escape');
 await expect((await panelFor(article)).locator('.markdown strong')).toHaveText('Moss');
 await (await panelFor(article)).locator('.row-actions').getByRole('button',{name:'Note',exact:true}).click();
 await note.fill('**Updated**');
 await note.press('Escape');
 await expect((await panelFor(article)).locator('.markdown strong')).toHaveText('Updated');
 await (await panelFor(article)).locator('.row-actions').getByRole('button',{name:'Note',exact:true}).click();
 await note.clear();
 await expect((await panelFor(article)).locator('aside output')).toHaveText('Saved');
 await article.reload();
 await article.locator('[data-gari]').waitFor({state:'attached'});
 await article.keyboard.press('Alt+s');
 await (await panelFor(article)).locator('.row-actions').getByRole('button',{name:'Note',exact:true}).click();
 await expect(note).toHaveValue('');
});
test('D-03 unread filter and read state',async({article,library})=>{
 await article.keyboard.press('Alt+l');
 await expect(article.getByText('Added to Later')).toBeVisible();
 await library.reload();
 await library.getByRole('button',{name:'Unread',exact:true}).click();
 await expect(library.getByRole('article')).toHaveCount(1);
 await cardAction(library.getByRole('article'), 'Mark read');
 await expect(library.getByRole('article')).toHaveCount(0);
 await library.getByRole('button',{name:'All saves',exact:true}).click();
 await cardAction(library.getByRole('article'), 'Mark unread');
 await library.getByRole('button',{name:'Unread',exact:true}).click();
 await expect(library.getByRole('article')).toHaveCount(1);
});
test('D-28 search titles, URLs, tags, notes, highlights and offline text',async({library,article})=>{
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Highlight + Sticky Note'}).click();
 await (await panelFor(article)).getByRole('textbox',{name:'Note'}).fill('bryophytes');
 await (await panelFor(article)).locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
 await pick((await panelFor(article)).getByRole('combobox',{name:'Tags'}),'woodland');
 await expect((await panelFor(article)).locator('aside output')).toHaveText('Saved');
 await library.reload();
 for(const word of ['floor','example','woodland','bryophytes','moss','gardens']){
   await library.getByRole('searchbox').fill(word);
   await expect(library.getByRole('article')).toHaveCount(1);
 }
 await library.getByRole('searchbox').fill('absent');
 await expect(library.getByText('No matches')).toBeVisible();
});
test('page popup loads saved metadata and jumps to highlighted text',async({library,article,extension})=>{
 await article.bringToFront();
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Highlight + Sticky Note'}).click();
 await (await panelFor(article)).locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
 await pick((await panelFor(article)).getByRole('combobox',{name:'Tags'}),'trees');
 await (await panelFor(article)).locator('.row-actions').getByRole('button',{name:'Collection',exact:true}).click();
 await pick((await panelFor(article)).getByRole('combobox',{name:'Collection'}),'Ecology/Moss');
 await expect((await panelFor(article)).locator('aside output')).toHaveText('Saved');
 const worker=extension.serviceWorkers()[0]!;
 await article.bringToFront();
 const tabId=await worker.evaluate(async()=> (await (globalThis as unknown as {chrome:typeof import("wxt/browser").browser}).chrome.tabs.query({active:true,currentWindow:true}))[0]!.id);
 await library.goto(new URL('/popup.html?tab='+tabId,library.url()).href);
 await expect(library.getByText('trees')).toBeVisible();
 await expect(library.getByText('Ecology/Moss')).toBeVisible();
 await library.getByRole('button',{name:/Even in deep shade/}).click();
 await expect((await panelFor(article)).locator('aside')).toBeVisible();
});
test('D-13 four colors survive edits, recolor and remove',async({article})=>{
 for (const color of ['ochre','moss','fjord','clay']){
  await article.locator('p').first().selectText();
  await article.getByRole('toolbar').getByRole('button',{name:colorName(color)}).click();
  await expect.poll(()=>article.evaluate(c=>CSS.highlights.get('gari-'+c)?.size,color)).toBe(1);
 }
 await article.reload();
 await expect.poll(()=>article.evaluate(()=>CSS.highlights.get('gari-clay')?.size)).toBe(1);
 await article.evaluate(() => {
   const paragraph = document.querySelector('p')!;
   paragraph.before(document.createTextNode('A later introduction.'));
   paragraph.innerHTML = 'Even in deep shade, <em>moss</em> holds water between its leaves.';
 });
 for (const color of ['ochre','moss','fjord','clay']) {
   await expect.poll(() => article.evaluate(name => {
     const mark = CSS.highlights.get('gari-' + name);
     const range = mark && [...mark][0];
     return range?.toString();
   }, color)).toBe('Even in deep shade, moss holds water between its leaves.');
 }
 await article.keyboard.press('Alt+s');
 await (await panelFor(article)).locator('section:has(blockquote.fjord)').getByLabel('Color').press('g');
 await expect.poll(()=>article.evaluate(()=>CSS.highlights.get('gari-moss')?.size)).toBe(2);
 await (await panelFor(article)).locator('section:has(blockquote.clay)').getByRole('button',{name:'Remove'}).click();
 await expect((await panelFor(article)).locator('aside section')).toHaveCount(3);
 await article.reload();
 await expect.poll(() => article.evaluate(() => ['ochre','moss','fjord','clay'].map(name =>
   CSS.highlights.get('gari-' + name)?.size))).toEqual([1,2,0,0]);
});
test('D-17 pin a page note through reload and resize',async({article})=>{
 await article.keyboard.press('Alt+n');
 await (await panelFor(article)).getByRole('textbox',{name:'Note'}).fill('Pinned here');
 await expect((await panelFor(article)).locator('aside output')).toHaveText('Saved');
 await article.reload();
 await expect(article.locator('button.pin')).toBeVisible();
 await article.setViewportSize({width:480,height:640});
 await expect(article.locator('button.pin')).toBeInViewport();
 await expect(article.locator('button.pin')).toHaveText('Note');
 await article.locator('button.pin').click();
 await expect((await panelFor(article)).getByRole('textbox',{name:'Note'})).toHaveValue('Pinned here');
});
test('D-18 highlight visibility follows the saved preference',async({article,library})=>{
 await article.locator('p').first().selectText();
 await article.getByRole('button',{name:'Pink'}).click();
 const count=()=>article.evaluate(()=>CSS.highlights.get('gari-clay')?.size);
 await expect.poll(count).toBe(1);
 await openSettings(library,'Highlights & notes');
 await library.getByLabel('Show highlights automatically').uncheck();
 await article.reload();
 await expect.poll(count).toBe(0);
 await article.keyboard.press('Alt+s');
 await (await panelFor(article)).getByRole('button',{name:'Show highlights'}).click();
 await expect.poll(count).toBe(1);
 await library.getByLabel('Show highlights automatically').check();
 await article.reload();
 await expect.poll(count).toBe(1);
});

test('a hostile site cannot read sidebar fields, record keys, or synthesize saves', async ({article, library}) => {
  const leak = 'PrivateNightingale907';
  await article.evaluate(() => {
    const host = document.querySelector('[data-gari]')!;
    const log: string[] = [];
    const capture = (value: string) => {
      log.push(value);
      document.documentElement.dataset.probe = log.join('|');
    };
    for (const type of ['keydown','beforeinput','input','paste']) {
      window.addEventListener(type, event => {
        capture(event instanceof KeyboardEvent ? event.key : (event as InputEvent).data || '');
      }, true);
    }
    window.addEventListener('message', event => capture(JSON.stringify(event.data) || ''));
    host.shadowRoot!.querySelector<HTMLButtonElement>('.bar button')!.click();
    for (const key of ['n','b','s','l']) document.dispatchEvent(new KeyboardEvent('keydown', {key, altKey:true, bubbles:true}));
  });
  await expect(article.locator('iframe[title="Page annotations"]')).not.toBeVisible();
  await library.reload();
  await expect(library.getByText('No annotations')).toBeVisible();
  await article.keyboard.press('Alt+n');
  const panel = (await panelFor(article));
  await panel.getByRole('textbox',{name:'Note'}).pressSequentially(leak);
  await panel.locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
 await pick(panel.getByRole('combobox',{name:'Tags'}),'private-tag-1708');
  await expect(panel.locator('aside output')).toHaveText('Saved');
  const inspection = await article.evaluate(() => {
    const root = document.querySelector('[data-gari]')!.shadowRoot!;
    const frame = root.querySelector('iframe[title="Page annotations"]') as HTMLIFrameElement|null;
    const channel = new MessageChannel();
    frame?.contentWindow!.postMessage({kind:'gari-sidebar',token:crypto.randomUUID()}, '*', [channel.port2]);
    return {hasDocument:!!frame?.contentDocument, fields:root.querySelectorAll('input,textarea').length,
      html:root.innerHTML, log:document.documentElement.dataset.probe || ''};
  });
  expect(inspection.hasDocument).toBe(false);
  expect(inspection.fields).toBe(0);
  expect(inspection.html + inspection.log.replaceAll('|','')).not.toContain(leak);
  expect(inspection.html + inspection.log).not.toContain('private-tag-1708');
  await panel.locator('.row-actions').getByRole('button',{name:'Note',exact:true}).click();
  await expect(panel.getByRole('textbox',{name:'Note'})).toHaveValue(leak);
  await article.reload();
  await expect(article.locator('button.pin')).toHaveText('Note');
  await article.locator('button.pin').click();
  await expect(panel.getByRole('textbox',{name:'Note'})).toHaveValue(leak);
});

test('sensitive form values and hidden text never enter offline copies', async ({article, library}) => {
  await article.evaluate(() => {
    document.querySelector('main')!.insertAdjacentHTML('beforeend',
      '<form><div>credential-471</div></form><input value="personal-388"><textarea>private-199</textarea>' +
      '<span hidden>hidden-572</span><div contenteditable>draft-873</div>');
  });
  await article.keyboard.press('Alt+l');
  await expect(article.getByText('Added to Later')).toBeVisible();
  await library.reload();
  await library.getByRole('button',{name:'Read later',exact:true}).click();
  await cardAction(library.getByRole('article').first(), 'Open offline copy');
  const copy = library.locator('.snapshot').first();
  await expect(copy).toContainText('moss holds water');
  await expect(copy).not.toContainText(/credential-471|personal-388|private-199|hidden-572|draft-873/);
});

test('shortcut changes apply to the current tab, panel and reloaded document', async ({library, article}) => {
  await openSettings(library,'Shortcuts');

  await library.getByRole('button',{name:/Toggle panel/}).click();
  await library.getByRole('button',{name:'Change',exact:true}).click();
  await library.getByRole('button',{name:'Record shortcut'}).press('q');
  await expect(library.getByText('Saved', {exact:true})).toBeVisible();
  let panel;
  await article.keyboard.press('Alt+s');
  await expect(article.locator('iframe[title="Page annotations"]')).not.toBeVisible();
  await article.keyboard.press('Alt+q');
  panel=await panelFor(article);
  await expect(panel.getByRole('heading',{name:'Gari'})).toBeVisible();
  await panel.getByRole('button',{name:'Back to page'}).press('Alt+q');
  await expect(article.locator('iframe[title="Page annotations"]')).not.toBeVisible();
  await article.reload();
  await article.locator('[data-gari]').waitFor({state:'attached'});
  await article.keyboard.press('Alt+q');
  panel=await panelFor(article);
  await expect(panel.getByRole('heading',{name:'Gari'})).toBeVisible();
});

test('Kindle transfer includes notebook text and excludes account controls and scripts', async ({article,extension}) => {
  await article.route('https://read.amazon.com/notebook', route => route.fulfill({
    contentType:'text/html',
    body:'<header>Private account 882</header><input id="kp-notebook-annotations-asin" value="B0000ABCDE">' +
      '<main id="kp-notebook-annotations"><h3>Collected essays</h3><p class="authors">By A. Reader</p>' +
      '<section class="a-spacing-base"><span id="annotationHighlightHeader">Location 72</span>' +
      '<span id="highlight" data-session="sensitive">A remembered passage.</span></section>' +
      '<script type="application/json">"internal"</script><input type="hidden" value="token"></main>',
  }));
  await article.goto('https://read.amazon.com/notebook');
  await article.locator('[data-gari]').waitFor({state:'attached'});
  await article.bringToFront();
  const result = await extension.serviceWorkers()[0]!.evaluate(async () => {
    const api = (globalThis as unknown as {chrome:typeof import('wxt/browser').browser}).chrome;
    const [tab] = await api.tabs.query({active:true,currentWindow:true});
    return api.tabs.sendMessage(tab!.id!, {action:'kindle'});
  });
  expect(result.html).toContain('A remembered passage.');
  expect(result.html).toContain('Collected essays');
  expect(result.html).toContain('Location 72');
  expect(result.html).toContain('B0000ABCDE');
  expect(result.html).not.toMatch(/Private account|sensitive|internal|token/);
});

test('keyboard shortcuts read the current range before selectionchange arrives',async({article,library})=>{
  await article.evaluate(()=>document.addEventListener('selectionchange',e=>e.stopImmediatePropagation(),true));
  await article.locator('p').first().selectText();
  await article.keyboard.press('Alt+h');
  await expect(article.getByText('Saved')).toBeVisible();
  await article.locator('p').last().selectText();
  await article.keyboard.press('Alt+n');
  const editor=(await panelFor(article));
  await expect(editor.getByRole('textbox',{name:'Note'}).first()).toBeVisible();
  await library.reload();
  await expect(library.getByRole('article')).toHaveCount(2);
  // Home groups the two saves in reading order. Only the Alt+N range has a note.
  await expect(library.getByRole('article').first()).toContainText('deep shade');
  await expect(library.getByRole('article').last()).toContainText('hand lens');
  const saved=await readRows(library);
  expect(saved.find(row=>row.sticky)?.anchor?.quote.exact).toContain('hand lens');
});
