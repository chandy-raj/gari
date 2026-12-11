// SPDX-License-Identifier: AGPL-3.0-or-later
import { useRef, useState } from 'preact/hooks';
import { Plus } from 'lucide-preact';
import { db, getSetting, setSetting } from './db';

export function QuickCreate({ kind, reload }: { kind: 'tag' | 'collection'; reload: () => void }) {
  const [open, toggle] = useState(false),
    [value, change] = useState(''),
    [error, report] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  function close() {
    toggle(false);
    change('');
    report('');
    requestAnimationFrame(() => button.current?.focus());
  }
  async function create() {
    const name =
      kind === 'tag'
        ? value.trim()
        : value
            .split('/')
            .map((v) => v.trim())
            .filter(Boolean)
            .join('/');
    if (!name) {
      report('Enter a name.');
      return;
    }
    try {
      const key = kind === 'tag' ? 'library-tags' : 'collections';
      await db.transaction('rw', db.table('settings'), async () => {
        const list = (await getSetting<string[]>(key)) || [];
        if (!list.includes(name)) await setSetting(key, [...list, name]);
      });
      close();
      reload();
    } catch {
      report('Could not save this ' + kind + '. Try again.');
    }
  }
  return open ? (
    <form
      class="quick-create"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <input
        autoFocus
        aria-label={'New ' + kind}
        value={value}
        maxLength={150}
        placeholder={kind === 'tag' ? 'Tag name' : 'Collection name'}
        onInput={(e) => change(e.currentTarget.value)}
      />
      <button type="submit">Create {kind}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  ) : (
    <button ref={button} onClick={() => toggle(true)}>
      <Plus />
      New {kind}
    </button>
  );
}
