// SPDX-License-Identifier: AGPL-3.0-or-later
import {openSettings} from './v2-navigation';
import {test,expect} from './fixture';
test('D-30 opt-in private matches on Google, Bing and DuckDuckGo',async({library,article,extension})=>{
 await article.locator('p').first().selectText();
 await expect(article.getByRole('toolbar',{name:'Gari annotation tools'})).toBeVisible();
 await article.keyboard.press('Alt+h');
 await expect(article.getByText('Saved',{exact:true})).toBeVisible();
 await library.reload();
 await expect(library.locator('article blockquote mark')).toHaveText('Even in deep shade, moss holds water between its leaves.');
 const page=await extension.newPage();
 const urls=['https://www.google.com/search?q=moss','https://www.bing.com/search?q=moss','https://duckduckgo.com/?q=moss'];
 await page.route('https://**/*',route=>route.fulfill({contentType:'text/html',body:'<main>Search results</main>'}));
 await page.goto(urls[0]!);
 await page.locator('[data-gari]').waitFor({state:'attached'});
 await expect(page.locator('iframe[title="Library matches"]')).toHaveCount(0);
 await openSettings(library,'General');
 await library.getByLabel('Show library matches on search engines').check();
 const matches=page.frameLocator('iframe[title="Library matches"]');
 await expect(matches.getByText('Notes from the forest floor')).toBeVisible();
 for(const url of urls){
   await page.goto(url);
   await expect(matches.getByText('Notes from the forest floor')).toBeVisible();
   expect(await page.evaluate(()=>document.body.textContent)).not.toContain('forest floor');
 }
 await library.getByLabel('Show library matches on search engines').uncheck();
 await expect(page.locator('iframe[title="Library matches"]')).toHaveCount(0);
});
