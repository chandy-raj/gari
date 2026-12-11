// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect, chromium, type Page } from '@playwright/test';
import { build } from 'vite';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

async function fixture(dir: string) {
  await cp(resolve(process.env.GARI_STUDY_TEST_BUILD || '.output/chrome-mv3'), dir, { recursive: true });
  const file = join(dir, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  const origin = 'http://127.0.0.1/*';
  expect(manifest.optional_host_permissions).toContain(origin);
  expect(manifest.host_permissions ?? []).not.toContain(origin);
  // Headless Chrome cannot click the browser permission prompt. Grant the mock host only.
  manifest.host_permissions = [origin];
  await writeFile(file, JSON.stringify(manifest));
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      target: 'esnext',
      lib: { entry: resolve('e2e/study-harness.ts'), formats: ['iife'], name: 'StudyHarness' },
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  if (!bundle || !('output' in bundle)) throw Error('Missing test entry');
  for (const part of bundle.output) {
    if (part.type === 'chunk') await writeFile(join(dir, 'study.js'), part.code);
    if (part.type === 'asset' && part.fileName.endsWith('.css'))
      await writeFile(join(dir, 'study.css'), part.source);
  }
  await writeFile(
    join(dir, 'study.html'),
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Study</title><meta name="color-scheme" content="dark"><link rel="stylesheet" href="./study.css"><style>body{background:black;margin:16px}</style><main id="app"></main><script src="./study.js"></script></html>',
  );
  const extension = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + dir,
      '--load-extension=' + dir,
      '--disable-background-networking',
      '--disable-sync',
      '--no-first-run',
      '--proxy-server=http://127.0.0.1:1',
      '--proxy-bypass-list=<-loopback>',
    ],
  });
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  const open = async (mode: string) => {
    const page = await extension.newPage();
    await page.setViewportSize({ width: 352, height: 820 });
    await page.goto(new URL('/study.html#' + mode, worker.url()).href);
    return page;
  };
  return { extension, open };
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
function custom(edition: number) {
  const pack = {
    id: 'example-pack',
    name: 'Example glossary',
    language: 'en',
    edition,
    source: 'Example',
    attribution: 'Example authors',
    license: 'CC0-1.0',
    entries: [{ word: 'mosses', meaning: 'A test meaning ' + edition }],
  };
  const sha256 = createHash('sha256').update(JSON.stringify(pack)).digest('hex');
  return {
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'gari-dictionary/1', pack, sha256 })),
  };
}
test('V2-05 offline pack handling, chosen definition, word cache and interrupted update', async () => {
  const info = test.info();
  const { extension, open } = await fixture(info.outputPath('disposable'));
  try {
    const attempts: string[] = [];
    await extension.route(/^https?:/, (route) => {
      attempts.push(route.request().url());
      return route.abort();
    });
    await extension.setOffline(true);
    const reader = await open('dictionary');
    await button(reader, 'Use English').click();
    await expect(reader.getByText(/small green plant/)).toBeVisible();
    await reader.screenshot({ path: info.outputPath('dictionary.png') });
    const list = await open('words');
    await expect(list.getByText('No saved words')).toBeVisible();
    await button(reader, 'Save to Words').click();
    await expect(reader.getByText('Saved to Words')).toBeVisible();
    const settings = await open('dictionaries');
    await button(settings, 'Use Kannada').click();
    await button(settings, 'Set default').click();
    await expect(settings.locator('.study-row').first()).toContainText('Kannada');
    await reader.reload();
    await reader.getByRole('combobox', { name: 'Dictionary', exact: true }).selectOption('gari-kn');
    await expect(reader.getByText(/No entry in this pack/)).toBeVisible();
    const input = settings.getByLabel('Import dictionary');
    await input.setInputFiles(custom(1));
    await expect(button(settings, 'Install pack')).toBeDisabled();
    await settings.getByRole('checkbox').check();
    await button(settings, 'Install pack').click();
    await expect(settings.getByRole('status')).toHaveText('Installed');
    const broken = custom(2);
    broken.buffer = broken.buffer.subarray(0, 80);
    await input.setInputFiles(broken);
    await expect(settings.getByText(/Installed packs are unchanged/)).toBeVisible();
    await settings.reload();
    await expect(settings.getByText('Example glossary').locator('..')).toContainText('Edition 1');
    await input.setInputFiles(custom(2));
    await settings.getByRole('checkbox').check();
    await button(settings, 'Install update').click();
    await expect(settings.getByRole('status')).toHaveText('Updated');
    await expect(settings.getByText('Example glossary').locator('..')).toContainText('Edition 2');
    await settings
      .locator('.study-row')
      .filter({ hasText: 'English · Field notes' })
      .filter({ hasText: /^English/ })
      .getByRole('button', { name: 'Remove', exact: true })
      .click();
    await button(settings, 'Remove pack').click();
    await expect(settings.getByText('Pack removed')).toBeVisible();
    await list.reload();
    await expect(list.getByText(/small green plant/)).toBeVisible();
    await expect(list.getByText(/Gari field glossary/)).toBeVisible();
    expect(attempts).toEqual([]);
  } finally {
    await extension.close();
  }
});
test('V2-06 explicit Anki preview, cancel, local deck creation and retry after a lost response', async () => {
  const info = test.info();
  const { extension, open } = await fixture(info.outputPath('disposable'));
  try {
    const calls: string[] = [];
    let added = 0;
    await extension.route(/^https?:/, async (route) => {
      const request = route.request();
      expect(request.url()).toBe('http://127.0.0.1:8765/');
      expect(request.headers().referer).toBeUndefined();
      expect(request.headers().cookie).toBeUndefined();
      expect(request.postData()).not.toContain('example.org');
      const { action, params } = request.postDataJSON();
      calls.push(action);
      if (action === 'addNote') {
        expect(params.note.deckName).toBe('Field study');
        expect(params.note.fields).toEqual({ Front: 'Mosses', Back: 'Plants in shade' });
        added++;
        return route.abort('failed');
      }
      const reply: Record<string, unknown> = {
        deckNames: ['Default', 'Biology'],
        modelNames: ['Basic', 'Cloze'],
        modelFieldNames: ['Front', 'Back'],
        createDeck: 100,
        findNotes: added ? [101] : [],
      };
      expect(reply[action]).toBeDefined();
      await route.fulfill({ json: { result: reply[action], error: null } });
    });
    const cancel = await open('anki');
    await expect(cancel.getByLabel('Front')).toHaveValue('Mosses');
    await button(cancel, 'Cancel').click();
    await expect(cancel.getByText('Closed')).toBeVisible();
    expect(calls).toEqual([]);
    const reader = await open('dictionary');
    await button(reader, 'Use English').click();
    await button(reader, 'Prepare Anki card').click();
    await expect(reader.getByLabel('Back')).toHaveValue(/small green plant/);
    await reader.getByLabel('Back').fill('Plants in shade');
    await reader.getByLabel('Front').fill('Mosses');
    await reader.getByLabel('Include source').uncheck();
    await expect(reader.getByRole('group', { name: 'Card preview 1' })).not.toContainText('example.org');
    expect(calls).toEqual([]);
    await button(reader, 'Load decks').click();
    await expect(reader.getByText('Connected to Anki')).toBeVisible();
    await reader.getByLabel('Deck', { exact: true }).fill('Field study');
    await reader.getByRole('button', { name: /Create deck/ }).click();
    await expect(reader.getByText('Deck created')).toBeVisible();
    await reader.screenshot({ path: info.outputPath('anki.png') });
    expect(added).toBe(0);
    await button(reader, 'Add to Anki').click();
    await expect(reader.getByLabel('Back')).toHaveValue('Plants in shade');
    await button(reader, 'Retry · Add to Anki').click();
    await expect(reader.getByText('1 already in Anki')).toBeVisible();
    expect(added).toBe(1);
    expect(calls.filter((name) => name === 'findNotes')).toHaveLength(2);
    const preferences = await open('anki-settings');
    await preferences.locator('.anki-settings > summary').click();
    await preferences.getByText('Deck & connection', {exact:true}).click();
    await expect(preferences.getByLabel('Deck', { exact: true })).toHaveValue('Field study');
  } finally {
    await extension.close();
  }
});

