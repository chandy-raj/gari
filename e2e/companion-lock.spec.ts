// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { writeRows } from './vault';
import { openSettings } from './v2-navigation';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

test('companion suspension precedes app lock, survives browser disconnect and requires explicit refresh', async ({
  library,
  extension,
}) => {
  test.setTimeout(60000);
  const root = await mkdtemp(join(tmpdir(), 'gari-app-lock-'));
  const file = join(root, 'mirror.sqlite');
  const passphrase = crypto.randomUUID();
  const row = {
    id: 'known',
    note: 'companion-test-' + crypto.randomUUID(),
    url: 'https://example.test/',
    title: 'Test',
    created: '2026-12-01',
    tags: [],
    color: 'moss' as const,
  };
  const env = { GARI_DB: file, GARI_TOKEN: crypto.randomUUID() };
  const cli = 'companion/dist/cli.js';
  const calls: string[] = [];
  let offline = false;
  try {
    execFileSync(process.execPath, [cli, '--authorize'], { env, stdio: 'pipe' });
    await library.exposeFunction('gariFixtureHost', (host: string, request: { action: string }) => {
      expect(host).toBe('org.gari.companion');
      expect(JSON.stringify(request)).not.toContain(passphrase);
      calls.push(request.action);
      if (offline) throw Error('Host offline');
      const body = Buffer.from(JSON.stringify(request));
      const size = Buffer.alloc(4);
      size.writeUInt32LE(body.length);
      const response = execFileSync(process.execPath, [cli, '--native'], {
        env,
        input: Buffer.concat([size, body]),
        stdio: 'pipe',
      });
      return JSON.parse(response.subarray(4).toString());
    });
    // Only the OS registration is replaced. The compiled extension and real
    // native CLI exchange one length-prefixed frame for each invocation.
    await library.addInitScript(() => {
      const api = globalThis as unknown as {
        chrome: { runtime: { sendNativeMessage: unknown } };
        gariFixtureHost: unknown;
      };
      api.chrome.runtime.sendNativeMessage = api.gariFixtureHost;
    });
    const suspended = () => {
      const raw = new DatabaseSync(file, { readOnly: true });
      try {
        return (
          !raw.prepare("SELECT 1 FROM agent_settings WHERE name='token'").get() &&
          !!raw.prepare("SELECT 1 FROM agent_settings WHERE name='appLock'").get()
        );
      } finally {
        raw.close();
      }
    };
    await writeRows(library, [row]);
    await library.reload();
    const open = async (name: string) => {
      const summary =
        name === 'App lock'
          ? library.locator('summary[aria-label="App lock"]')
          : library.locator('summary').filter({ hasText: new RegExp('^' + name + '$') });
      if (!(await summary.evaluate((node) => node.parentElement?.hasAttribute('open'))))
        await summary.click();
    };
    const button = (name: string) => library.getByRole('button', { name, exact: true });
    await openSettings(library, 'Integrations');
    await open('Companion · MCP agents');
    await button('Sync').click();
    await expect(library.getByText('1 synced', { exact: true })).toBeVisible();
    expect(suspended()).toBe(false);
    await openSettings(library, 'Privacy & security');
    await open('App lock');
    const enable = async () => {
      await library.getByLabel('New passphrase').fill(passphrase);
      await library.getByLabel('Confirm passphrase').fill(passphrase);
      await button('Enable lock').click();
    };
    offline = true;
    await enable();
    await expect(library.getByText(/App lock is still off/)).toBeVisible();
    expect(suspended()).toBe(false);
    offline = false;
    await enable();
    await expect(library.getByLabel('Unlock passphrase')).toBeVisible();
    expect(suspended()).toBe(true);
    expect(calls.at(-1)).toBe('suspendAgents');
    const url = library.url();
    await library.goto('about:blank');
    expect(suspended()).toBe(true);
    await library.goto(url);
    await library.getByLabel('Unlock passphrase').fill(passphrase);
    await button('Unlock').click();
    await expect(library.getByLabel('Unlock passphrase')).toBeHidden();
    await expect(library.getByRole('navigation', { name: 'Settings' })).toBeVisible();
    await openSettings(library, 'Integrations');
    await open('Companion · MCP agents');
    await expect(library.getByText(/App lock pauses the companion and MCP\. Disable/)).toBeVisible();
    expect(suspended()).toBe(true);
    await openSettings(library, 'Privacy & security');
    await open('App lock');
    await library.getByLabel('Current passphrase').fill(passphrase);
    await button('Disable lock').click();
    await expect(button('Enable lock')).toBeVisible();
    expect(suspended()).toBe(true);
    await openSettings(library, 'Integrations');
    await open('Companion · MCP agents');
    await button('Sync and resume').click();
    await expect(library.getByText('1 synced', { exact: true })).toBeVisible();
    expect(calls.slice(-2)).toEqual(['sync', 'resumeAgents']);
    expect(suspended()).toBe(false);
    expect(extension.pages().filter((p) => p.url().startsWith('https:'))).toHaveLength(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
