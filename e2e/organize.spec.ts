// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {openSettings,back,pick,workspace} from './v2-navigation';
import {test,expect} from './fixture';
import type {Page} from '@playwright/test';
async function seed(page:Page){
 await openSettings(page,'Import & export');
 await page.getByLabel('Import files').setInputFiles({name:'diigo.csv',mimeType:'text/csv',buffer:Buffer.from('URL,Title,Tags,Highlights\nhttps://example.org/one,Bog,"moss,water",Wet moss\nhttps://example.org/two,Wood,"moss,tree",Dry moss')});
 await page.getByRole('button', {name:'Import 4 items',exact:true}).click();
 await expect(page.getByText('4 added',{exact:true})).toBeVisible();
 await back(page);
}
test('D-06 add, combine, rename, merge and remove tags',async({library})=>{
 await seed(library);
 await back(library);
 await cardAction(library.getByRole('article').first(), 'Note');
 const tags=library.getByRole('combobox',{name:'Tags',exact:true});
 await pick(tags,'newtag');
 await expect(library.locator('article output').first()).toHaveText('Saved');
 await library.getByRole('button',{name:'Done',exact:true}).click();
 await library.getByRole('button',{name:'Filters'}).click();
 const filter=library.getByRole('group',{name:'Search filters'});
 await filter.getByRole('button',{name:'Tag',exact:true}).click();
 await filter.getByRole('button',{name:'moss',exact:true}).click();
 await expect(library.getByRole('article')).toHaveCount(2);
 await filter.getByRole('button',{name:'newtag',exact:true}).click();
 await library.keyboard.press('Escape');
 await expect(library.getByRole('article')).toHaveCount(1);
 await library.getByRole('button',{name:'AND',exact:true}).click();
 await expect(library.getByRole('article')).toHaveCount(2);
 await library.getByRole('button',{name:'Clear all',exact:true}).click();
 await workspace(library,'Organize');
 for(const [source,target] of [['newtag','forest'],['forest','moss'],['moss','']] as const){
  await library.getByLabel('Manage tag').selectOption(source);
  await library.getByLabel('Tag name').fill(target);
  await library.getByRole('button',{name:target?'Rename tag':'Delete tag'}).click();
  await expect(library.getByLabel('Manage tag').locator('option').filter({hasText:source})).toHaveCount(0);
 }
});
test('D-05 nested collection lifecycle and multiple membership',async({library})=>{
 await seed(library);
 await workspace(library,'Organize');
 const name=library.getByLabel('Collection name');
 const select=library.getByLabel('Manage collection');
 for(const path of ['Ecology','Ecology/Wetlands','Reading']){
  await name.fill(path);
  await library.getByRole('button',{name:'Create collection'}).click();
 }
 await select.selectOption('Reading');
 await library.getByRole('button',{name:'Move up',exact:true}).click();
 await expect(select.locator('option').nth(2)).toHaveText('Reading');
 await back(library);
 await cardAction(library.getByRole('article').first(), 'Note');
 await pick(library.getByRole('combobox',{name:'Collection',exact:true}),'Reading, Ecology/Wetlands');
 await expect(library.locator('article output').first()).toHaveText('Saved');
 await library.getByRole('button',{name:'Done',exact:true}).click();
 await workspace(library,'Organize');
 await select.selectOption('Ecology');
 await name.fill('Nature');
 await library.getByRole('button',{name:'Rename collection'}).click();
 await back(library);
 await expect(library.getByRole('article').first()).toContainText('Reading · Nature/Wetlands');
 await workspace(library,'Organize');
 await select.selectOption('Nature');
 await library.getByRole('button',{name:'Delete collection'}).click();
 await back(library);
 await expect(library.getByRole('article').first()).not.toContainText('Nature/Wetlands');
 await expect(library.getByRole('article').first()).toContainText('Reading');
});