test('Anki preferences require an explicit test, hide the saved key and only show a current connection after success', async () => {
  const { extension, open } = await fixture(test.info().outputPath('isolated-anki'));
  const calls: string[] = [];
  try {
    await extension.route(/^https?:/, async (route) => {
      expect(route.request().url()).toBe('http://127.0.0.1:8765/');
      const { action, key, params } = route.request().postDataJSON();
      calls.push(action);
      expect(params).toEqual({});
      if (action === 'requestPermission') {
        expect(key).toBeUndefined();
        return route.fulfill({
          json: { result: { permission: 'granted', requireApikey: true }, error: null },
        });
      }
      expect(key).toBe('temporary test only');
      expect(['deckNames', 'modelNames']).toContain(action);
      return route.fulfill({
        json: { result: action === 'deckNames' ? ['Default'] : ['Basic'], error: null },
      });
    });
    const page = await open('anki-settings');
    const anki = page.locator('.anki-settings');
    await expect(anki).not.toHaveAttribute('open', '');
    await anki.locator(':scope > summary').click();
    const testControl = button(page, 'Test connection');
    await expect(testControl).toBeEnabled();
    expect(calls).toEqual([]);
    await testControl.click();
    await expect(page.getByText(/Enter your AnkiConnect API key/)).toBeVisible();
    const field = page.getByLabel('AnkiConnect API key', { exact: false });
    await field.fill('temporary test only');
    await testControl.click();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    await expect(field).toHaveValue('');
    expect(calls).toEqual(['requestPermission', 'requestPermission', 'deckNames', 'modelNames']);
    await page.reload();
    await anki.locator(':scope > summary').click();
    await expect(page.getByText(/Last connected/)).toBeVisible();
    await expect(page.getByText('Not tested', { exact: true })).toBeVisible();
    expect(calls).toHaveLength(4);
    await testControl.click();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    await button(page, 'Forget Anki settings').click();
    await expect(page.getByText(/Anki preferences cleared/)).toBeVisible();
    await testControl.click();
    await expect(page.getByText(/Enter your AnkiConnect API key/)).toBeVisible();
    expect(calls).not.toContain('addNote');
  } finally {
    await extension.close();
  }
});
