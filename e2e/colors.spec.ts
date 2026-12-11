// SPDX-License-Identifier: AGPL-3.0-or-later
import {panelFor,openSettings,colorName,back} from './v2-navigation';
import { test, expect } from './fixture';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Annotation } from '../lib/model';

function message(value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(bytes.length);
  return Buffer.concat([size, bytes]);
}

async function exportCallouts(rows: Annotation[]) {
  const vault = await mkdtemp(join(tmpdir(), 'gari-color-check-'));
  try {
    const data = execFileSync(process.execPath, ['companion/dist/cli.js', '--native'], {
      env: { GARI_VAULT: vault, GARI_DB: join(vault, 'database.sqlite') },
      input: Buffer.concat([
        message({ action: 'sync', rows }),
        message({ action: 'obsidian', ids: rows.map((row) => row.id) }),
      ]),
    });
    const first = data.readUInt32LE(0);
    const output = JSON.parse(data.subarray(8 + first).toString());
    expect(output).toMatchObject({ ok: true, count: 1, uris: [] });
    const notes = (await readdir(vault)).filter((file) => file.endsWith('.md'));
    expect(notes).toHaveLength(1);
    const text = await readFile(join(vault, notes[0]!), 'utf8');
    return Array.from(text.matchAll(/^> \[!(gari-\w+)\]/gm), (match) => match[1]!);
  } finally {
    await rm(vault, { recursive: true, force: true });
  }
}

test('D-14 four highlight colors agree across page, sidebar, library, HTML and Obsidian callouts', async ({
  article,
  library,
  extension,
}) => {
  const palette = {
    ochre: 'rgb(232, 205, 135)',
    moss: 'rgb(199, 212, 167)',
    fjord: 'rgb(180, 210, 225)',
    clay: 'rgb(231, 189, 178)',
  };
  await article.locator('main').evaluate(main=>{
    for(const line of ['Fresh rain collects on the fronds.', 'By noon the path is dry again.']){
      const p=document.createElement('p');p.textContent=line;main.append(p);
    }
  });
  for (const [index, [name, rgb]] of Object.entries(palette).entries()) {
    await article.locator('p').nth(index).selectText();
    await article.getByRole('toolbar').getByRole('button', { name:colorName(name) }).click();
    await expect
      .poll(() => article.evaluate((key) => CSS.highlights.get('gari-' + key)?.size, name))
      .toBe(1);
    expect(
      await article
        .locator('p')
        .first()
        .evaluate(
          (el, color) => getComputedStyle(el, '::highlight(gari-' + color + ')').backgroundColor,
          name,
        ),
    ).toBe(rgb);
  }
  await article.keyboard.press('Alt+s');
  const frame = (await panelFor(article));
  await library.reload();
  const dark={ochre:'rgb(81, 64, 28)',moss:'rgb(48, 68, 37)',fjord:'rgb(36, 61, 76)',clay:'rgb(84, 46, 41)'};
  for(const [name,rgb] of Object.entries(dark)){
    await expect(frame.locator('blockquote.' + name)).toHaveCSS('border-left-color',rgb);
    await expect.poll(()=>library.locator('article.passage-row.'+name).evaluate(el=>getComputedStyle(el,'::before').backgroundColor)).toBe(rgb);
  }
  await openSettings(library,'Appearance');
  await library.getByLabel('Theme',{exact:true}).selectOption('light');
  await back(library);
  for (const [name, rgb] of Object.entries(palette)) {
    await expect(frame.locator('blockquote.' + name)).toHaveCSS('border-left-color', rgb);
    await expect.poll(()=>library.locator('article.passage-row.'+name).evaluate(el=>getComputedStyle(el,'::before').backgroundColor)).toBe(rgb);
  }
  await library.getByRole('button',{name:'Open offline copy'}).click();
  for(const [name,rgb] of Object.entries(palette)){
    await expect(library.locator('dialog .snapshot mark.'+name)).toHaveCSS('background-color',rgb);
  }
  await library.keyboard.press('Escape');
  await openSettings(library,'Import & export');
  const download = async (format: string) => {
    await library.getByLabel('Export format').selectOption(format);
    const ready = library.waitForEvent('download');
    await library.getByRole('button', { name: 'Export', exact: true }).click();
    return readFile(await (await ready).path(), 'utf8');
  };
  const html = await download('html');
  const json = JSON.parse(await download('json'));
  const rows: Annotation[] = json.items.map((item: Record<string, Annotation>) => item['urn:gari:record']);
  const preview = await extension.newPage();
  await preview.setContent(html);
  await expect(preview.locator('mark')).toHaveCount(4);
  for (const [index, row] of rows.entries()) {
    await expect(preview.locator('mark').nth(index)).toHaveCSS('background-color', palette[row.color]);
  }
  const callouts = await exportCallouts(rows);
  expect(callouts.sort()).toEqual(
    Object.keys(palette)
      .map((name) => 'gari-' + name)
      .sort(),
  );
  await preview.setContent(
    callouts.map((callout) => '<div class="callout" data-callout="' + callout + '"></div>').join(''),
  );
  await preview.addStyleTag({ path: 'companion/gari-callouts.css' });
  for (const [name, rgb] of Object.entries(palette)) {
    const callout = preview.locator('[data-callout="gari-' + name + '"]');
    await expect(callout).toHaveCSS('background-color', rgb);
  }
});
