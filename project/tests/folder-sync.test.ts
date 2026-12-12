// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { generateSecret } from '../lib/sync';
import { folderCipher } from '../lib/folder-packet';

it('uses random nonces, padded encrypted file contents and authenticated opaque artifact names', async () => {
  const cipher = await folderCipher(generateSecret());
  const delta = new TextEncoder().encode('an individual private passage');
  const parents = ['a'.repeat(64) + '.bin'];
  const a = cipher.seal(parents, delta);
  const b = cipher.seal(parents, delta);
  expect(a).not.toEqual(b);
  expect(a.length % 4096).toBe(0);
  expect(new TextDecoder().decode(a)).not.toContain('private passage');
  expect(new TextDecoder().decode(a)).not.toContain(parents[0]);
  const name = await cipher.filename(a);
  expect(name).toMatch(/^[a-f0-9]{64}\.bin$/);
  expect(await cipher.open(name, a)).toEqual({ parents, delta });
  await expect(cipher.open(await cipher.filename(b), a)).rejects.toThrow();
  const other = await folderCipher(generateSecret());
  await expect(other.open(name, a)).rejects.toThrow();
  a[34] = a[34]! ^ 1;
  await expect(cipher.open(await cipher.filename(a), a)).rejects.toThrow();
  cipher.close();
  expect(() => cipher.seal([], delta)).toThrow();
  await expect(folderCipher('example')).rejects.toThrow();
});
