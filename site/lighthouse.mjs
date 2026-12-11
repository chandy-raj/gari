// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import lighthouse from 'lighthouse';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from './preview.mjs';

const server = await preview();
// Use the same isolated browser configuration as the site checks. Chromium
// chooses a free loopback port and writes it into this temporary profile.
const profile = await mkdtemp(join(tmpdir(), 'gari-lighthouse-'));
const chrome = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  args: [
    '--remote-debugging-port=0',
    '--disable-background-networking',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ],
});
await mkdir('reports/lighthouse', { recursive: true });
const pages = (await readdir('dist')).filter((file) => file.endsWith('.html'));
const categories = ['performance', 'accessibility', 'best-practices', 'seo'];
const requested = process.argv.slice(2);
if (requested.some((name) => !pages.includes(name))) throw Error('Unknown page');
const failures = [];
try {
  const port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Missing Chromium port');
  for (const page of requested.length ? requested : pages) {
    const result = await lighthouse(server.url + page, {
      port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: categories,
    });
    if (!result || result.lhr.runtimeError)
      throw Error(result?.lhr.runtimeError?.message || 'Lighthouse failed');
    await writeFile('reports/lighthouse/' + page.replace('.html', '.json'), result.report);
    const scores = categories.map((id) => result.lhr.categories[id].score);
    console.log(page, categories.map((id, i) => id + ' ' + Math.round(scores[i] * 100)).join(' · '));
    for (const id of categories) {
      const { score, auditRefs } = result.lhr.categories[id];
      if (score !== 1) {
        failures.push(page + ' ' + id);
        for (const audit of auditRefs
          .filter((a) => a.weight > 0)
          .map((a) => result.lhr.audits[a.id])
          .filter((a) => a.score !== null && a.score < 1)) {
          console.log('  ' + audit.id + ' ' + audit.score + ' ' + (audit.displayValue || ''));
        }
      }
    }
  }
} finally {
  await chrome.close();
  await rm(profile, { recursive: true, force: true });
  await server.close();
}
if (failures.length) throw Error('Below the required 100: ' + failures.join(', '));
