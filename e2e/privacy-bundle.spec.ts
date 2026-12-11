// SPDX-License-Identifier: AGPL-3.0-or-later
import { chromium, firefox, webkit, test, expect, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { networkGuard } from './network-guard';

// P-12 remains partial. Native extension packaging in Firefox and Safari,
// signed archives, other products and arbitrary dependency behavior are not
// established by these web engine probes or the static signature scan.
test('Partial P-12 audits five build trees and dependency names and rejects unsafe fixtures', () => {
  const log = execFileSync(process.execPath, ['scripts/audit-bundle.mjs'], { encoding: 'utf8' });
  expect(log).toContain('5 builds');
  expect(log).toContain('negative controls');
});

function requireCleanStartup(events: Violation[], diagnostics: string[]) {
  if (events.length || diagnostics.length) throw Error('Unexpected packaged page CSP violation');
}
test('Partial P-12 recorded CSP violations fail the startup gate', () => {
  expect(() =>
    requireCleanStartup(
      [{ directive: 'script-src-elem', blocked: 'https://blocked-script.invalid', disposition: 'enforce' }],
      [],
    ),
  ).toThrow(/CSP violation/);
  expect(() => requireCleanStartup([], ['Refused to execute inline script'])).toThrow(/CSP violation/);
});

const remote = 'https://blocked-script.invalid/probe.js';
const origin = 'https://packaged-app.invalid';
type Violation = { directive: string; blocked: string; disposition: string };
declare global {
  interface Window {
    gariCspEvents: Violation[];
  }
}

async function verify(context: BrowserContext, folder: string, start: string, header?: string) {
  const attempted: string[] = [];
  const page = await context.newPage();
  const diagnostics: string[] = [];
  page.on('console', (message) => {
    if (
      /content.security.policy|violates.*script-src|refused to (?:load|execute).*script/i.test(message.text())
    )
      diagnostics.push(message.text());
  });
  await page.addInitScript(() => {
    window.gariCspEvents = [];
    document.addEventListener('securitypolicyviolation', (event) =>
      window.gariCspEvents.push({
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
        disposition: event.disposition,
      }),
    );
  });
  // No public DNS or HTTP. Fulfill only this build's files. A request for the
  // forbidden script is a failure, even if the local interceptor stopped it.
  await context.route(/^https?:\/\//, async (route) => {
    const url = new URL(route.request().url());
    const asset = resolve(folder, '.' + decodeURIComponent(url.pathname));
    if (url.origin !== origin || !asset.startsWith(folder + sep)) {
      attempted.push(url.hostname);
      await route.abort();
      return;
    }
    await route.fulfill({ path: asset, headers: header ? { 'Content-Security-Policy': header } : {} });
  });
  await page.goto(start);
  await expect(page.getByRole('searchbox')).toBeVisible();
  await page.waitForLoadState('networkidle');
  requireCleanStartup(await events(page), diagnostics);
  expect(attempted).toEqual([]);
  const failed = await page.evaluate(
    (src) =>
      new Promise<boolean>((resolve) => {
        const script = document.createElement('script');
        script.onload = () => resolve(false);
        script.onerror = () => resolve(true);
        script.src = src;
        document.head.append(script);
        setTimeout(() => resolve(false), 3000);
      }),
    remote,
  );
  expect(failed).toBe(true);
  await expect
    .poll(() => events(page))
    .toContainEqual({
      blocked: expect.stringMatching(/^https:\/\/blocked-script\.invalid(?:\/.*)?$/),
      directive: expect.stringMatching(/^script-src(?:-elem)?$/),
      disposition: 'enforce',
    });
  const violations = await events(page);
  for (const event of violations) {
    expect(new URL(event.blocked).origin).toBe(new URL(remote).origin);
    expect(event.directive).toMatch(/^script-src(?:-elem)?$/);
    expect(event.disposition).toBe('enforce');
  }
  expect(attempted).toEqual([]);
}
function events(page: Page) {
  return page.evaluate(() => window.gariCspEvents);
}

for (const target of ['chrome-mv3', 'private-beta']) {
  test(
    'Partial P-12 ' + target + ' live extension page blocks a deliberate remote script before network',
    async () => {
      const folder = resolve('.output', target);
      const guard = await networkGuard();
      try {
        const context = await chromium.launchPersistentContext('', {
          channel: 'chromium',
          headless: true,
          proxy: guard.proxy,
          args: [
            '--disable-extensions-except=' + folder,
            '--load-extension=' + folder,
            '--disable-background-networking',
            '--disable-component-update',
            '--disable-sync',
            '--no-first-run',
          ],
        });
        try {
          // Chromium emits a CDP request event even for a CSP cancellation. The
          // route and rejecting proxy below must see zero forbidden requests.
          const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
          await verify(context, folder, new URL('/library.html', worker.url()).href);
        } finally {
          await context.close();
        }
      } finally {
        await guard.close();
      }
    },
  );
}

for (const [target, engine] of [
  ['firefox-mv3', firefox],
  ['safari-mv3', webkit],
  ['pwa', chromium],
] as const) {
  test(
    'Partial P-12 ' +
      target +
      ' packaged page blocks a remote script in ' +
      engine.name() +
      ' with ' +
      (target === 'pwa' ? 'packaged meta policy' : 'manifest policy as a response header'),
    async () => {
      const folder = resolve('.output', target);
      const header =
        target === 'pwa'
          ? undefined
          : JSON.parse(readFileSync(resolve(folder, 'manifest.json'), 'utf8')).content_security_policy
              .extension_pages;
      const guard = await networkGuard();
      try {
        const browser = await engine.launch({ headless: true, proxy: guard.proxy });
        try {
          const context = await browser.newContext({ serviceWorkers: 'block' });
          guard.observe(context);
          await verify(
            context,
            folder,
            origin + (target === 'pwa' ? '/index.html' : '/library.html'),
            header,
          );
        } finally {
          await browser.close();
        }
      } finally {
        await guard.close();
      }
    },
  );
}
