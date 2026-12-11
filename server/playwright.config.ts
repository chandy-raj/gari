// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.', outputDir: 'test-results', testMatch: '*.spec.ts', timeout: 60000, workers: 1,
  use: {channel: 'chromium', headless: true},
  reporter: [['list'], ['json', { outputFile: 'test-results/sync.json' }]],
});
