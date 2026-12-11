// SPDX-License-Identifier: AGPL-3.0-or-later
import { db } from './db';
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  bibliography,
  formatOutline,
  reorganize,
  type OutlineItem,
  type OutlineFormat,
  type Style,
} from './outline-format';
import type { Annotation } from './model';

interface Research {
  id: string;
  title: string;
  items: OutlineItem[];
  revision: number;
}
const database = { transaction: db.transaction, outlines: db.table<Research>('outlines') };
const operations = {
  up: 'Move up',
  down: 'Move down',
  in: 'Indent',
  out: 'Outdent',
  remove: 'Remove',
} as const;
const transferType = 'application/x-gari-outline';

function download(name: string, text: string) {
  const link = document.createElement('a');
  link.download = name.replace(/[/\\?%*:|"<>]/g, '-');
  link.href = URL.createObjectURL(
    new Blob([text], { type: name.endsWith('.html') ? 'text/html' : 'text/plain;charset=utf-8' }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function sources(rows: Annotation[], filter: string) {
  const entries: OutlineItem[] = [];
  const pages = new Set<string>();
  const needle = filter.toLocaleLowerCase();
  for (const row of rows) {
    const { title, url, note, author } = row;
    const source = { title, url, note, author };
    const include = (kind: OutlineItem['kind'], text?: string) => {
      if (text && (title + ' ' + text).toLocaleLowerCase().includes(needle))
        entries.push({
          id: row.id + '-' + kind,
          kind,
          text,
          source,
          depth: 0,
        });
    };
    if (!pages.has(url)) {
      include('page', title || url);
      pages.add(url);
    }
    include('highlight', row.anchor?.quote.exact);
    include('note', note);
    if (entries.length >= 30) break;
  }
  return entries;
}

export function Outline({ rows, selection=false }: { rows: Annotation[]; selection?:boolean }) {
  const [all, setAll] = useState<Research[]>([]);
  const [active, setActive] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [format, setFormat] = useState<OutlineFormat>('markdown');
  const [style, setStyle] = useState<Style>('APA');
  const [collection, setCollection] = useState('');
  const current = all.find((item) => item.id === active);
  const entries = useMemo(() => sources(rows, filter), [rows, filter]);
  const folders = useMemo(
    () =>
      [...new Set(rows.flatMap((row) => row.collections ?? (row.collection ? [row.collection] : [])))].sort(),
    [rows],
  );

  const fail = (exception: unknown) =>
    setError(exception instanceof Error ? exception.message : 'Could not save outline.');
  useEffect(() => {
    void database.outlines.toArray().then((list) => {
      const usable = list.filter(item => Array.isArray(item.items) && typeof item.title === 'string');
      if (usable.length !== list.length) setError('Some older outlines could not be opened. The originals are still saved.');
      setAll(usable);
      setActive(usable[0]?.id ?? '');
    }, fail);
  }, []);

  async function persist(research: Research, remove = false) {
    try {
      const updated = { ...research, revision: research.revision + 1 };
      await database.transaction('rw', database.outlines, async () => {
        const prior = await database.outlines.get(research.id);
        if ((prior?.revision ?? 0) !== research.revision)
          throw new Error('Outline changed in another tab. Reload to continue.');
        if (remove) await database.outlines.delete(research.id);
        else await database.outlines.put(updated);
      });
      setAll((list) =>
        remove
          ? list.filter((item) => item.id !== research.id)
          : list.some((item) => item.id === research.id)
            ? list.map((item) => (item.id === research.id ? updated : item))
            : [...list, updated],
      );
      setActive(remove ? (all.find((item) => item.id !== research.id)?.id ?? '') : research.id);
      setConfirm(false);
      setError('');
      return true;
    } catch (exception) {
      fail(exception);
      return false;
    }
  }
  async function create() {
    if (!title.trim()) return;
    if (await persist({ id: crypto.randomUUID(), title: title.trim(), items: [], revision: 0 })) setTitle('');
  }
  async function add(item: OutlineItem) {
    if (!current || !item.text.trim()) return;
    if (await persist({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })) {
      if (item.kind === 'heading' || item.kind === 'text') setText('');
    }
  }
  function exportList() {
    if (!current) return;
    const extensions = { markdown: '.md', obsidian: '.md', html: '.html', text: '.txt' };
    download(current.title + extensions[format], formatOutline(current.title, current.items, format));
  }
  const citations = selection&&!collection?rows:collection
    ? rows.filter((row) => row.collection === collection || row.collections?.includes(collection))
    : (current?.items.flatMap((row) => (row.source ? [row.source] : [])) ?? []);
  return (
    <details>
      <summary>Outlines</summary>
      <section aria-label="Research outline" style={{display:'grid',gap:12,minWidth:0}}>
        <div class="controls">
          <input
            aria-label="New outline"
            placeholder="Title"
            value={title}
            onInput={(event) => setTitle(event.currentTarget.value)}
          />
          <button onClick={create} disabled={!title.trim()}>
            Create
          </button>
          {current && (
            <select
              aria-label="Current outline"
              value={active}
              onChange={(event) => {
                setConfirm(false);
                setActive(event.currentTarget.value);
              }}
            >
              {all.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {current && (
          <>
            <h2>{current.title}</h2>
            <div class="controls">
              <input
                aria-label="Outline text"
                placeholder="Text"
                value={text}
                onInput={(event) => setText(event.currentTarget.value)}
              />
              <button
                onClick={() => add({ kind: 'heading', text, depth: 0, id: '' })}
                disabled={!text.trim()}
              >
                Heading
              </button>
              <button onClick={() => add({ kind: 'text', text, depth: 0, id: '' })} disabled={!text.trim()}>
                Add text
              </button>
            </div>
            <ol
              aria-label="Outline entries"
              style={{ minHeight: 64, border: '1px solid var(--line)', borderRadius: 6, paddingBlock: 8 }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const id = event.dataTransfer?.getData(transferType);
                const entry = entries.find((entry) => entry.id === id);
                if (entry) {
                  void add(entry);
                  return;
                }
                const card = rows.find((row) => row.id === event.dataTransfer?.getData('text/plain'));
                if (card) {
                  const choices = sources([card], '');
                  const choice =
                    choices.find((item) => item.kind === 'highlight') ??
                    choices.find((item) => item.kind === 'note') ??
                    choices[0];
                  if (choice) void add(choice);
                }
              }}
            >
              {current.items.map((item, index) => (
                <li
                  key={item.id}
                  data-depth={item.depth}
                  style={{ marginInlineStart: item.depth * 24 + 'px', overflowWrap: 'anywhere' }}
                >
                  {item.kind === 'heading' ? <strong>{item.text}</strong> : item.text}
                  <div class="controls">
                    {(Object.keys(operations) as (keyof typeof operations)[]).map((action) => (
                      <button
                        key={action}
                        aria-label={operations[action] + ' ' + (index + 1)}
                        onClick={() =>
                          persist({ ...current, items: reorganize(current.items, index, action) })
                        }
                      >
                        {{ up: '↑', down: '↓', in: '→', out: '←', remove: '×' }[action]}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
            <input
              type="search"
              aria-label="Find sources"
              value={filter}
              placeholder="Find sources"
              onInput={(event) => setFilter(event.currentTarget.value)}
            />
            <div class="controls" style={{ maxHeight: 240, overflowY: 'auto', marginBlock: 16 }}>
              {entries.map((entry) => (
                <button
                  key={entry.id}
                  draggable
                  onClick={() => add(entry)}
                  style={{ maxWidth: '100%', overflowWrap: 'anywhere', textAlign: 'left' }}
                  onDragStart={(event) => event.dataTransfer?.setData(transferType, entry.id)}
                >
                  {entry.kind[0]!.toUpperCase() + entry.kind.slice(1)} · {entry.text.slice(0, 100)}
                </button>
              ))}
            </div>
            <div class="controls">
              <select
                aria-label="Outline format"
                value={format}
                onChange={(event) => setFormat(event.currentTarget.value as OutlineFormat)}
              >
                <option value="markdown">Markdown</option>
                <option value="obsidian">Obsidian</option>
                <option value="text">Google Docs text</option>
                <option value="html">HTML</option>
              </select>
              <button onClick={exportList}>Export outline</button>
              {confirm ? (
                <>
                  <button onClick={() => persist(current, true)}>Confirm delete</button>
                  <button onClick={() => setConfirm(false)}>Cancel</button>
                </>
              ) : (
                <button onClick={() => setConfirm(true)}>Delete outline</button>
              )}
            </div>
          </>
        )}
        {(selection||current || folders.length > 0) && (
          <div class="controls">
            <select
              aria-label="Bibliography sources"
              value={collection}
              onChange={(event) => setCollection(event.currentTarget.value)}
            >
              <option value="">{selection?'Selected items':'Outline'}</option>
              {folders.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <select
              aria-label="Citation style"
              value={style}
              onChange={(event) => setStyle(event.currentTarget.value as Style)}
            >
              <option>APA</option>
              <option>MLA</option>
              <option>Chicago</option>
            </select>
            <button
              disabled={!citations.length}
              onClick={() => download(style + ' bibliography.txt', bibliography(citations, style))}
            >
              Bibliography
            </button>
          </div>
        )}
      </section>
    </details>
  );
}
