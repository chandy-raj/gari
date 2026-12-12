// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Annotation } from './model';
import { db, getSetting, setSetting } from './db';
import { markedPassage } from './marks';
import './research.css';

export type Lens = { name: string; questions: [string, string][] };
const builtIn: Lens[] = [
  {
    name: 'What & How',
    questions: [
      ['Key words', 'Which words carry the most meaning?'],
      ['Ideas', 'What is the author saying?'],
      ['Craft', 'Which choices stand out?'],
      ['Structure', 'How does the order affect the argument?'],
    ],
  },
  {
    name: 'Four skills',
    questions: [
      ['Identify', 'What is the main idea?'],
      ['Analyze', 'Which details support the main idea?'],
      ['Evaluate', 'How reliable is the evidence?'],
      ['Create', 'What would you add or change?'],
    ],
  },
];
const customKey = 'reader-lenses-v1',
  chosenKey = 'reader-lens-choice';
export function validLens(lens: Lens) {
  return Boolean(
    lens &&
    typeof lens.name === 'string' &&
    lens.name.trim() &&
    lens.name.length <= 60 &&
    Array.isArray(lens.questions) &&
    lens.questions.length >= 3 &&
    lens.questions.length <= 5 &&
    lens.questions.every(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((v) => typeof v === 'string' && v.trim() && v.length < 240),
    ),
  );
}
export async function customLenses() {
  return ((await getSetting<Lens[]>(customKey)) || []).filter(validLens);
}
export function LensMenu({
  rows,
  tag,
}: {
  rows: Annotation[];
  tag: (id: string, name: string) => Promise<void>;
}) {
  const [custom, setCustom] = useState<Lens[]>([]);
  const [name, setName] = useState(''),
    [title, setTitle] = useState(''),
    [text, setText] = useState(''),
    [status, setStatus] = useState('');
  const items = rows.filter((row) => row.anchor);
  const [target, pick] = useState(items[0]?.id || '');
  const list = [...builtIn, ...custom];
  const current = list.find((l) => l.name === name);
  useEffect(() => {
    void Promise.all([customLenses(), getSetting<string>(chosenKey)])
      .then(([values, saved]) => {
        setCustom(values);
        setName(saved || '');
      })
      .catch(() => setStatus('Lenses unavailable.'));
  }, []);
  function select(next: string) {
    setName(next);
    setStatus('');
    if (next !== 'New lens')
      void setSetting(chosenKey, next).catch(() => setStatus('Could not save the choice.'));
  }
  async function save() {
    const lens = {
      name: title.trim(),
      questions: text
        .trim()
        .split('\n')
        .map((line) => line.split('|').map((piece) => piece.trim()) as [string, string]),
    };
    if (
      !validLens(lens) ||
      [...list.map((l) => l.name), 'New lens', 'Off'].some((n) => n.toLowerCase() === lens.name.toLowerCase())
    ) {
      setStatus('Use a new name and 3 to 5 lines, each with a tag | question.');
      return;
    }
    const values = [...custom, lens];
    await setSetting(customKey, values);
    setCustom(values);
    select(lens.name);
    setTitle('');
    setText('');
  }
  return (
    <details class="lens" open={!!name}>
      <summary>Reading lens</summary>
      <select aria-label="Choose a lens" value={name} onChange={(e) => select(e.currentTarget.value)}>
        <option value="">Off</option>
        {list.map((l) => (
          <option key={l.name} value={l.name}>
            {l.name}
          </option>
        ))}
        <option>New lens</option>
      </select>
      {name === 'New lens' && (
        <>
          <input
            aria-label="Lens name"
            placeholder="Lens name"
            maxLength={60}
            value={title}
            onInput={(e) => setTitle(e.currentTarget.value)}
          />
          <textarea
            rows={4}
            aria-label="Questions and tags"
            placeholder="One tag | question per line (3–5)"
            value={text}
            onInput={(e) => setText(e.currentTarget.value)}
          />
          <button onClick={() => void save().catch(() => setStatus('Could not save the lens.'))}>
            Save lens
          </button>
        </>
      )}
      {current && (
        <>
          {items.length > 0 && (
            <select
              aria-label="Passage to tag"
              value={target}
              onChange={(event) => pick(event.currentTarget.value)}
            >
              {items.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.anchor!.quote.exact.slice(0, 60)}
                </option>
              ))}
            </select>
          )}
          {current.questions.map(([category, question]) => (
            <div key={category}>
              <button
                title="Tag this passage"
                disabled={!target}
                onClick={() =>
                  void tag(target, category)
                    .then(() => setStatus('Tagged ' + category))
                    .catch(() => setStatus('Unable to add tag.'))
                }
              >
                {category}
              </button>
              <span>{question}</span>
            </div>
          ))}
        </>
      )}
      {status && <output>{status}</output>}
    </details>
  );
}
export function NotesView({ rows, row, close }: { rows: Annotation[]; row: Annotation; close: () => void }) {
  const items = rows
    .filter((r) => r.url === row.url && (r.anchor || r.note))
    .sort((a, b) => (a.anchor?.position.start ?? Infinity) - (b.anchor?.position.start ?? Infinity));
  const [value, setValue] = useState(''),
    [status, setStatus] = useState('');
  const [ready, open] = useState(false);
  const seq = useRef(0);
  const pending = useRef(Promise.resolve());
  const [key, setKey] = useState('');
  useEffect(() => {
    void crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(row.url))
      .then(async (bytes) => {
        const id =
          'synthesis-' + Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
        setKey(id);
        setValue((await getSetting<string>(id)) || '');
        open(true);
      })
      .catch(() => setStatus('The saved synthesis is unavailable.'));
  }, [row.url]);
  function write(next: string) {
    setValue(next);
    setStatus('Saving…');
    const n = ++seq.current;
    pending.current = pending.current
      .then(() => setSetting(key, next))
      .then(() => {
        if (n === seq.current) setStatus('Synthesis saved');
      })
      .catch(() => setStatus('Save failed. Keep this view open and retry.'));
  }
  function saveMarkdown() {
    const text = [
      '# ' + row.title,
      ...items.map((item) => '> ' + markedPassage(item).replaceAll('\n', '\n> ') + '\n\n' + item.note),
      '## Synthesis',
      value,
    ].join('\n\n');
    const uri = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.download = 'Gari notes.md';
    link.href = uri;
    link.click();
    setTimeout(() => URL.revokeObjectURL(uri), 20000);
  }
  return (
    <section class="notes-view">
      <div class="controls">
        <button onClick={close}>Back to library</button>
        <button onClick={() => window.print()}>Print or save PDF</button>
        <button onClick={saveMarkdown}>Save Markdown</button>
      </div>
      <h1>{row.title}</h1>
      <div class="aligned-note headings">
        <strong>Passage</strong>
        <strong>Note</strong>
      </div>
      {items.map((r) => (
        <div class="aligned-note passage-note" key={r.id}>
          <div>
            {r.anchor ? (
              <mark class={r.color}>{markedPassage(r)}</mark>
            ) : (
              r.sticky?.paragraph?.quote.exact || 'Page note'
            )}
          </div>
          <div>{r.note}</div>
        </div>
      ))}
      <h2>Synthesis</h2>
      <textarea
        disabled={!ready}
        rows={5}
        aria-label="Synthesis"
        value={value}
        placeholder="What do these passages tell you?"
        onInput={(event) => write(event.currentTarget.value)}
      />
      <p class="print-synthesis">{value}</p>
      <output>{status}</output>
      {status.startsWith('Save failed') && <button onClick={() => write(value)}>Retry</button>}
    </section>
  );
}

