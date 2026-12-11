// SPDX-License-Identifier: AGPL-3.0-or-later
import { request, type Request } from './messages';

export function autowrite(id: string, report: (message: string) => void) {
  let pending = Promise.resolve();
  let revision = 0;
  return (changes: Extract<Request, { kind: 'edit' }>['changes']) => {
    const current = ++revision;
    report('Saving…');
    pending = pending.then(async () => {
      try {
        await request({ kind: 'edit', id, changes });
        if (current === revision) report('Saved');
      } catch (error) {
        report(error instanceof Error ? error.message : 'Save failed');
      }
    });
  };
}
