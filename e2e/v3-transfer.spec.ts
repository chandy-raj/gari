// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { openSettings } from './v2-navigation';
import { readRows, writeRows, vaultFixture } from './vault';
import { readFile } from 'node:fs/promises';
import type { Annotation } from '../lib/model';

const exact = 'The full passage survives export, including “quoted” punctuation and 🌿.';
const sample: Annotation = {
  id: 'a1',
  title: 'Forest',
  url: 'https://example.net/forest',
  note: 'Check the map',
  tags: ['moss', 'fern'],
  created: '2026-02-21T12:34:56Z',
  color: 'moss',
  collection: 'Garden/Ferns',
  collections: ['Garden/Ferns', 'Nature'],
  anchor: {
    quote: { type: 'TextQuoteSelector', exact, prefix: 'intro', suffix: 'end' },
    position: { type: 'TextPositionSelector', start: 5, end: 5 + exact.length },
  },
};
const hidden: Annotation = {
  ...sample,
  id: 'b2',
  title: 'Other',
  url: 'https://example.net/other',
  note: 'private-canary-449',
  color: 'fjord',
  tags: ['secret-527'],
  collection: 'Excluded',
  collections: ['Excluded'],
  private: true,
};
const picker = 'input[aria-label="Import files"]';
test('V3 transfer preview is local, removable and cancelable, scoped results open in Library', async ({
  library,
}, info) => {
  await writeRows(library, [hidden]);
  await library.reload();
  await openSettings(library, 'Import & export notes');
  const importCard = library.getByRole('region', { name: 'Import notes' }),
    exportCard = library.getByRole('region', { name: 'Export notes', exact: true });
  await expect(importCard).toBeVisible();
  await expect(exportCard.getByLabel('Export format').locator('option')).toHaveCount(4);
  const data = {
    name: 'new.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('URL,Title,Highlights\nhttps://example.net/forest,Forest,Moss'),
  };
  await library
    .locator(picker)
    .setInputFiles([
      data,
      { name: 'wrong.xyz', mimeType: 'application/octet-stream', buffer: Buffer.from('unsupported') },
    ]);
  await expect(importCard.getByText('2 new')).toBeVisible();
  await expect(importCard.getByText('1 issue')).toBeVisible();
  await importCard.getByRole('button', { name: 'Remove wrong.xyz' }).click();
  await expect(importCard.getByText('1 issue')).toHaveCount(0);
  await expect(importCard.getByRole('button', { name: 'Import 2 items' })).toBeVisible();
  expect(await readRows(library)).toEqual([hidden]);
  await importCard.getByRole('button', { name: 'Cancel' }).click();
  expect(await readRows(library)).toEqual([hidden]);
  for (const width of [1280, 375]) {
    await library.setViewportSize({ width, height: 880 });
    await library.screenshot({
      path: info.outputPath('transfer-' + width + '.png'),
      animations: 'disabled',
      fullPage: true,
    });
    const left = (await importCard.boundingBox())!,
      right = (await exportCard.boundingBox())!;
    if (width === 375) expect(left.y + left.height).toBeLessThanOrEqual(right.y);
    else expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    expect(await library.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await library.locator(picker).setInputFiles(data);
  await importCard.getByRole('button', { name: 'Import 2 items' }).click();
  await expect(importCard.getByText('2 added')).toBeVisible();
  await expect(exportCard.getByText('3 items')).toBeVisible();
  await importCard.getByRole('button', { name: 'View imported notes' }).click();
  await expect(library.locator('.results article')).toHaveCount(2);
  await expect(library.locator('.results')).not.toContainText(hidden.note);
});

test('V3 selection and collection exports exclude unrelated records and keys in all four formats', async ({
  library,
}) => {
  test.setTimeout(60000);
  await writeRows(library, [sample, hidden]);
  await vaultFixture(
    library,
    "db.table('settings').put({id:'annotation-meanings',value:{moss:'Botany',fjord:'excluded-legend-229'}})",
  );
  await library.reload();
  await library.getByRole('button', { name: 'Select', exact: true }).click();
  await library.getByRole('checkbox', { name: 'Select Forest', exact: true }).check();
  await openSettings(library, 'Import & export notes');
  const scope = library.getByLabel('Export scope');
  await expect(scope).toHaveValue('selection');
  for (const target of ['selection', 'collection:Garden/Ferns']) {
    await scope.selectOption(target);
    for (const format of ['json', 'html', 'md', 'csv']) {
      // Each export must actually have an unselected, private record to exclude.
      await writeRows(library, [hidden]);
      expect(await readRows(library)).toHaveLength(2);
      await library.getByLabel('Export format').selectOption(format);
      const ready = library.waitForEvent('download');
      await library.getByRole('button', { name: 'Export', exact: true }).click();
      const file = await ready;
      expect(file.suggestedFilename()).toBe('gari.' + format);
      const data = await readFile(await file.path());
      expect(data.toString()).not.toMatch(
        /private-canary-449|secret-527|excluded-legend-229|example.net\/other|Excluded/,
      );
      expect(data.toString()).toContain('Botany');
      await vaultFixture(library, 'db.annotations.clear()');
      await library
        .locator(picker)
        .setInputFiles({
          name: file.suggestedFilename(),
          mimeType: 'application/octet-stream',
          buffer: data,
        });
      await expect(library.getByText('1 new', { exact: true })).toBeVisible();
      expect(await readRows(library)).toEqual([]);
      await library.getByRole('button', { name: 'Import 1 item', exact: true }).click();
      await expect(library.getByText('1 added', { exact: true })).toBeVisible();
      expect(await readRows(library)).toEqual([sample]);
      await library
        .locator(picker)
        .setInputFiles({
          name: file.suggestedFilename(),
          mimeType: 'application/octet-stream',
          buffer: data,
        });
      await expect(library.getByText('1 duplicate', { exact: true })).toBeVisible();
      await expect(library.getByText('Nothing new to import.')).toBeVisible();
      await library
        .getByRole('region', { name: 'Import notes' })
        .getByRole('button', { name: 'Cancel' })
        .click();
      expect(await readRows(library)).toEqual([sample]);
    }
  }
});

test('daily history remains accessible when off, respects cancel and keeps newer edits', async ({
  library,
}, info) => {
  await writeRows(library, [sample, hidden]);
  await library.reload();
  await openSettings(library, 'Backups & sync');
  await expect(library.getByLabel('Backup date')).toHaveCount(0);
  await expect(library.getByLabel('Passphrase', { exact: true })).toHaveCount(0);
  await library.screenshot({ path: info.outputPath('backups.png'), animations: 'disabled' });
  await library.getByRole('button', { name: 'History', exact: true }).click();
  await expect(library.getByLabel('Backup date')).toBeVisible();
  await library.getByRole('switch', { name: 'Daily backups' }).uncheck();
  await vaultFixture(
    library,
    "Promise.all([db.annotations.delete('b2'),db.annotations.update('a1',{note:'newer edit'})])",
  );
  await library.getByRole('button', { name: 'Restore missing items' }).click();
  await expect(library.getByText('1 item restored')).toBeVisible();
  expect((await readRows(library)).find((row) => row.id === 'a1')?.note).toBe('newer edit');
  expect((await readRows(library)).find((row) => row.id === 'b2')?.note).toBe(hidden.note);
  await library.getByRole('button', { name: 'More backup actions' }).click();
  library.once('dialog', (d) => d.dismiss());
  await library.getByRole('button', { name: 'Clear backups' }).click();
  await expect(library.getByLabel('Backup date')).toBeVisible();
  library.once('dialog', (d) => d.accept());
  await library.getByRole('button', { name: 'Clear backups' }).click();
  await expect(library.getByText('No backups yet')).toBeVisible();
  await library.getByRole('button', { name: 'Back up', exact: true }).click();
  await expect(library.getByLabel('Passphrase', { exact: true })).toBeVisible();
  await library.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(library.getByLabel('Confirm passphrase')).toHaveCount(0);
  await expect(library.getByRole('button', { name: 'Restore library' })).toBeDisabled();
  await library.getByRole('button', { name: 'Set up', exact: true }).click();
  await expect(library.getByLabel('Passphrase', { exact: true })).toHaveCount(0);
  await expect(library.getByRole('button', { name: 'Join folder' })).toBeVisible();
});

test('keyboard export, independent notices and a cleared selection cannot broaden disclosure', async ({
  library,
}, info) => {
  await writeRows(library, [sample, hidden]);
  await library.reload();
  await openSettings(library, 'Appearance');
  await library.getByLabel('Theme', { exact: true }).selectOption('light');
  await library.getByRole('button', { name: 'Back to library' }).click();
  await library.getByRole('button', { name: 'Select', exact: true }).click();
  await library.getByRole('checkbox', { name: 'Select Forest', exact: true }).check();
  await openSettings(library, 'Import & export notes');
  await expect(library.getByLabel('Export scope')).toHaveValue('selection');
  const card = library.getByRole('region', { name: 'Export notes', exact: true });
  const pickerButton = library.getByRole('button', { name: 'Choose files' });
  const dialog = library.waitForEvent('filechooser');
  await pickerButton.press('Enter');
  await (
    await dialog
  ).setFiles({ name: 'unknown.csv', mimeType: 'text/csv', buffer: Buffer.from('not supported') });
  await expect(library.getByText(/Use a supported export/)).toBeVisible();
  const format = card.getByLabel('Export format');
  await format.selectOption('md');
  await format.focus();
  await expect(format).toHaveValue('md');
  await library.keyboard.press('Tab');
  await expect(card.getByRole('button', { name: 'Export', exact: true })).toBeFocused();
  const ready = library.waitForEvent('download');
  await library.keyboard.press('Enter');
  expect((await ready).suggestedFilename()).toBe('gari.md');
  await expect(card.getByText(/gari\.md · 1 item/)).toBeVisible();
  await expect(library.getByText(/Use a supported export/)).toBeVisible();
  await library.screenshot({
    path: info.outputPath('transfer-light.png'),
    animations: 'disabled',
    fullPage: true,
  });
  await library.getByRole('button', { name: 'Back to library' }).click();
  await library.getByRole('checkbox', { name: 'Select Forest', exact: true }).uncheck();
  await openSettings(library, 'Import & export notes');
  await expect(library.getByLabel('Export scope')).toHaveValue('selection');
  await expect(card.getByText('No items selected.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Export', exact: true })).toBeDisabled();
});

test('narrow backup tasks keep controls and blocking notices in view', async ({ library }, info) => {
  await openSettings(library, 'Backups & sync');
  await library.setViewportSize({ width: 350, height: 780 });
  for (const action of ['History', 'Back up', 'Restore', 'Set up']) {
    await library.getByRole('button', { name: action, exact: true }).press('Enter');
    if (action === 'Set up') await library.getByRole('button', { name: 'New folder' }).press('Enter');
    await expect(library.locator('.bk-task')).toHaveCount(1);
    expect(await library.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(350);
    await library.screenshot({
      path: info.outputPath('narrow-' + action + '.png'),
      animations: 'disabled',
      fullPage: true,
    });
  }
});

test('a dropped PDF and notes require approval, without restarting a watch or sharing', async ({
  library,
}) => {
  await openSettings(library, 'Import & export notes');
  await expect(library.getByRole('button', { name: 'Export', exact: true })).toBeDisabled();
  const guarded = { ...sample, private: true, watch: true, shared: true };
  await library.locator('.io-drop').evaluate((drop, record) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['%PDF-1.7\nlocal fixture'], 'forest.pdf', { type: 'application/pdf' }));
    transfer.items.add(new File([JSON.stringify([record])], 'forest.json', { type: 'application/json' }));
    drop.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, cancelable: true, bubbles: true }));
  }, guarded);
  const attached = () =>
    vaultFixture(library, "db.table('pdfs').get(arg).then(row=>row?.blob.text())", sample.url);
  await expect(library.getByText('1 PDF', { exact: true })).toBeVisible();
  expect(await readRows(library)).toEqual([]);
  expect(await attached()).toBeUndefined();
  await library.getByRole('button', { name: 'Import 2 items' }).click();
  await expect(library.getByText('1 added · 1 PDF attached')).toBeVisible();
  expect(await readRows(library)).toEqual([{ ...sample, private: true }]);
  expect(await attached()).toBe('%PDF-1.7\nlocal fixture');
});
