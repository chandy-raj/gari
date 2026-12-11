// SPDX-License-Identifier: AGPL-3.0-or-later
import { reactionGlyphs } from './marks';
import { LibraryFilters } from './LibraryFilters';
import type { FilterState } from './library-view';
import { contentId } from './content-id';
import { colorName } from './palette';
import type { RefObject } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Pin, Search, X } from 'lucide-preact';
import { browser } from 'wxt/browser';
import { deleteSetting, getSetting, setSetting } from './db';
import { colors, type Annotation } from './model';
import { colorKeyId, pinnedId, suggestions, symbols, type ColorKey } from './query';
import './query.css';

export function useSearchSettings() {
  const [key, changeKey] = useState<ColorKey>({});
  const [pins, changePins] = useState<string[]>([]);
  const [error, report] = useState('');
  const [ready, loaded] = useState(false);
  const [status, message] = useState('');
  useEffect(() => {
    void Promise.all([getSetting<ColorKey>(colorKeyId), getSetting<string[]>(pinnedId)])
      .then(([legend, saved]) => {
        changeKey(legend || {});
        changePins(saved || []);
        loaded(true);
      })
      .catch(() => report('Search settings unavailable. Reopen the library.'));
  }, []);
  async function saveKey(values: ColorKey) {
    const cleaned = Object.fromEntries(
      Object.entries(values)
        .filter(([, meaning]) => meaning.trim())
        .map(([id, label]) => [id, label.trim()]),
    );
    try {
      if (Object.keys(cleaned).length) await setSetting(colorKeyId, cleaned);
      else await deleteSetting(colorKeyId);
      changeKey(cleaned);
      if (location.protocol.endsWith('-extension:'))
        await browser.storage.local.set({ colorKeyRevision: contentId() });
      report('');
      message('Key saved');
    } catch {
      report('Could not save the color key.');
    }
  }
  async function savePins(next: string[]) {
    try {
      if (next.length) await setSetting(pinnedId, next);
      else await deleteSetting(pinnedId);
      changePins(next);
      report('');
    } catch {
      report('Could not save pinned searches.');
    }
  }
  return { key, pins, saveKey, savePins, error, ready, status, message };
}
type Settings = ReturnType<typeof useSearchSettings>;
type Props = {
  query: string;
  rows: Annotation[];
  input: RefObject<HTMLInputElement | null>;
  update: (value: string) => void;
  settings: Settings;
  filters: FilterState;
  change: (next: FilterState) => void;
};
export function QueryBar({ query, rows, input, update, settings, filters, change }: Props) {
  const [open, show] = useState(false);
  const [index, select] = useState(-1);
  const matches = useMemo(() => {
    if (!open) return [];
    const last = query.match(/(?:^|\s)-?([a-z]+)$/i)?.[1];
    if (last) return last.length >= 3 ? suggestions(query, rows, settings.key).slice(0, 1) : [];
    return query.includes(':') ? suggestions(query, rows, settings.key) : [];
  }, [open, query, rows, settings.key]);
  const accept = (text: string) => {
    update(text);
    show(text.endsWith(':'));
    select(-1);
    input.current?.focus();
  };
  return (
    <>
      <div
        class="query-box"
        onFocusOut={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            show(false);
          }
        }}
      >
        <div class="search">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Search notes and highlights"
            placeholder="Search notes and highlights"
            ref={input}
            autocomplete="off"
            spellcheck={false}
            value={query}
            onInput={(event) => {
              update(event.currentTarget.value);
              show(true);
              select(-1);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && open) {
                event.preventDefault();
                show(false);
              }
              if (!matches.length) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                select(
                  (index + (event.key === 'ArrowDown' ? 1 : index < 0 ? 0 : -1) + matches.length) %
                    matches.length,
                );
              }
              if (
                event.key === 'Tab' &&
                !event.shiftKey &&
                matches.length === 1 &&
                matches[0]?.endsWith(':')
              ) {
                event.preventDefault();
                accept(matches[0]);
                return;
              }
              if (event.key === 'Enter' && index >= 0 && matches[index]) {
                event.preventDefault();
                accept(matches[index]);
              }
            }}
          />
          <LibraryFilters rows={rows} filters={filters} change={change} onOpen={() => show(false)} />
        </div>
        {matches.length > 0 && (
          <div class="query-panel" role="group" aria-label="Search suggestions">
            {matches.map((text, i) => (
              <button
                key={text}
                class={'candidate' + (index === i ? ' active' : '')}
                onClick={() => accept(text)}
              >
                {text}
              </button>
            ))}
          </div>
        )}
      </div>
      {query.trim() && !settings.pins.includes(query.trim()) && (
        <button
          aria-label="Pin search"
          disabled={!settings.ready}
          onClick={() => void settings.savePins([...settings.pins, query.trim()])}
        >
          <Pin aria-hidden="true" />
        </button>
      )}
      {settings.error && <span role="alert">{settings.error}</span>}
    </>
  );
}

export function PinnedSearches({ settings, open }: { settings: Settings; open: (term: string) => void }) {
  if (!settings.pins.length) return null;
  return (
    <aside class="pinned" aria-label="Pinned searches">
      <strong>Pinned</strong>
      {settings.pins.map((term) => (
        <div key={term}>
          <button onClick={() => open(term)}>{term}</button>
          <button
            aria-label={'Unpin ' + term}
            onClick={() => void settings.savePins(settings.pins.filter((value) => value !== term))}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      ))}
    </aside>
  );
}

export function ColorKeyEditor({ rows, settings }: { rows: Annotation[]; settings: Settings }) {
  const [draft, setDraft] = useState<ColorKey>({});
  const [extra, setExtra] = useState('');
  useEffect(() => setDraft(settings.key), [settings.key]);
  const ids = [
    ...new Set([
      ...colors,
      ...symbols,
      ...Object.keys(draft),
      ...rows.flatMap((row) => (row.symbol ? [row.symbol] : [])),
      ...rows.flatMap(reactionGlyphs),
    ]),
  ];
  function change(id: string, value: string) {
    settings.message('');
    setDraft({ ...draft, [id]: value });
  }
  return (
    <details class="color-key">
      <summary>Color key</summary>
      <div class="meaning-grid">
        {ids.map((id) => (
          <label key={id}>
            <span>{colorName(id)}</span>
            <input
              aria-label={'Meaning for ' + colorName(id)}
              type="text"
              maxLength={64}
              autoComplete="off"
              value={draft[id] || ''}
              onInput={(event) => change(id, event.currentTarget.value)}
            />
          </label>
        ))}
      </div>
      <div class="controls">
        <input
          type="text"
          value={extra}
          aria-label="New symbol"
          placeholder="New symbol"
          maxLength={8}
          onInput={(event) => setExtra(event.currentTarget.value)}
        />
        <button
          disabled={!extra.trim() || ids.includes(extra.trim())}
          onClick={() => {
            change(extra.trim(), '');
            setExtra('');
          }}
        >
          Add symbol
        </button>
        <button disabled={!settings.ready} onClick={() => void settings.saveKey(draft)}>
          Save key
        </button>
        {settings.status && <output>{settings.status}</output>}
        {settings.error && <span role="alert">{settings.error}</span>}
      </div>
    </details>
  );
}
