// SPDX-License-Identifier: AGPL-3.0-or-later
import {openSettings,workspace,back} from './v2-navigation';
import { test, expect } from './fixture';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function start(library: Page) {
  await openSettings(library,'Import & export');
  await library
    .getByLabel('Import files')
    .setInputFiles({
      name: 'diigo.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'URL,Title,Description,Tags,Highlights,Sticky notes\nhttps://example.org/paper,Paper title,Summary,science,First passage,Reviewer note',
      ),
    });
  await library.getByRole('button', {name:'Import 2 items',exact:true}).click();
  await expect(library.getByText('2 added',{exact:true})).toBeVisible();
  await workspace(library,'Outlines');
  const panel = library.getByRole('region', { name: 'Research outline' });
  await panel.getByLabel('New outline').fill('Synthesis');
  await panel.getByRole('button', { name: 'Create', exact: true }).click();
  return panel;
}
async function populate(library: Page) {
  const panel = await start(library);
  await panel.getByLabel('Outline text').fill('Opening');
  await panel.getByRole('button', { name: 'Heading' }).click();
  const drop = panel.getByLabel('Outline entries');
  for (const type of ['Page', 'Highlight', 'Note']) {
    await panel
      .getByRole('button', { name: new RegExp('^' + type + ' ·') })
      .first()
      .dragTo(drop);
  }
  await panel.getByLabel('Outline text').fill('Conclusion');
  await panel.getByRole('button', { name: 'Add text' }).click();
  await panel.getByRole('button', { name: 'Indent 2', exact: true }).click();
  return panel;
}

test('D-24 creates, drags, nests and reorders outline entries', async ({ library }) => {
  const panel = await populate(library);
  const items = panel.locator('[data-depth]');
  await expect(items).toHaveCount(5);
  await expect(items.nth(1)).toHaveAttribute('data-depth', '1');
  await expect(items.nth(1)).toContainText('Paper title');
  await expect(items.nth(2)).toContainText('First passage');
  await expect(items.nth(3)).toContainText('Reviewer note');
  await panel.getByRole('button', { name: 'Move up 5' }).click();
  await expect(items.nth(3)).toContainText('Conclusion');
  await library.reload();
  await workspace(library,'Outlines');
  await expect(items.nth(3)).toContainText('Conclusion');
  await library.screenshot({ path: 'test-results/outline.png', fullPage: true });
});

test('D-25 outline creation and deletion preserve library contents and order', async ({ library }) => {
  await openSettings(library,'Import & export');
  await library.getByLabel('Import files').setInputFiles({
    name:'outline-baseline.csv',mimeType:'text/csv',
    buffer:Buffer.from(['URL,Title,Created,Tags,Highlights,Sticky notes',
      'https://example.org/b,Paper B,2026-03-02,biology,Second passage,Review B',
      'https://example.org/a,Paper A,2026-03-01,anatomy,First passage,Review A',
      'https://example.org/c,Paper C,2026-03-03,climate,Third passage,Review C'].join('\n')),
  });
  await library.getByRole('button', {name:'Import 6 items',exact:true}).click();
  await expect(library.getByText('6 added',{exact:true})).toBeVisible();
  const snapshot=async()=>{
    await back(library);
    await library.getByRole('button',{name:'All saves',exact:true}).click();
    const articles=library.locator('.results article');
    await expect(articles).toHaveCount(6);
    const visible=await articles.allTextContents();
    await openSettings(library,'Import & export');
    await library.getByLabel('Export format').selectOption('json');
    const ready=library.waitForEvent('download');
    await library.getByRole('button',{name: 'Export', exact: true}).click();
    const data=JSON.parse(await readFile(await (await ready).path(),'utf8'));
    expect(data.items).toHaveLength(6);
    expect(new Set(data.items.map((item:{id:string})=>item.id)).size).toBe(6);
    return {visible,records:data.items};
  };
  const before=await snapshot();
  await workspace(library,'Outlines');
  const panel=library.getByRole('region',{name:'Research outline'});
  await panel.getByLabel('New outline').fill('Isolation');
  await panel.getByRole('button',{name:'Create',exact:true}).click();
  await expect(panel.getByLabel('Outline entries')).toBeVisible();
  expect(await snapshot()).toEqual(before);
  await workspace(library,'Outlines');
  await panel
    .getByRole('button', { name: /^Highlight ·/ })
    .first()
    .click();
  await expect(panel.locator('[data-depth]')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Delete outline' }).click();
  await panel.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(panel.getByLabel('Outline entries')).toHaveCount(0);
  expect(await snapshot()).toEqual(before);
  await library.reload();
  expect(await snapshot()).toEqual(before);
});

test('D-26 exports a nested outline in Markdown, Obsidian, Google Docs text and HTML', async ({
  library,
}) => {
  const panel = await populate(library);
  for (const format of ['markdown', 'obsidian', 'text', 'html']) {
    await panel.getByLabel('Outline format').selectOption(format);
    const download = library.waitForEvent('download');
    await panel.getByRole('button', { name: 'Export outline' }).click();
    const contents = await readFile(await (await download).path(), 'utf8');
    expect(contents).toMatch(
      /Opening[\s\S]*Paper title[\s\S]*First passage[\s\S]*Reviewer note[\s\S]*Conclusion/,
    );
    if (format === 'html') expect(contents).toMatch(/Opening.*<ol><li>.*Paper title/);
    else expect(contents).toMatch(/\n(?: {4}|\t).*Paper title/);
  }
});

test('D-27 exports annotated APA, MLA and Chicago bibliographies', async ({ library }) => {
  const panel = await populate(library);
  for (const style of ['APA', 'MLA', 'Chicago']) {
    await panel.getByLabel('Citation style').selectOption(style);
    const download = library.waitForEvent('download');
    await panel.getByRole('button', { name: 'Bibliography', exact: true }).click();
    const body = await readFile(await (await download).path(), 'utf8');
    expect(body).toContain('Paper title');
    expect(body).toContain('Reviewer note');
    expect(body.match(/https:\/\/example.org\/paper/g)).toHaveLength(1);
    expect(body).toContain(style === 'APA' ? '(n.d.)' : style === 'MLA' ? '“Paper title.”' : 'Accessed');
  }
});
