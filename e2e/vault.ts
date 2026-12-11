// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Page } from '@playwright/test';
import { build } from 'vite';
import type { Annotation } from '../lib/model';

// Run the real adapter from Playwright without exposing any debug APIs in the release bundle.
async function compile() {
  const output = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: { write: false, minify: true, lib: { entry: 'lib/db.ts', name: 'fixtures', formats: ['iife'] } },
  });
  const chunk = Array.isArray(output) ? output[0] : output;
  if (!chunk || !('output' in chunk) || !chunk.output[0]) throw Error('Missing storage fixture bundle');
  return chunk.output[0].code;
}
let compiled: Promise<string> | undefined;
export async function vaultFixture<R>(page: Page, operation: string, argument?: unknown): Promise<R> {
  const code = await (compiled ??= compile());
  return page.evaluate(
    '(async()=>{' +
      code +
      '\nconst {db}=fixtures;const arg=' +
      JSON.stringify(argument ?? null) +
      ';try{return await (' +
      operation +
      ')}finally{db.close()}})()',
  );
}
export const readRows = (page: Page) => vaultFixture<Annotation[]>(page, 'db.annotations.toArray()');
export const writeRows = (page: Page, rows: Annotation[]) =>
  vaultFixture<void>(page, 'db.annotations.bulkPut(arg).then(()=>undefined)', rows);
