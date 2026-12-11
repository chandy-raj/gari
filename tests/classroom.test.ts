// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { newCode, seal, open, type Exchange } from '../lib/classroom-files';

it('authenticates every packet and rejects tampering, a wrong code and unsafe reading URLs', async () => {
  const key = newCode();
  const data: Exchange = {
    id: 'abc',
    kind: 'assignment',
    name: 'Field studies',
    display: 'River',
    url: 'https://example.org/',
    prompt: 'Read',
    annotations: [],
    sequence: 1,
  };
  const encrypted = await seal(data, key);
  expect(await open(encrypted, key)).toEqual(data);
  await expect(open(encrypted, newCode())).rejects.toThrow();
  await expect(open({ ...encrypted, iv: encrypted.iv.split('').reverse().join('') }, key)).rejects.toThrow();
  await expect(open(await seal({ ...data, url: 'javascript:alert(1)' }, key), key)).rejects.toThrow();
});
