// SPDX-License-Identifier: AGPL-3.0-or-later
import {openSettings,workspace} from './v2-navigation';
import { chromium, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from './fixture';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readRows, writeRows, vaultFixture } from './vault';
import { networkGuard } from './network-guard';
import type { Exchange } from '../lib/classroom-files';

const metadata = {
  email: ['fixture-student', 'example.invalid'].join('@'),
  birthdate: '2009-06-17',
  location: 'synthetic location 4921',
};
async function classRecords(page: Page) {
  return vaultFixture<{ readings: unknown[]; members: unknown[]; drafts: unknown[] }>(
    page,
    "(async()=>({readings:await db.table('readings').toArray(),members:await db.table('members').toArray(),drafts:await db.table('drafts').toArray()}))()",
  );
}
type FilePacket = Awaited<ReturnType<typeof packet>>;
// Inspect the actual download without trusting the importer's filtering.
function inspect(file: FilePacket, code: string): Exchange {
  const body = JSON.parse(file.buffer.toString());
  expect(Object.keys(body).sort()).toEqual(['id', 'iv', 'payload', 'version']);
  const data = Buffer.from(body.payload, 'base64url');
  const decipher = createDecipheriv(
    'aes-128-gcm',
    Buffer.from(code, 'base64url'),
    Buffer.from(body.iv, 'base64url'),
  );
  decipher.setAuthTag(data.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]).toString());
}
// Simulate a different producer using a valid code and extra student attributes.
function withMetadata(file: FilePacket, code: string) {
  const original = inspect(file, code);
  const changed = {
    ...original,
    ...metadata,
    rubric: { ...original.rubric, ...metadata },
    annotations: original.annotations.map((row) => ({ ...row, ...metadata })),
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-128-gcm', Buffer.from(code, 'base64url'), iv);
  const payload = Buffer.concat([
    cipher.update(JSON.stringify(changed)),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {
    ...file,
    buffer: Buffer.from(
      JSON.stringify({
        id: original.id,
        version: 1,
        iv: iv.toString('base64url'),
        payload: payload.toString('base64url'),
      }),
    ),
  };
}

async function classroom(page: Page, quote: string) {
  await openSettings(page,'Import & export');
  await page.getByLabel('Import files').setInputFiles({
    name: 'example.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'URL,Title,Highlights,Sticky notes\nhttps://example.org/forest,Forest,' + quote + ',My reflection',
    ),
  });
  await page.getByRole('button', {name:'Import 2 items',exact:true}).click();
  await expect(page.getByText('2 added',{exact:true})).toBeVisible();
  const row = (await readRows(page)).find((row) => row.anchor)!;
  await writeRows(page, [
    { ...row, ...metadata, author: metadata.email, description: metadata.birthdate },
    { ...row, id: crypto.randomUUID(), private: true, note: 'Private annotation' },
    { ...row, id: crypto.randomUUID(), anchor: undefined, pin: 0, note: 'Private page pin' },
    {
      ...row,
      id: crypto.randomUUID(),
      anchor: undefined,
      sticky: { x: 25, y: 50, width: 300, height: 180, minimized: false },
      note: 'Free-floating note',
    },
    {
      ...row,
      id: crypto.randomUUID(),
      anchor: undefined,
      sticky: { x: 80, y: 80, width: 300, height: 180, minimized: true, paragraph: row.anchor },
      note: 'Private sticky',
    },
  ]);
  await page.reload();
  await workspace(page,'Classroom');
  return page.getByRole('region', { name: 'Classroom' });
}
async function packet(page: Page, label: string) {
  const ready = page.waitForEvent('download');
  await page.getByRole('button', { name: label, exact: true }).click();
  const download = await ready;
  return {
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: await readFile(await download.path()),
  };
}
test('D-44 and P-13 teacher and student exchange work with only a display name and no student profile metadata', async ({
  library,
}) => {
  const folder = path.resolve(process.env.GARI_TEST_BUILD || '.output/chrome-mv3');
  const guard = await networkGuard();
  const profile = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    proxy: guard.proxy,
    args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder],
  });
  try {
    guard.observe(profile);
    const worker = profile.serviceWorkers()[0] ?? (await profile.waitForEvent('serviceworker'));
    const other = await profile.newPage();
    await other.goto(new URL('/library.html', worker.url()).href);
    const teacher = await classroom(library, 'Teacher observation');
    const student = await classroom(other, 'Student observation');
    const teacherRows = await readRows(library);
    const studentRows = await readRows(other);
    await teacher.getByLabel('Class name').fill('Field studies');
    await teacher.getByLabel('Assigned reading').selectOption('https://example.org/forest');
    await expect(
      teacher.getByText(/Private annotation|Private page pin|Private sticky|Free-floating note/),
    ).toHaveCount(0);
    await teacher.getByLabel('Reading prompt').fill('Which source is credible?');
    await teacher.getByRole('button', { name: 'Create class' }).click();
    await teacher.getByLabel('Student display name').fill('River');
    await teacher.getByRole('button', { name: 'Add student' }).click();
    const key = await teacher.getByLabel('Join code').inputValue();
    const assignment = await packet(library, 'Download assignment');
    const task = inspect(assignment, key);
    const expected = (quote: string) => [{ id: expect.any(String), quote, note: 'My reflection' }];
    expect(task).toEqual({
      id: expect.any(String),
      sequence: 1,
      kind: 'assignment',
      name: 'Field studies',
      display: 'River',
      prompt: 'Which source is credible?',
      url: 'https://example.org/forest',
      annotations: expected('Teacher observation'),
    });
    expect(assignment.buffer.toString()).not.toContain('River');
    await student.getByLabel('Student code').fill('AAAAAAAAAAAAAAAAAAAAAA');
    await student.getByLabel('Class file').setInputFiles(assignment);
    await expect(student.getByRole('alert')).toBeVisible();
    await student.getByLabel('Student code').fill(key);
    await student.getByLabel('Class file').setInputFiles(withMetadata(assignment, key));
    await expect(student.getByText('Which source is credible?')).toBeVisible();
    await expect(student.getByText('Teacher observation', { exact: true })).toBeVisible();
    await expect(student.getByText('Student observation', { exact: true })).toBeVisible();
    await expect(student.getByRole('checkbox', { name: 'Include' })).toHaveCount(1);
    await student.getByRole('radio', { name: 'Credible 3' }).check();
    await student.getByRole('radio', { name: 'Relevant 2' }).check();
    await student.getByRole('radio', { name: 'Current 1' }).check();
    await student.getByLabel('Reason').fill('The study cites sources.');
    const work = await packet(other, 'Submit work');
    expect(work.buffer.toString()).not.toContain('Student observation');
    const homework = inspect(work, key);
    expect(homework).toEqual({
      ...task,
      kind: 'work',
      sequence: 2,
      annotations: expected('Student observation'),
      rubric: { Credible: 3, Relevant: 2, Current: 1, reason: 'The study cites sources.' },
    });
    await teacher.getByLabel('Class file').setInputFiles(withMetadata(work, key));
    await expect(teacher.getByText('Student observation', { exact: true })).toBeVisible();
    await expect(teacher.getByText('The study cites sources.')).toBeVisible();
    await teacher.getByLabel('Feedback 1').fill('Which citations?');
    await expect(teacher.getByText('Saved', { exact: true })).toBeVisible();
    await library.reload();
    await workspace(library,'Classroom');
    await expect(teacher.getByLabel('Feedback 1')).toHaveValue('Which citations?');
    const response = await packet(library, 'Return feedback');
    const feedback = inspect(response, key);
    expect(feedback).toEqual({
      ...homework,
      kind: 'feedback',
      sequence: 3,
      annotations: [{ ...homework.annotations[0], feedback: 'Which citations?' }],
    });
    expect(response.buffer.toString()).not.toContain('Which citations?');
    await student.getByLabel('Class file').setInputFiles(withMetadata(response, key));
    await expect(student.getByText('Which citations?', { exact: true })).toBeVisible();
    await other.reload();
    await workspace(other,'Classroom');
    await expect(student.getByText('Which citations?', { exact: true })).toBeVisible();
    const membership = { id: task.id, code: key, assignment: task, work: homework, feedback };
    expect(await classRecords(library)).toEqual({
      readings: [
        {
          id: expect.any(String),
          name: task.name,
          prompt: task.prompt,
          url: task.url,
          annotations: task.annotations,
        },
      ],
      members: [{ ...membership, role: 'teacher' }],
      drafts: [{ id: task.id + '-2', comments: { [homework.annotations[0]!.id]: 'Which citations?' } }],
    });
    expect(await classRecords(other)).toEqual({
      readings: [],
      members: [{ ...membership, role: 'student' }],
      drafts: [],
    });
    expect(await readRows(library)).toEqual(teacherRows);
    expect(await readRows(other)).toEqual(studentRows);
    await other.screenshot({ path: test.info().outputPath('classroom.png'), fullPage: true });
  } finally {
    await profile.close();
    await guard.close();
  }
});
