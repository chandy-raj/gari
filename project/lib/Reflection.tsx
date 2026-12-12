// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'preact/hooks';
import { db } from './db';
import type { Annotation } from './model';

export function Reflection({ row, reload }: { row: Annotation; reload: () => void }) {
  const [value, change] = useState(row.reflection || '');
  const [status, report] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const reflection = value.trim();
      if (!(await db.annotations.update(row.id, { reflection, updated: new Date().toISOString() })))
        throw Error();
      change(reflection);
      report(reflection ? 'Reflection saved' : 'Reflection removed');
      reload();
    } catch {
      report('Could not save this reflection.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label>
        What surprised you or changed your thinking?
        <input
          type="text"
          aria-label="Reflection"
          autoComplete="off"
          spellcheck={false}
          maxLength={512}
          value={value}
          disabled={busy}
          style={{ width: '100%' }}
          onInput={(event) => {
            change(event.currentTarget.value);
            report('');
          }}
        />
      </label>
      <div class="controls">
        <button type="submit" disabled={busy || value.trim() === (row.reflection || '')}>
          Save reflection
        </button>
        {status && <span role="status">{status}</span>}
      </div>
    </form>
  );
}
