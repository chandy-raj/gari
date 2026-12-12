// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor,openSettings} from './v2-navigation';
import {readFile} from 'node:fs/promises';
import type {Page} from '@playwright/test';
import {test,expect} from './fixture';
import {readRows} from './vault';

async function choose(page:Page, mark:string, paragraph=0){
  await page.locator('main p').nth(paragraph).selectText();
  const bar=page.getByRole('toolbar');
  await bar.getByRole('button',{name:'More marks'}).click();
  await bar.getByRole('button',{name:mark,exact:true}).click();
  await expect(bar).toBeHidden();
}
async function shift(page:Page){
  await page.reload();
  await page.locator('h1').evaluate(el=>el.before(document.createTextNode('An extra line of context.')));
  await expect(page.locator('[data-gari]')).toBeAttached();
}

test('L-11 underline, box and circle track edits, both themes, the sidebar and exports',async({article,library},info)=>{
  for(const [i,name] of ['Underline','Box','Circle'].entries()){
    await choose(article,name,i%2);
    await expect(article.locator('svg .'+name.toLowerCase()).first()).toBeAttached();
  }
  await shift(article);
  for(const theme of ['dark','light']){
    await library.reload();
    await openSettings(library,'Appearance');
    await library.getByLabel('Theme',{exact:true}).selectOption(theme);
    await expect(article.locator('[data-gari]')).toHaveAttribute('data-palette',theme);
    for(const shape of ['underline','box','circle']){
      const drawing=article.locator('svg .'+shape).first();
      await expect(drawing).toBeAttached();
      await expect.poll(async()=>{
        const y=(await article.locator('main p').nth(shape==='box'?1:0).boundingBox())!.y;
        return Math.abs((await drawing.boundingBox())!.y-y);
      }).toBeLessThan(36);
    }
    await article.screenshot({path:info.outputPath(theme+'.png')});
  }
  await article.locator('main p').last().selectText();
  await article.getByRole('button',{name:'More marks'}).click();
  await expect(article.getByRole('toolbar').getByRole('button',{name:'Circle',exact:true}).and(article.locator('[data-recent]'))).toBeVisible();
  await article.keyboard.press('Escape');
  await article.keyboard.press('Alt+s');
  const sidebar=(await panelFor(article));
  for(const name of ['Underline','Box','Circle'])await expect(sidebar.getByText(name,{exact:true})).toBeVisible();
  await openSettings(library,'Import & export');
  for(const format of ['html','md']){
    await library.getByLabel('Export format').selectOption(format);
    const ready=library.waitForEvent('download');
    await library.getByRole('button',{name: 'Export', exact: true}).click();
    const text=await readFile(await(await ready).path(),'utf8');
    for(const name of ['Underline','Box','Circle'])expect(text).toContain(name);
  }
});

test('L-13 labeled arrow reconnects two passages after edits and reload and stays private',async({article,library},info)=>{
  await choose(article,'Connect passages');
  expect(await readRows(library)).toHaveLength(0);
  await choose(article,'Finish connection',1);
  const sidebar=(await panelFor(article));
  await sidebar.getByLabel('Arrow label').fill('Moisture link 347');
  await expect(sidebar.locator('section output').first()).toHaveText('Saved');
  await shift(article);
  const arrow=article.locator('svg path.arrow');
  await expect(arrow).toBeAttached();
  const previous=await arrow.getAttribute('d');
  await article.locator('main p').last().evaluate(el=>el.before(document.createElement('hr')));
  await expect.poll(()=>arrow.getAttribute('d')).not.toBe(previous);
  await article.screenshot({path:info.outputPath('arrow.png')});
  await article.keyboard.press('Alt+s');
  await expect(sidebar.locator('blockquote')).toContainText('leaves. → Under a hand lens');
  await expect(sidebar.getByText('Arrow · Moisture link 347',{exact:true})).toBeVisible();
  await sidebar.getByRole('button',{name:'Edit details',exact:true}).click();
  await expect(sidebar.getByLabel('Arrow label')).toHaveValue('Moisture link 347');
  expect(await article.locator('[data-gari]').evaluate(el=>el.shadowRoot?.innerHTML)).not.toContain('Moisture link');
});

test('L-14 place built-in and personal symbols, filter and search by meaning',async({article,library},info)=>{
  for(const name of ['Question','Surprise','Important','Reread','Agree','Disagree'])await choose(article,name);
  await choose(article,'Custom symbol',1);
  const sidebar=(await panelFor(article));
  const symbol=sidebar.getByLabel('Margin symbol',{exact:true}).last();
  const meaning=sidebar.getByLabel('Symbol meaning',{exact:true}).last();
  // Advance to the meaning before a save can resolve, then type across
  // the panel refresh without refocusing the field between keystrokes.
  await symbol.evaluate(el=>el.addEventListener('input',()=>{
    el.parentElement!.querySelector<HTMLInputElement>('[aria-label="Symbol meaning"]')!.focus();
  },{once:true}));
  await symbol.fill('✿');
  await sidebar.keyboard.type('Pollinator',{delay:35});
  await expect(meaning).toBeFocused();
  await expect(symbol).toHaveValue('✿');
  await expect.poll(async()=>(await readRows(library)).find(row=>row.symbol==='✿')?.meaning).toBe('Pollinator');
  await shift(article);
  await expect(article.locator('[data-gari] .symbol-layer')).toHaveCount(1);
  await article.screenshot({path:info.outputPath('symbols.png')});
  expect(await article.locator('[data-gari]').evaluate(el=>el.shadowRoot?.innerHTML)).not.toMatch(/Pollinator|✿/);
  await library.reload();
  for(const term of ['mark:important','mark:pollinator','Pollinator']){
    await library.getByLabel('Search notes and highlights',{exact:true}).fill(term);
    await expect(library.locator('article')).toHaveCount(1);
    await expect(library.locator('article')).toContainText(term==='mark:important'?'⭐':'✿');
  }
});
