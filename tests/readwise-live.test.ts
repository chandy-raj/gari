// SPDX-License-Identifier: AGPL-3.0-or-later
import { it, expect } from 'vitest';
import { validateReadwise } from '../lib/readwise';

it('rejects missing Readwise credentials before connecting', async () => {
  await expect(validateReadwise('')).rejects.toThrow('Enter a valid Readwise token.');
});

// Only a configured CI secret opts into this read-only check. No empty-token live test.
const token = process.env.READWISE_TOKEN;
if (token)
  it('live Readwise authentication returns HTTP 204', async () => {
    await expect(validateReadwise(token)).resolves.toBeUndefined();
  });
