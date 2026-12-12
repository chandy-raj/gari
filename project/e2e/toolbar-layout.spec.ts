// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { openSettings } from './v2-navigation';

test('compact tools share an icon scale and separate the two extra rows in both themes', async ({article,library})=>{
  const strip=article.getByRole('toolbar');
  for(const theme of ['dark','light']){
    await openSettings(library,'Appearance');
    await library.getByLabel('Theme',{exact:true}).selectOption(theme);
    await expect(article.locator('[data-gari]')).toHaveAttribute('data-palette',theme);
    await article.setViewportSize({width:320,height:600});
    await article.locator('main p').first().selectText();
    await expect(strip).toBeVisible();
    expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(40);
    const more=strip.getByRole('button',{name:'More marks'});
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded','true');
    const reactions=strip.getByRole('group',{name:'Reactions'});
    const actions=strip.getByRole('group',{name:'Drawing and notes'});
    await expect(reactions.getByRole('button')).toHaveCount(7);
    await expect(actions.getByRole('button')).toHaveCount(6);
    for(const row of [reactions,actions]){
      await expect(row).toHaveCSS('border-top-width','1px');
      await expect(row).toHaveCSS('border-top-style','solid');
    }
    expect(await reactions.evaluate(e=>getComputedStyle(e).backgroundColor)).not.toBe(await actions.evaluate(e=>getComputedStyle(e).backgroundColor));
    const dimensions=await strip.locator('svg:visible').evaluateAll(icons=>icons.map(el=>[el.getBoundingClientRect().width,el.getBoundingClientRect().height]));
    expect(dimensions.length).toBeGreaterThan(10);
    expect(dimensions.every(([w,h])=>w===17&&h===17)).toBeTruthy();
    await expect(reactions.getByRole('button',{name:'Important'})).toHaveCSS('font-size','14px');
    expect(await strip.locator('.dot').first().evaluate(el=>getComputedStyle(el,'::before').width)).toBe('14px');
    const box=(await strip.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(7);
    expect(box.x+box.width).toBeLessThanOrEqual(313);
    expect(box.height).toBeLessThanOrEqual(115);
    await more.click();
    await expect(reactions).toBeHidden();
    await article.keyboard.press('Escape');
    await article.evaluate(()=>getSelection()?.removeAllRanges());
  }
});
