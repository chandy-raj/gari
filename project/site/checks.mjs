// SPDX-License-Identifier: AGPL-3.0-or-later
import { strict as assert } from 'node:assert';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { preview } from './preview.mjs';

const server = await preview();
const files = await readdir('dist');
const pages = files.filter((name) => name.endsWith('.html'));
for (const file of [
  'index.html',
  'features.html',
  'migrate.html',
  'docs.html',
  'privacy.html',
  'license.html',
  'security.html',
  'source.html',
  'help.html',
  'install.html',
  'robots.txt',
  'sitemap.xml',
  'security.txt',
  'og-dark.png',
  'og-light.png',
])
  assert(files.includes(file), 'Missing ' + file);
const disclosure = await readFile('dist/.well-known/security.txt', 'utf8');
assert.match(disclosure, /^Contact: https:\/\//m);
assert.match(disclosure, /^Expires: /m);
assert.equal(await readFile('dist/security.txt', 'utf8'), disclosure);
await mkdir('reports', { recursive: true });
const browser = await chromium.launch({ channel: 'chromium' });
const rejected = [];
const errors = [];
async function context(settings = {}) {
  const profile = await browser.newContext({ serviceWorkers: 'block', ...settings });
  // Route every page request through this recording, fail-closed proxy before DNS.
  await profile.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const referrer = route.request().headers().referer;
    if (
      url.origin !== server.origin ||
      route.request().method() !== 'GET' ||
      !url.pathname.startsWith('/gari/') ||
      url.search ||
      !files.includes(url.pathname.slice(6) || 'index.html') ||
      (referrer && referrer !== server.url + 'site.css')
    ) {
      rejected.push(url.origin);
      return route.abort();
    }
    return route.continue();
  });
  profile.on('page', (page) => {
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
  });
  return profile;
}
try {
  const profile = await context({ viewport: { width: 1440, height: 960 }, colorScheme: 'light' });
  const page = await profile.newPage();
  const targets = new Map();
  const fragments = new Map();
  for (const name of pages) {
    const response = await page.goto(server.url + name);
    assert.equal(response.status(), 200, name);
    assert.equal(await page.locator('main h1').count(), 1, name);
    assert.equal(await page.locator('meta[name="description"]').count(), 1, name);
    assert.equal(await page.locator('meta[property="og:image"]').count(), 2, name);
    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert(policy.includes("default-src 'none'") && !/unsafe-|https?:/.test(policy), name + ' CSP');
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
      'rgb(0, 0, 0)',
      name,
    );
    assert.equal(await page.evaluate(() => document.cookie), '');
    const links = await page
      .locator('a[href],link[rel="stylesheet"],script[src],img[src]')
      .evaluateAll((nodes) => nodes.map((n) => n.href || n.src));
    for (const link of links) {
      const url = new URL(link);
      if (url.origin !== server.origin) {
        assert.match(url.protocol, /^(https|mailto):$/);
        continue;
      }
      assert(url.pathname.startsWith('/gari/'), 'Broken project prefix on ' + name);
      const hash = decodeURIComponent(url.hash.slice(1));
      url.hash = '';
      if (!targets.has(url.href)) targets.set(url.href, new Set());
      if (hash) targets.get(url.href).add(hash);
    }
    fragments.set(
      page.url(),
      await page.locator('[id]').evaluateAll((nodes) => nodes.map((node) => node.id)),
    );
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    assert.deepEqual(
      result.violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.target)]),
      [],
      name + ' axe',
    );
    await page.screenshot({ path: 'reports/' + name.replace('.html', '.png'), fullPage: true });
  }
  for (const [link, hashes] of targets) {
    const response = await profile.request.get(link, { maxRedirects: 0 });
    assert.equal(response.status(), 200, 'Missing ' + link);
    for (const hash of hashes) assert(fragments.get(link)?.includes(hash), 'Missing ' + link + '#' + hash);
  }
  await page.goto(server.url);
  await page.getByRole('link', { name: 'Try a sample' }).click();
  await page.waitForURL('**/try.html');
  await page.locator('#passage').evaluate((node) => {
    const text = node.firstChild;
    const r = document.createRange();
    r.setStart(text, 0);
    r.setEnd(text, 12);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(r);
  });
  await page.getByRole('button', { name: 'Moss', exact: true }).click();
  const selected = await page.locator('#passage mark.moss').textContent();
  assert.equal(selected.length, 12);
  const editing = await new AxeBuilder({ page })
    .withTags(['wcag2aa', 'wcag2a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  assert.deepEqual(
    editing.violations.map((v) => v.id),
    [],
    'Editing a sample note',
  );
  await page
    .getByRole('textbox', { name: 'Note', exact: true })
    .fill('Ephemeral sample annotation <img src="https://invalid.example/">');
  await page.getByRole('button', { name: 'Save note' }).click();
  assert.equal(await page.locator('#results img').count(), 0);
  const search = page.getByRole('searchbox');
  await search.fill('Ephemeral');
  assert.match(await page.locator('#results').innerText(), /Ephemeral sample annotation/);
  await search.fill('Absent');
  assert.equal(await page.locator('#results li').count(), 0);
  await search.fill('');
  assert.equal(await page.locator('#results li').count(), 1);
  await page.getByRole('button', { name: 'Select a sentence' }).click();
  await page.getByRole('button', { name: 'Clay', exact: true }).click();
  assert.equal(await page.locator('#passage mark').count(), 2);
  assert.equal(await page.locator('#results li').count(), 2);
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
  await page.reload();
  assert.equal(await page.locator('#results li').count(), 0);
  for (const color of ['Ochre', 'Moss', 'Fjord blue', 'Clay']) {
    await page.getByRole('button', { name: 'Select a sentence' }).click();
    await page.getByRole('button', { name: color, exact: true }).click();
    assert.equal(await page.locator('#passage mark').count(), 1);
    await page.getByRole('button', { name: 'Reset' }).click();
    assert.equal(await page.locator('#passage mark').count(), 0);
  }
  assert.deepEqual(
    await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]),
    [],
  );
  await page.goto(server.url);
  assert.match(await page.locator('[data-install]').innerText(), /Chrome|Chromium/);
  await page.getByRole('checkbox', { name: 'Pause demo' }).check();
  assert.equal(await page.locator('.motion').isVisible(), false);
  await page.locator('.still').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByRole('checkbox', { name: 'Pause demo' }).uncheck();
  await page.getByRole('radio', { name: 'Light', exact: true }).check();
  await page.reload();
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
    'rgb(247, 245, 242)',
  );
  await page.screenshot({ path: 'reports/home-light.png', fullPage: true });
  const light = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(
    light.violations.map((v) => v.id),
    [],
    'Light theme axe',
  );
  await page.getByRole('radio', { name: 'System', exact: true }).check();
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(0, 0, 0)');
  assert.equal(await page.locator('.motion').isVisible(), false);
  assert.deepEqual(await profile.cookies(), []);
  for (const [browserName, agent] of [
    ['Chrome', 'Chrome/123.0 Safari/537.36'],
    ['Firefox', 'Firefox/130.0'],
    ['Edge', 'Chrome/123 Safari/537 Edg/122.0'],
    ['Opera', 'Chrome/123 Safari/537 OPR/99.0'],
    ['Safari', 'Version/17.4 Safari/605.1'],
  ]) {
    const simulated = await context({ userAgent: 'Mozilla/5.0 ' + agent });
    const landing = await simulated.newPage();
    await landing.goto(server.url);
    const action = landing.locator('[data-install]');
    assert((await action.innerText()).includes(browserName));
    assert.equal(
      await action.evaluate((button) => button.href),
      await landing.locator('[data-browser="' + browserName + '"]').evaluate((link) => link.href),
    );
    await simulated.close();
  }
  const portable = await context({
    javaScriptEnabled: false,
    viewport: { width: 375, height: 820 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await portable.newPage();
  for (const name of pages) {
    await phone.goto(server.url + name);
    const width = await phone.evaluate(() => document.documentElement.scrollWidth);
    assert(width <= 375, name + ' overflows on mobile at ' + width);
    assert(await phone.locator('main h1').isVisible());
    if (name === 'index.html') await phone.screenshot({ path: 'reports/mobile.png', fullPage: true });
  }
  assert.deepEqual(rejected, []);
  assert.deepEqual(errors, []);
  console.log(
    pages.length +
      ' pages passed axe, internal links, mobile without JavaScript, CSP and network privacy checks.',
  );
} finally {
  await browser.close();
  await server.close();
}
