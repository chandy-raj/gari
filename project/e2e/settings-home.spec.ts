// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Page } from '@playwright/test';
import { test, expect } from './fixture';
import { openSettings } from './v2-navigation';
import { writeRows } from './vault';

const masthead = (page: Page) => page.locator('.masthead');
const gear = (page: Page) => masthead(page).getByRole('button', { name: 'Settings', exact: true });
const home = (page: Page) => masthead(page).getByRole('button', { name: 'Home — Back to library', exact: true });

async function checkSettings(page: Page, category: string) {
  await expect(masthead(page).getByRole('heading', { name: 'Settings', level: 1, exact: true })).toBeVisible();
  await expect(masthead(page).getByRole('link', { name: 'Gari', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: category, level: 2, exact: true })).toBeVisible();
  await expect(home(page).locator('svg')).toBeVisible();
}

test('Settings opens General and Home restores the library search, section, scroll and focus', async ({
  library,
}) => {
  await writeRows(library, Array.from({ length: 30 }, (_, index) => ({
    id: 'field-' + index,
    title: 'Field guide ' + index,
    url: 'https://example.org/field/' + index,
    created: '2026-03-01',
    tags: [],
    color: 'moss' as const,
    note: index < 29 ? 'Rainforest observations' : 'Desert observations',
  })));
  await library.reload();
  const search = library.getByRole('searchbox', { name: 'Search notes and highlights' });
  await search.fill('Rainforest');
  await expect(library.getByRole('article')).toHaveCount(29);
  const section = library.getByRole('heading', { name: 'All saves', exact: true });
  await expect(section).toBeVisible();
  await library.evaluate(() => window.scrollTo(0, 650));
  await expect.poll(() => library.evaluate(() => window.scrollY)).toBeGreaterThan(400);
  const position = await library.evaluate(() => window.scrollY);
  await gear(library).click();
  await checkSettings(library, 'General');
  await expect.poll(() => library.evaluate(() => window.scrollY)).toBe(0);
  await openSettings(library, 'Appearance');
  await home(library).press('Enter');
  await expect(gear(library)).toBeFocused();
  await expect(search).toHaveValue('Rainforest');
  await expect(section).toBeVisible();
  await expect(library.getByRole('article')).toHaveCount(29);
  await expect.poll(() => library.evaluate(() => window.scrollY)).toBe(position);
  await gear(library).press('Enter');
  await checkSettings(library, 'General');
});

test('Escape cancels shortcut recording before it can leave Settings', async ({ library }) => {
  await openSettings(library, 'Shortcuts');
  await library.getByRole('button', { name: /^Add note\b/ }).click();
  const change = library.getByRole('button', { name: 'Change', exact: true });
  await change.click();
  const capture = library.getByRole('button', { name: 'Record shortcut' });
  await expect(capture).toBeFocused();
  await library.keyboard.press('Escape');
  await expect(capture).toHaveCount(0);
  await expect(change).toBeVisible();
  await checkSettings(library, 'Shortcuts');
  await library.getByRole('heading', { name: 'Shortcuts', level: 2 }).click();
  await library.keyboard.press('Escape');
  await expect(gear(library)).toBeFocused();
  await expect(library.getByRole('navigation', { name: 'Library', exact: true })).toBeVisible();
});

test('a narrow #privacy deep link has a working Home button without prior library history', async ({
  library,
}) => {
  const address = new URL('/library.html#privacy', library.url()).href;
  const tab = await library.context().newPage();
  try {
    await tab.setViewportSize({ width: 360, height: 720 });
    await tab.goto(address);
    await checkSettings(tab, 'Privacy & security');
    await expect(tab.getByLabel('Settings category', { exact: true })).toHaveValue('Privacy & security');
    await expect(home(tab)).toBeInViewport();
    expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await home(tab).click();
    await expect(gear(tab)).toBeFocused();
    await expect(tab.getByRole('heading', { name: 'Highlights', level: 1, exact: true })).toBeVisible();
    expect(new URL(tab.url()).hash).toBe('');
  } finally {
    await tab.close();
  }
});

test('narrow Home keeps navigation, long notes and view controls within reach', async ({library}) => {
  await library.setViewportSize({width:320,height:720});
  await writeRows(library, [{
    id:'long',title:'Field guide',url:'https://example.org/field',created:'2026-03-01',
    tags:[],color:'moss' as const,note:'Tree '.repeat(20)+'fern'.repeat(45),
  }]);
  await library.reload();
  const browse=library.getByRole('button',{name:'Browse library'});
  const rail=library.getByRole('navigation',{name:'Library',exact:true});
  await expect(rail).toBeHidden();
  await browse.press('Enter');
  await expect(rail).toBeVisible();
  await rail.getByRole('button',{name:'Notes',exact:true}).press('Escape');
  await expect(browse).toBeFocused();
  await expect(rail).toBeHidden();
  await browse.click();
  await rail.getByRole('button',{name:'Notes',exact:true}).click();
  await expect(library.getByRole('heading',{name:'Notes',exact:true})).toBeVisible();
  await expect(rail).toBeHidden();
  await expect(browse).toBeFocused();
  await expect(library.getByRole('article')).toHaveCount(1);
  for (const view of ['list','compact','grid']) {
    await library.getByRole('button',{name:view+' view',exact:true}).click();
    expect(await library.evaluate(()=>document.documentElement.scrollWidth),view).toBeLessThanOrEqual(320);
  }
});
