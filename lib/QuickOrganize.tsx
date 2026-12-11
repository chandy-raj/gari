// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useId, useMemo, useState } from 'preact/hooks';
import { Check, ChevronDown, Plus, X } from 'lucide-preact';
import { getSetting } from './db';
import type { Annotation } from './model';
import './quick-organize.css';

type Changes = Partial<Pick<Annotation, 'tags' | 'collection' | 'collections'>>;
function Picker({
  label,
  initial,
  choices,
  change,
}: {
  label: string;
  initial: string[];
  choices: string[];
  change: (values: string[]) => void;
}) {
  const [values, setValues] = useState(initial);
  const [query, type] = useState('');
  const [show, toggle] = useState(false);
  const [cursor, move] = useState(0);
  const id = useId();
  const normalize = (s: string) =>
    label === 'Tags'
      ? s.trim()
      : s
          .split('/')
          .map((x) => x.trim())
          .filter(Boolean)
          .join('/');
  const term = normalize(query);
  const compare = (s: string) => normalize(s).toLowerCase();
  const items = [...new Set([...values, ...choices])].filter((v) => compare(v).includes(compare(term)));
  const match = items.find((name) => compare(name) === compare(term));
  const create = !!term && !match;
  const options = [...(create ? [term] : match ? [match] : []), ...items.filter((v) => v !== match)].slice(
    0,
    40,
  );
  function update(next: string[]) {
    change(next);
    setValues(next);
    type('');
    move(0);
  }
  function choose(value: string, keyboard = false) {
    const item = values.find((x) => compare(x) === compare(value));
    if (!item) update([...values, value]);
    else if (keyboard && term) {
      type('');
      move(0);
    } else update(values.filter((v) => v !== item));
    toggle(false);
  }
  return (
    <div
      class="quick"
      onFocusOut={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          toggle(false);
          type('');
          move(0);
        }
      }}
    >
      <div class="quick-box">
        {values.map((v) => (
          <button
            type="button"
            key={v}
            aria-label={'Remove ' + v}
            onClick={() => update(values.filter((item) => item !== v))}
          >
            {v}
            <X />
          </button>
        ))}
        <input
          type="text"
          value={query}
          role="combobox"
          aria-label={label}
          aria-controls={id}
          aria-expanded={show}
          aria-autocomplete="list"
          autoComplete="off"
          aria-activedescendant={show && options[cursor] ? id + '-' + cursor : undefined}
          placeholder={label}
          onFocus={() => toggle(true)}
          onClick={() => toggle(true)}
          onInput={(e) => {
            type(e.currentTarget.value);
            toggle(true);
            move(0);
          }}
          onKeyDown={(e) => {
            if (e.isComposing) return;
            if (e.key === 'Escape') {
              e.stopPropagation();
              e.preventDefault();
              toggle(false);
              type('');
              move(0);
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              toggle(true);
              const next = !show
                ? 0
                : (cursor + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(options.length, 1);
              move(next);
              requestAnimationFrame(() =>
                document.getElementById(id + '-' + next)?.scrollIntoView({ block: 'nearest' }),
              );
            }
            if (e.key === 'Enter' && show && options[cursor]) {
              e.preventDefault();
              choose(options[cursor]!, true);
            }
          }}
        />
        <ChevronDown />
      </div>
      {show && (
        <div
          id={id}
          role="listbox"
          aria-label={label + ' suggestions'}
          aria-multiselectable="true"
          class="quick-list"
        >
          {!options.length && (
            <span>{label === 'Tags' ? 'Type a new tag' : 'Type a name or Parent / Child'}</span>
          )}
          {options.map((v, i) => (
            <button
              type="button"
              key={v}
              id={id + '-' + i}
              tabIndex={-1}
              role="option"
              aria-selected={values.includes(v)}
              class={cursor === i ? 'pointed' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(v)}
            >
              {create && i === 0 ? (
                <>
                  <Plus />
                  Create “{v}”
                </>
              ) : (
                <>
                  {v}
                  {values.includes(v) && <Check />}
                </>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function QuickOrganize({
  row,
  rows,
  save,
  field,
}: {
  field?: 'tags' | 'collection';
  row: Annotation;
  rows: Annotation[];
  save: (changes: Changes) => void;
}) {
  const [extra, setExtra] = useState<string[]>([]);
  const [savedTags, setSavedTags] = useState<string[]>([]);
  useEffect(() => {
    void getSetting<string[]>('library-tags')
      .then((v) => setSavedTags(v || []))
      .catch(() => undefined);
    void getSetting<string[]>('collections')
      .then((v) => setExtra(v || []))
      .catch(() => undefined);
  }, []);
  const opts = useMemo(
    () => ({
      tags: rows.flatMap((r) => r.tags),
      paths: rows.flatMap((r) => r.collections || [r.collection || '']).filter(Boolean),
    }),
    [rows],
  );
  return (
    <div class="organizers">
      {field !== 'collection' && (
        <Picker
          label="Tags"
          initial={row.tags}
          choices={[...opts.tags, ...savedTags]}
          change={(tags) => save({ tags })}
        />
      )}
      {field !== 'tags' && (
        <Picker
          label="Collection"
          initial={row.collections || [row.collection || ''].filter(Boolean)}
          choices={[...opts.paths, ...extra]}
          change={(collections) => save({ collections, collection: collections[0] || '' })}
        />
      )}
    </div>
  );
}
