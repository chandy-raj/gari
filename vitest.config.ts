// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Keep expensive key derivations from starving the timed 10,000-row search checks.
    maxWorkers: 3,
    coverage: {
      include: [
        'lib/anchor.ts',
        'lib/model.ts',
        'lib/migration*.ts',
        'lib/backup.ts',
        'lib/portable-backup.ts',
        'lib/study-*.ts',
        'lib/vault*.ts',
        'lib/share-data.ts',
        'lib/readwise*.ts',
        'lib/companion-client.ts',
        'lib/watch.ts',
        'lib/github-stars.ts',
        'lib/folder-*.ts',
        'lib/query.ts',
        'lib/memory-data.ts',
      ],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