export function GroupLens({ share }: { share: (lens: Lens) => Promise<void> }) {
  const [sets, load] = useState<Lens[]>([]);
  const [title, select] = useState(''),
    [note, setNote] = useState('');
  const lens = sets.find((l) => l.name === title);
  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open)
          void customLenses()
            .then(load)
            .catch(() => setNote('Could not open lenses.'));
      }}
    >
      <summary>Share a reading lens</summary>
      {!sets.length ? (
        <p>Create a custom lens in the page panel first.</p>
      ) : (
        <select
          aria-label="Custom lens"
          value={title}
          onChange={(e) => {
            select(e.currentTarget.value);
            setNote('');
          }}
        >
          <option value="">Choose a lens</option>
          {sets.map((l) => (
            <option key={l.name}>{l.name}</option>
          ))}
        </select>
      )}
      {lens && (
        <>
          <p>{lens.name}</p>
          {lens.questions.map(([label, question]) => (
            <p key={label}>
              {label} · {question}
            </p>
          ))}
          <button
            onClick={() =>
              void share(lens)
                .then(() => setNote('Lens shared'))
                .catch(() => setNote('Could not share this lens.'))
            }
          >
            Share lens with this group
          </button>
        </>
      )}
      <output>{note}</output>
    </details>
  );
}
export async function tagWithLens(id: string, tag: string) {
  await db.transaction('rw', db.annotations, async () => {
    const row = await db.annotations.get(id);
    if (!row) throw Error('The passage is unavailable.');
    if (!row.tags.includes(tag))
      await db.annotations.update(id, { tags: [...row.tags, tag], updated: new Date().toISOString() });
  });
}
