// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
import { writeRows } from './vault';
import { openSettings } from './v2-navigation';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

test('MCP agents UI pairs without grants, checks scope and explicitly revokes through the compiled native CLI', async ({
  library,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'gari-agents-ui-'));
  try {
    await library.exposeFunction('gariAgentHost', (host: string, message: unknown) => {
      expect(host).toBe('org.gari.companion');
      const body = Buffer.from(JSON.stringify(message));
      const prefix = Buffer.alloc(4);
      prefix.writeUInt32LE(body.length);
      const reply = execFileSync(process.execPath, ['companion/dist/cli.js', '--native'], {
        env: { GARI_DB: join(root, 'test.sqlite') },
        input: Buffer.concat([prefix, body]),
        stdio: 'pipe',
      });
      expect(reply.readUInt32LE()).toBe(reply.length - 4);
      return JSON.parse(reply.subarray(4).toString());
    });
    await library.addInitScript(() => {
      const host = globalThis as unknown as {
        chrome: { runtime: { sendNativeMessage: unknown } };
        gariAgentHost: unknown;
      };
      host.chrome.runtime.sendNativeMessage = host.gariAgentHost;
    });
    await writeRows(library, [
      {
        id: 'garden',
        url: 'https://example.org/field',
        title: 'Field',
        created: '2026-12-09',
        tags: [],
        note: 'Synthetic note',
        color: 'fjord',
        collection: 'Research',
      },
    ]);
    await library.reload();
    await openSettings(library, 'Integrations');
    const summary = library.locator('summary').filter({ hasText: /^Companion · MCP agents$/ });
    await summary.click();
    const panel = summary.locator('..');
    const button = (name: string) => panel.getByRole('button', { name, exact: true });
    await button('Sync').click();
    await expect(panel.getByText('1 synced', { exact: true })).toBeVisible();
    await panel.getByText('Agent access and Access log', { exact: true }).click();
    await panel.getByLabel('Agent name').fill('Field desk');
    await button('Pair agent').click();
    await expect(panel.getByText(/Paired. No collections granted/)).toBeVisible();
    await button('Done').click();
    await button('Test read access').click();
    await expect(panel.getByText(/Field desk can read 0/)).toBeVisible();
    await panel.getByLabel('Research', { exact: true }).check();
    await panel.getByLabel('Allow this agent to create annotations').check();
    await button('Save permissions').click();
    await expect(panel.getByText('Permissions saved.', { exact: true })).toBeVisible();
    await button('Test read access').click();
    await expect(panel.getByText(/Field desk can read 1/)).toBeVisible();
    await expect(panel.locator('ol li').first()).toContainText('Field desk · test access · 1 returned');
    await button('Revoke').click();
    await button('Cancel').click();
    await expect(button('Revoke')).toBeVisible();
    await button('Revoke').click();
    await button('Confirm').click();
    await expect(panel.getByText('Access revoked.', { exact: true })).toBeVisible();
    await expect(panel.getByText(/Connected · 0 individually paired/)).toBeVisible();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
