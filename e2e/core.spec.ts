// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {panelFor} from './v2-navigation';
import {test,expect} from './fixture';
import {AxeBuilder} from '@axe-core/playwright';
test('library loads with bundled fonts and accessible controls',async({library})=>{
  await expect(library.getByRole('heading',{name:'Highlights'})).toBeVisible();
  await expect(library.getByText('No annotations')).toBeVisible();
  await library.evaluate(()=>document.fonts.ready);
  for(const colorScheme of ['light','dark'] as const){
    await library.emulateMedia({colorScheme,reducedMotion:'reduce'});
    await library.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(resolve));
      await Promise.allSettled(document.getAnimations().map(animation => animation.finished));
    });
    await library.screenshot({path:'test-results/empty-'+colorScheme+'.png'});
    expect((await new AxeBuilder({page:library}).setLegacyMode().analyze()).violations).toEqual([]);
  }
});
test('D-09 offline library, search and saved copy',async({library,article,extension})=>{
  await article.locator('p').first().selectText();
  await article.getByRole('button',{name:'Highlight + Sticky Note',exact:true}).click();
  await (await panelFor(article)).getByRole('textbox',{name:'Note',exact:true}).fill('Bryophytes **retain** moisture.');
  await expect((await panelFor(article)).locator('aside output').first()).toHaveText('Saved');
  await article.screenshot({path:'test-results/sidebar.png'});
  await extension.setOffline(true);
  await library.reload();
  await library.getByRole('searchbox').fill('bryophytes');
  await expect(library.getByRole('article').first()).toContainText('moss holds water');
  await cardAction(library.getByRole('article').first(), 'Open offline copy');
  await expect(library.locator('.snapshot').first()).toContainText('small gardens');
  await library.screenshot({path:'test-results/offline.png'});
});
