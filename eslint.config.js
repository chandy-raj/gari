// SPDX-License-Identifier: AGPL-3.0-or-later
import js from '@eslint/js';
import ts from 'typescript-eslint';

export default ts.config(
  {
    ignores: [
      '.wxt/**',
      '.output/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      'site/reports/**',
      'site/dist/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...ts.configs.recommended],
  },
);
