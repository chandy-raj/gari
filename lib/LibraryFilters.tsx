// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ArrowLeft, Check, ChevronRight, SlidersHorizontal, X } from 'lucide-preact';
import { colors, type Annotation } from './model';
import { colorName } from './palette';
import {
  emptyFilters,
  filterLabel,
  filterLabels,
  markFilters,
  siteOf,
  statusNames,
  type Criterion,
  type FilterState,
} from './library-view';
import { fields } from './query';
type Props = { filters: FilterState; change: (value: FilterState) => void };
type Step = Exclude<Criterion, 'page' | 'before' | 'after'> | 'more' | 'tips' | 'tag' | 'main';
const primary: Step[] = ['tag', 'collection', 'color', 'date', 'more'];
const secondary: Step[] = [
  'domain',
  'source',
  'book',
  'author',
  'mark',
  'status',
  'title',
  'note',
  'text',
  'url',
  'tips',
];
const label = (key: Step) =>
  key === 'more'
    ? 'More'
    : key === 'tips'
      ? 'Search tips'
      : key === 'tag'
        ? 'Tag'
        : key === 'main'
          ? 'Filters'
          : filterLabels[key];

export function FilterChips({ filters, change }: Props) {
  const { tags, criteria, every } = filters;
  return (
    <div class="filter-chips" aria-label="Applied filters" role="group">
      {tags.map((tag) => (
        <button
          key={tag}
          aria-label={'Remove tag ' + tag}
          onClick={() => change({ ...filters, tags: tags.filter((t) => t !== tag) })}
        >
          #{tag}
          <X />
        </button>
      ))}
      {tags.length > 1 && (
        <button title="Match all or any of these tags" onClick={() => change({ ...filters, every: !every })}>
          {every ? 'AND' : 'OR'}
        </button>
      )}
      {(Object.keys(criteria) as Criterion[]).map((name) => {
        const value = criteria[name];
        if (!value) return null;
        const text = filterLabel(name, value);
        return (
          <button
            key={name}
            aria-label={'Remove ' + filterLabels[name] + ' ' + text}
            onClick={() => {
              const rest = { ...criteria };
              delete rest[name];
              change({ ...filters, criteria: rest });
            }}
          >
            {name === 'color' && <mark aria-hidden="true" class={'swatch ' + value} />}
            {filterLabels[name]} · {text}
            <X />
          </button>
        );
      })}
      <button class="clear-filters" onClick={() => change(emptyFilters())}>
        Clear all
      </button>
    </div>
  );
}
export function LibraryFilters({
  filters,
  change,
  rows,
  onOpen,
}: Props & { rows: Annotation[]; onOpen: () => void }) {
  const { tags, criteria } = filters;
  const [step, move] = useState<Step | null>(null);
  const trigger = useRef<HTMLButtonElement>(null),
    host = useRef<HTMLDivElement>(null);
  const [comparison, compare] = useState<'date' | 'before' | 'after'>('date');
  function close() {
    move(null);
    trigger.current?.focus();
  }
  useLayoutEffect(() => {
    if (!step) return;
    const outside = (e: PointerEvent) => {
      if (!host.current?.contains(e.target as Node)) move(null);
    };
    document.addEventListener('pointerdown', outside);
    const target = host.current?.querySelector<HTMLElement>(
      '.filter-pick input, .filter-pick select, .filter-pick button, .filter-pick p[tabindex]',
    );
    target?.focus({ preventScroll: true });
    return () => document.removeEventListener('pointerdown', outside);
  }, [step]);
  function set(field: Criterion, value: string) {
    const next = { ...criteria };
    if (value) next[field] = value;
    else delete next[field];
    change({ ...filters, criteria: next });
  }
  function picker(key: Step) {
    if (key === 'main' || key === 'more')
      return (
        <div class="filter-options">
          {(key === 'main' ? primary : secondary).map((name) => (
            <button key={name} onClick={() => move(name)}>
              {label(name)}
              <ChevronRight />
            </button>
          ))}
        </div>
      );
    if (key === 'tips')
      return (
        <div class="search-tips">
          <p tabIndex={-1}>
            Try <code>"wet ground"</code>, <code>tag:science -tag:draft</code> or{' '}
            <code>domain:example.org OR color:blue</code>.
          </p>
          <p>
            Before and after exclude the selected day. Type an operator followed by a colon to see
            suggestions.
          </p>
          <p>
            {fields.map((field) => (
              <code key={field}>{field}: </code>
            ))}
          </p>
        </div>
      );
    if (key === 'color')
      return (
        <div class="filter-options">
          {colors.map((color) => (
            <button
              key={color}
              aria-pressed={criteria.color === color}
              onClick={() => {
                set('color', color === criteria.color ? '' : color);
                close();
              }}
            >
              <mark aria-hidden="true" class={'swatch ' + color} />
              {colorName(color)}
              {criteria.color === color && <Check />}
            </button>
          ))}
        </div>
      );
    if (key === 'date')
      return (
        <div class="date-picker">
          <select
            aria-label="Date comparison"
            value={comparison}
            onChange={(e) => compare(e.currentTarget.value as typeof comparison)}
          >
            <option value="date">On</option>
            <option value="before">Before</option>
            <option value="after">After</option>
          </select>
          <input
            aria-label="Annotation date"
            type="date"
            value={criteria[comparison] || ''}
            onChange={(e) => set(comparison, e.currentTarget.value)}
          />
        </div>
      );
    if (['title', 'note', 'text', 'url'].includes(key))
      return (
        <input
          type="text"
          aria-label={label(key)}
          placeholder={label(key)}
          autoComplete="off"
          value={criteria[key as Criterion] || ''}
          onInput={(e) => set(key as Criterion, e.currentTarget.value)}
        />
      );
    const values =
      key === 'status'
        ? Object.keys(statusNames)
        : rows.flatMap((row) =>
            key === 'tag'
              ? row.tags
              : key === 'collection'
                ? row.collections || [row.collection]
                : key === 'domain'
                  ? siteOf(row)
                  : key === 'mark'
                    ? markFilters(row)
                    : key === 'source'
                      ? row.source || 'web'
                      : row[key as 'book' | 'author'],
          );
    const options = [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
    return (
      <div class="filter-options">
        {options.length ? (
          options.map((value) => {
            const selected = key === 'tag' ? tags.includes(value) : criteria[key] === value;
            return (
              <button
                key={value}
                aria-pressed={selected}
                onClick={() => {
                  if (key === 'tag')
                    change({
                      ...filters,
                      tags: selected ? tags.filter((t) => t !== value) : [...tags, value],
                    });
                  else {
                    set(key, selected ? '' : value);
                    close();
                  }
                }}
              >
                {key === 'tag' ? value : filterLabel(key, value)}
                {selected && <Check />}
              </button>
            );
          })
        ) : (
          <p tabIndex={-1}>No values in this library yet.</p>
        )}
      </div>
    );
  }
  return (
    <div
      class="library-filters"
      ref={host}
      onFocusOut={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) move(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && step) {
          e.stopPropagation();
          e.preventDefault();
          close();
        }
        if (
          step &&
          ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) &&
          e.target instanceof HTMLButtonElement
        ) {
          const buttons = [...host.current!.querySelectorAll<HTMLButtonElement>('.filter-options button')];
          if (!buttons.length) return;
          e.preventDefault();
          const i = buttons.indexOf(e.target);
          buttons[
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? buttons.length - 1
                : (i + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length
          ]?.focus();
        }
      }}
    >
      <button
        class="filter-trigger"
        aria-label="Filters"
        title="Filters"
        aria-expanded={!!step}
        onClick={() => {
          if (step) close();
          else {
            onOpen();
            move('main');
          }
        }}
        ref={trigger}
      >
        <SlidersHorizontal />
      </button>
      {step && (
        <section role="group" class="filter-pop" aria-label="Search filters">
          {step !== 'main' && (
            <div class="filter-heading">
              <button
                aria-label="Back to filters"
                onClick={() => move(secondary.includes(step) ? 'more' : 'main')}
              >
                <ArrowLeft />
              </button>
              <strong>{label(step)}</strong>
              <button aria-label="Close filters" onClick={close}>
                <X />
              </button>
            </div>
          )}
          <div class="filter-pick" key={step}>
            {picker(step)}
          </div>
        </section>
      )}
    </div>
  );
}
