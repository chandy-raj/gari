// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Page, expect } from '@playwright/test';

export async function openSettings(page: Page, category: string) {
  await expect(page.locator('.masthead')).toBeVisible();
  if (category === 'Import & export') category = 'Import & export notes';
  if (!(await page.locator('.settings-open').isVisible()))
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const picker = page.getByLabel('Settings category', {exact:true});
  if (await picker.isVisible()) {
    await picker.selectOption({label:category});
    return;
  }
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('button', { name: category, exact: true })
    .click();
}

// Chromium does not expose its side-panel target as a Playwright Page.
// Exercise the actual extension document with the same source-tab binding
// as the dedicated-view fallback. Check native open independently.
export async function panelFor(article: Page) {
  const context = article.context();
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await article.bringToFront();
  const id = await worker.evaluate(async () => {
    const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
    return (await api.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  });
  expect(id).toBeTruthy();
  const url = new URL('/sidebar.html?source=' + id, worker.url()).href;
  const existing = context.pages().find((p) => p.url() === url);
  if (existing) return existing;
  const panel = await context.newPage();
  await panel.goto(url);
  await expect(panel.locator('header')).toBeVisible();
  return panel;
}

export async function back(page: Page) {
  await expect(page.locator('.masthead')).toBeVisible();
  const control = page.getByRole('button', { name: 'Back to library' });
  if (await control.isVisible()) await control.click();
}
export async function workspace(page: Page, name: 'Classroom' | 'Organize' | 'Outlines') {
  await back(page);
  const nav = page.getByRole('navigation',{name:'Library',exact:true});
  if(name==='Organize'){
    const trigger=nav.getByText('Collections',{exact:true});
    const manage=nav.getByRole('button',{name:'Manage collections',exact:true});
    if(!await manage.isVisible())await trigger.click();
    await manage.click();
  }else await nav.getByRole('button',{name,exact:true}).click();
}

export async function pick(field: import('@playwright/test').Locator, values: string) {
  for (const value of values.split(',').map((v) => v.trim())) {
    await field.fill(value);
    await field.press('Enter');
  }
}
export { colorName } from '../lib/palette';
