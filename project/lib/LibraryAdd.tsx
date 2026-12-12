// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { FileUp, Link, Plus } from 'lucide-preact';
import { contentId } from './content-id';
import { db } from './db';
import { linkAddress } from './library-view';

type Props = { show: (url: string) => void; upload: () => void };
export function LibraryAdd({ show, upload }: Props) {
  const [mode, setMode] = useState<'menu' | 'link' | null>(null);
  const [busy, pending] = useState(false),
    [value, change] = useState(''),
    [error, report] = useState(''),
    [existing, found] = useState('');
  const root = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null);
  function close(returnFocus = true) {
    setMode(null);
    change('');
    report('');
    found('');
    if (returnFocus) button.current?.focus();
  }
  useLayoutEffect(() => {
    if (!mode) return;
    if (mode === 'link') input.current?.focus();
    else root.current?.querySelector<HTMLButtonElement>('.add-menu button')?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [mode]);
  async function save() {
    if (busy) return;
    pending(true);
    report('');
    try {
      const url = linkAddress(value);
      const exists = await db.transaction('rw', db.annotations, async () => {
        if ((await db.annotations.where('url').equals(url).toArray()).length) return true;
        const parsed = new URL(url);
        await db.annotations.add({
          id: contentId(),
          url,
          title: parsed.hostname + (parsed.pathname === '/' ? '' : parsed.pathname),
          note: '',
          color: 'ochre',
          tags: [],
          private: true,
          created: new Date().toISOString(),
        });
        return false;
      });
      if (exists) {
        found(url);
        return;
      }
      close();
      show(url);
    } catch (error) {
      report(
        error instanceof Error && /^(?:Paste|Use an HTTP)/.test(error.message)
          ? error.message
          : 'Could not save this link. Try again.',
      );
    } finally {
      pending(false);
    }
  }
  return (
    <div
      class="add-area"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && mode) {
          event.preventDefault();
          close();
        }
        if (mode === 'menu' && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const items = [...root.current!.querySelectorAll<HTMLButtonElement>('.add-menu button')];
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          items[
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          ]?.focus();
        }
      }}
      onFocusOut={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) close(false);
      }}
    >
      <button ref={button} onClick={() => (mode ? close() : setMode('menu'))} aria-expanded={!!mode}>
        <Plus />
        Add
      </button>
      {mode === 'menu' && (
        <div class="add-menu" role="group" aria-label="Add to library">
          <button onClick={() => setMode('link')}>
            <Link />
            Add link
          </button>
          <button
            title="PDF only"
            onClick={() => {
              close();
              upload();
            }}
          >
            <FileUp />
            Upload document
          </button>
        </div>
      )}
      {mode === 'link' && (
        <form
          class="add-menu link-entry"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <input
            ref={input}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellcheck={false}
            aria-label="Paste URL"
            placeholder="Paste URL"
            required
            value={value}
            onInput={(e) => {
              change(e.currentTarget.value);
              found('');
              report('');
            }}
          />
          {error && <p role="alert">{error}</p>}
          {existing ? (
            <>
              <p role="status">Already in your library.</p>
              <button
                type="button"
                onClick={() => {
                  close();
                  show(existing);
                }}
              >
                Open existing save
              </button>
            </>
          ) : (
            <button type="submit" disabled={busy}>
              Save
            </button>
          )}
        </form>
      )}
    </div>
  );
}
