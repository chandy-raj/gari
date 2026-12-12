// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor,openSettings,back,pick} from './v2-navigation';
import {test,expect} from './fixture';
import {AxeBuilder} from '@axe-core/playwright';
test('library layouts, light and dark store captures, and keyboard search',async({library,article})=>{
 await article.setViewportSize({width:1280,height:800});
 await library.setViewportSize({width:1280,height:800});
 await article.locator('p').first().selectText();
 await article.screenshot({path:'test-results/selection.png',animations:'disabled'});
 await article.getByRole('button',{name:'Highlight + Sticky Note',exact:true}).click();
 const editor=(await panelFor(article));
 await editor.getByRole('textbox',{name:'Note'}).fill('Compare with the stream bank after rain.');
 await editor.locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
 await pick(editor.getByRole('combobox',{name:'Tags'}),'fieldwork, botany');
 await expect(editor.locator('output').first()).toHaveText('Saved');
 await article.screenshot({path:'test-results/annotation.png',animations:'disabled'});
 await library.reload();
 await openSettings(library,'Import & export');
 const contents='URL,Title,Tags,Highlights,Sticky notes\nhttps://example.org/marsh,The edge of the marsh,fieldwork,The waterline moved by the width of a hand overnight.,Check the tide log.\nhttps://example.org/light,Under the canopy,botany,The first light reaches the eastern slope at seven.,Try an earlier start tomorrow.';
 await library.getByLabel('Import files').setInputFiles({name:'diigo.csv',mimeType:'text/csv',buffer:Buffer.from(contents)});
 await library.getByRole('button',{name:'Import 4 items'}).click();
 await expect(library.getByText('4 added')).toBeVisible();
 await back(library);
 await expect(library.getByRole('article')).toHaveCount(3);
 await library.keyboard.press('Control+k');
 await expect(library.getByRole('searchbox')).toBeFocused();
 await library.keyboard.press('Tab');
 await library.evaluate(()=>window.scrollTo(0,0));
 await openSettings(library,'Appearance');
 await library.getByLabel('Theme',{exact:true}).selectOption('system');
 await back(library);
 await library.evaluate(()=>window.scrollTo(0,0));
 for(const view of ['list','compact','grid']){
   await library.getByRole('button',{name:view+' view'}).click();
   await expect(library.locator('.results.'+view)).toBeVisible();
   for(const colorScheme of ['light','dark'] as const){
     await library.emulateMedia({colorScheme,reducedMotion:'reduce'});
     await library.screenshot({path:'test-results/'+view+'-'+colorScheme+'.png',animations:'disabled'});
     expect((await new AxeBuilder({page:library}).setLegacyMode().analyze()).violations.map(v=>[v.id,v.nodes.map(n=>[n.target,n.failureSummary])])).toEqual([]);
   }
 }
});
