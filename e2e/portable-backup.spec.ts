// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { networkGuard } from './network-guard';
import { openSettings } from './v2-navigation';
import { readRows, vaultFixture } from './vault';

test('Partial P-11 encrypted backup restores private highlights and a PDF to a fresh profile offline', async ({
  library,
  article,
}, info) => {
  await article.locator('p').first().selectText();
  await article.keyboard.press('Alt+h');
  await expect(article.getByText('Saved', { exact: true })).toBeVisible();
  const [original] = await readRows(library);
  const id = original!.id;
  const note = 'stored only in backup 392518';
  await vaultFixture(
    library,
    `Promise.all([
    db.annotations.update(arg.id,{note:arg.note,private:true}),
    db.table('pdfs').add({url:'https://pdf.gari.invalid/one',blob:new Blob(['%PDF-one'],{type:'application/pdf'})}),
    db.table('settings').put({id:'readwise-token',value:'do-not-export-this-token'})
  ])`,
    { id, note },
  );
  await openSettings(library, 'Backups & sync');
  await library.getByRole('button', { name: 'Back up', exact: true }).click();
  const password = 'A sample password for this test only';
  await library.getByLabel('Passphrase', { exact: true }).fill(password);
  await library.getByLabel('Confirm passphrase').fill(password);
  const [download] = await Promise.all([
    library.waitForEvent('download'),
    library.getByRole('button', { name: 'Download .gari' }).click(),
  ]);
  const path = info.outputPath('sample.gari');
  await download.saveAs(path);
  const file = await readFile(path);
  expect(file.toString('utf8')).not.toContain(note);
  expect(file.toString('utf8')).not.toContain(password);
  const folder = resolve(process.env.GARI_TEST_BUILD || '.output/chrome-mv3');
  const guard = await networkGuard();
  const fresh = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    proxy: guard.proxy,
    args: [
      '--disable-extensions-except=' + folder,
      '--load-extension=' + folder,
      '--disable-background-networking',
    ],
  });
  guard.observe(fresh);
  try {
    const worker = fresh.serviceWorkers()[0] ?? (await fresh.waitForEvent('serviceworker'));
    const target = await fresh.newPage();
    await fresh.setOffline(true);
    await target.goto(new URL('/library.html', worker.url()).href);
    await openSettings(target, 'Backups & sync');
    await target.getByRole('button', { name: 'Restore', exact: true }).click();
    target.on('dialog', (dialog) => dialog.accept());
    await target.getByLabel('Choose .gari file').setInputFiles(path);
    await target.getByLabel('Passphrase', { exact: true }).fill('An incorrect password');
    await target.getByRole('button', { name: 'Restore library' }).click();
    await expect(target.getByText(/passphrase is incorrect/)).toBeVisible({ timeout: 15000 });
    expect(await readRows(target)).toHaveLength(0);
    await target.getByLabel('Passphrase', { exact: true }).fill(password);
    // Even without annotations a previous integration could send restored records.
    await vaultFixture(target, `db.table('settings').put({id:'readwise-connection',value:{send:true}})`);
    await target.getByRole('button', { name: 'Restore library' }).click();
    await expect(
      target.getByRole('status').filter({ hasText: /without accounts or integrations/ }),
    ).toBeVisible({ timeout: 15000 });
    expect(await readRows(target)).toHaveLength(0);
    await vaultFixture(target, `db.table('settings').delete('readwise-connection')`);
    await target.getByRole('button', { name: 'Restore library' }).click();
    await expect(target.getByText(/library records restored/)).toBeVisible({ timeout: 15000 });
    await target.goto(new URL('/library.html', worker.url()).href);
    await expect(target.getByRole('article')).toContainText(note);
    expect(await readRows(target)).toEqual([{ ...original, note, private: true }]);
    expect(await vaultFixture(target, `db.table('settings').get('readwise-token')`)).toBeUndefined();
    expect(
      await vaultFixture(
        target,
        `db.table('pdfs').get('https://pdf.gari.invalid/one').then(x=>x.blob.text())`,
      ),
    ).toBe('%PDF-one');
  } finally {
    await fresh.close();
    await guard.close();
  }
});
