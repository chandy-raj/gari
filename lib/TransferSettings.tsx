// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  LockOpen,
  X,
} from 'lucide-preact';
import { db, deleteSetting, getSetting, isVaultLocked } from './db';
import { parseImport, parseKobo, previewImport, saveImport, exportLibrary, formats } from './migration';
import { errorMessage, type Parsed } from './migration-common';
import type { Format } from './migration-exports';
import { reactionGlyphs } from './marks';
import type { Annotation } from './model';
import { colorKeyId, type ColorKey } from './query';
import './transfer-settings.css';

type Props = {
  rows: Annotation[];
  selected: string[];
  onChange: () => void;
  viewImported: (ids: string[]) => void;
};
type Review = Awaited<ReturnType<typeof previewImport>>;
const count = (n: number, unit: string) => n.toLocaleString('en-US') + ' ' + unit + (n === 1 ? '' : 's');
const sources =
  '.csv,.html,.htm,.xhtml,.json,.jsonld,.xml,.rss,.atom,.rdf,.txt,.md,.sqlite,.sqlite3,.db,.pdf';
const hint = 'Use a supported export, or choose Supported sources.';
const fileLimit = 128 * 1024 * 1024;
const total = (review: Review) => review.added + review.updated + review.pdfs.length;

async function parseFiles(files: File[]) {
  const parsed: Parsed = { rows: [], issues: [] };
  const pdfs: File[] = [];
  const labels: string[] = [];
  for (const file of files) {
    let label = 'Unrecognized';
    try {
      if (!file.size) throw Error('This file is empty.');
      if (file.size > fileLimit) throw Error('Split this file into parts smaller than 128 MB.');
      if (!sources.split(',').some((ext) => file.name.toLowerCase().endsWith(ext))) throw Error(hint);
      if (/\.pdf$/i.test(file.name)) {
        if (!(await file.slice(0, 1024).text()).includes('%PDF-')) throw Error('Choose a valid PDF.');
        pdfs.push(file);
        label = 'PDF';
      } else {
        const data = /\.(sqlite|sqlite3|db)$/i.test(file.name)
          ? await parseKobo(new Uint8Array(await file.arrayBuffer()))
          : parseImport(file.name, await file.text());
        const kinds = Array.from(new Set(data.rows.map((row) => row.source || 'Gari')));
        if (kinds.length) label = kinds.length === 1 ? kinds[0]! : 'Multiple sources';
        // A portable notes file never opts the new library into publishing or watches.
        for (const row of data.rows) {
          delete row.watch;
          delete row.shared;
          parsed.rows.push(row);
        }
        for (const issue of data.issues) parsed.issues.push(file.name + ' · ' + issue);
        if (!data.rows.length) parsed.issues.push(file.name + ' · ' + hint);
      }
    } catch (error) {
      const reason = error instanceof SyntaxError ? 'Invalid file. ' + hint : errorMessage(error);
      parsed.issues.push(file.name + ' · ' + reason);
    }
    labels.push(label);
  }
  return { parsed, pdfs, labels, review: await previewImport(parsed, pdfs) };
}

function ImportNotes({ onChange, viewImported }: Pick<Props, 'onChange' | 'viewImported'>) {
  const [files, setFiles] = useState<File[]>([]);
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof parseFiles>>>();
  const [result, setResult] = useState<Review>();
  const [message, report] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(25);
  const [over, drag] = useState(false);
  const [kindle, fromKindle] = useState<File>();
  const picker = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const reading = useRef(false);
  const review = plan?.review;
  const issues = review?.issues || result?.issues || [];
  const size = review ? total(review) : 0;
  async function preview(next: File[]) {
    if (reading.current || !alive.current) return;
    setFiles(next);
    setPlan(undefined);
    setResult(undefined);
    setLimit(25);
    setError('');
    report('');
    if (!next.length) {
      choose.current?.focus();
      return;
    }
    reading.current = true;
    setBusy(true);
    report('Checking files…');
    try {
      const data = await parseFiles(next);
      if (!alive.current) return;
      setPlan(data);
      report('');
    } catch (err) {
      setError(errorMessage(err));
      report('');
    } finally {
      setBusy(false);
      reading.current = false;
    }
  }
  async function clearKindle() {
    const { browser } = await import('wxt/browser');
    await deleteSetting('pendingKindle');
    await browser.storage.local.remove('pendingKindle');
    fromKindle(undefined);
  }
  useEffect(() => {
    alive.current = true;
    if (new URLSearchParams(location.search).has('kindle') && location.protocol.endsWith('-extension:')) {
      void (async () => {
        const { browser } = await import('wxt/browser');
        const data =
          (await getSetting<string>('pendingKindle')) ??
          (await browser.storage.local.get('pendingKindle')).pendingKindle;
        if (!alive.current || typeof data !== 'string') return;
        const file = new File([data], 'Kindle.html', { type: 'text/html' });
        fromKindle(file);
        await preview([file]);
      })().catch(() => setError('Reopen the Kindle notebook.'));
    }
    return () => {
      alive.current = false;
    };
  }, []);
  function remove(next: File[]) {
    if (kindle && !next.includes(kindle))
      void clearKindle().catch(() => setError('Could not clear the Kindle preview.'));
    void preview(next);
  }
  async function commit() {
    if (!plan || !size || reading.current) return;
    reading.current = true;
    setBusy(true);
    setError('');
    report('Importing…');
    try {
      const saved = await saveImport(plan.parsed, plan.pdfs, plan.review);
      setResult(saved);
      setPlan(undefined);
      setFiles([]);
      const messages = [
        saved.added ? saved.added.toLocaleString('en-US') + ' added' : '',
        saved.updated ? saved.updated + ' updated' : '',
        saved.duplicates ? count(saved.duplicates, 'duplicate') + ' skipped' : '',
        saved.pdfs.length ? count(saved.pdfs.length, 'PDF') + ' attached' : '',
      ];
      report(messages.filter(Boolean).join(' · '));
      onChange();
      if (kindle) await clearKindle().catch(() => setError('Imported. Could not clear the Kindle preview.'));
    } catch (err) {
      setPlan(undefined);
      setError(errorMessage(err));
      report('');
    } finally {
      setBusy(false);
      reading.current = false;
    }
  }
  return (
    <section class="io-card" aria-labelledby="import-heading">
      <h3 id="import-heading">
        <ArrowDownToLine />
        Import notes
      </h3>
      <div
        class={'io-drop' + (over ? ' over' : '')}
        onDragOver={(e) => {
          e.preventDefault();
          drag(true);
        }}
        onDragLeave={() => drag(false)}
        onDrop={(e) => {
          e.preventDefault();
          drag(false);
          const next = Array.from(e.dataTransfer?.files ?? []);
          if (next.length) void preview([...files, ...next]);
        }}
      >
        <input
          hidden
          multiple
          type="file"
          aria-label="Import files"
          accept={sources}
          ref={picker}
          disabled={busy}
          onChange={(e) => {
            const additions = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (additions.length) void preview([...files, ...additions]);
          }}
        />
        <button
          class="io-button"
          type="button"
          ref={choose}
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          Choose files
        </button>
        <small>or drop here</small>
      </div>
      <details class="io-disclosure">
        <summary>Supported sources</summary>
        <p>
          Gari CSV, Markdown, JSON and HTML · Diigo, Readwise, Raindrop and Pocket CSV · Browser bookmarks HTML · Kindle clippings and notebooks ·
          Apple Books CSV · Kobo database · Hypothesis JSON · RSS, Atom and RDF · URL lists · PDF
        </p>
      </details>
      {files.length > 0 && (
        <ul class="io-files">
          {files.map((file, index) => (
            <li key={index}>
              <span>
                {file.name}
                <small>{plan?.labels[index]}</small>
              </span>
              <button
                class="io-remove"
                aria-label={'Remove ' + file.name}
                title="Remove file"
                disabled={busy}
                onClick={() => remove(files.filter((_, i) => i !== index))}
              >
                <X />
              </button>
            </li>
          ))}
        </ul>
      )}
      {review && (
        <div class="io-stats" role="status" aria-label="Import preview">
          <span>{review.added.toLocaleString('en-US')} new</span>
          <span>{count(review.updated, 'update')}</span>
          <span>{count(review.duplicates, 'duplicate')}</span>
          {!!review.pdfs.length && <span>{count(review.pdfs.length, 'PDF')}</span>}
        </div>
      )}
      {!!issues.length && (
        <details class="io-disclosure io-errors" open={size === 0}>
          <summary>{count(issues.length, 'issue')}</summary>
          <ul>
            {issues.slice(0, limit).map((issue, index) => (
              <li key={index}>{issue}</li>
            ))}
          </ul>
          {issues.length > limit && (
            <button class="io-link" onClick={() => setLimit(limit + 50)}>
              More
            </button>
          )}
        </details>
      )}
      {!!files.length && (
        <div class="io-actions">
          <button disabled={busy} class="io-button" onClick={() => remove([])}>
            Cancel
          </button>
          {review && size > 0 && (
            <button class="io-primary" disabled={busy} onClick={() => void commit()}>
              Import {count(size, 'item')}
            </button>
          )}
          {!review && !busy && error && (
            <button class="io-button" onClick={() => void preview(files)}>
              Review again
            </button>
          )}
        </div>
      )}
      {review && size === 0 && <p>Nothing new to import.</p>}
      {message && <output role="status">{message}</output>}
      {error && <p role="alert">{error}</p>}
      {!!result?.ids.length && (
        <button class="io-link" onClick={() => viewImported(result.ids)}>
          View imported notes
        </button>
      )}
      {result?.pdfs.map((url) => (
        <button
          key={url}
          class="io-link"
          onClick={() => window.dispatchEvent(new CustomEvent('gari:open-pdf', { detail: url }))}
        >
          Open PDF · {new URL(url).pathname.split('/').pop()}
        </button>
      ))}
    </section>
  );
}

const mimeTypes: Record<Format, string> = {
  csv: 'text/csv',
  md: 'text/markdown',
  json: 'application/ld+json',
  html: 'text/html',
};
const paths = (row: Annotation) => [
  ...new Set([...(row.collections || []), row.collection].filter((value): value is string => !!value)),
];

export function withinScope(rows: Annotation[], selected: string[], scope: string) {
  if (scope === 'all') return rows;
  if (scope === 'selection') {
    const ids = new Set(selected);
    return rows.filter((row) => ids.has(row.id));
  }
  if (!scope.startsWith('collection:')) return [];
  const path = scope.slice('collection:'.length);
  return rows.filter((row) => paths(row).includes(path));
}

function ExportNotes({ rows, selected }: Pick<Props, 'rows' | 'selected'>) {
  const [format, setFormat] = useState<Format>('json');
  const [choice, choose] = useState({
    scope: selected.length ? 'selection' : 'all',
    selection: JSON.stringify(selected),
  });
  const [status, report] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = JSON.stringify(selected);
  // A new selection always takes precedence. If it goes away, keep an empty
  // selection until the reader explicitly chooses a different scope.
  const scope =
    choice.selection === key
      ? choice.scope
      : selected.length || choice.scope === 'selection'
        ? 'selection'
        : choice.scope;
  useEffect(() => {
    if (choice.selection !== key) choose({ selection: key, scope });
  }, [key, choice.selection, scope]);
  const collections = useMemo(
    () => Array.from(new Set(rows.flatMap(paths))).sort((a, b) => a.localeCompare(b)),
    [rows],
  );
  const current = useMemo(() => withinScope(rows, selected, scope), [rows, selected, scope]);
  useEffect(() => {
    report('');
    setError('');
  }, [format, scope, key]);
  async function download() {
    if (busy || !current.length) return;
    setBusy(true);
    setError('');
    report('Preparing file…');
    try {
      const ids = new Set(current.map((row) => row.id));
      const latest = withinScope(await db.annotations.orderBy('created').toArray(), selected, scope);
      if (latest.length !== ids.size || latest.some((row) => !ids.has(row.id)))
        throw Error('Your library changed. Reopen Settings and check the item count.');
      const legend = (await getSetting<ColorKey>(colorKeyId)) || {};
      const used = new Set(latest.flatMap((row) => [row.color, row.symbol, ...reactionGlyphs(row)]));
      const filtered =
        scope === 'all' ? legend : Object.fromEntries(Object.entries(legend).filter(([id]) => used.has(id)));
      if (await isVaultLocked()) throw Error('Unlock Gari and try again.');
      const content = exportLibrary(latest, format, filtered);
      const link = document.createElement('a');
      const mime = mimeTypes[format];
      const url = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }));
      link.href = url;
      link.download = 'gari.' + format;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      report(link.download + ' · ' + count(latest.length, 'item') + ' · Download started');
    } catch (err) {
      setError(errorMessage(err));
      report('');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section class="io-card" aria-labelledby="export-heading">
      <h3 id="export-heading">
        <ArrowUpFromLine />
        Export notes
      </h3>
      <div class="io-scope">
        <select
          aria-label="Export scope"
          value={scope}
          disabled={busy}
          onChange={(e) => choose({ scope: e.currentTarget.value, selection: key })}
        >
          <option value="all">All library items</option>
          {(selected.length > 0 || scope === 'selection') && (
            <option value="selection">Current selection</option>
          )}
          {scope.startsWith('collection:') && !collections.includes(scope.slice(11)) && (
            <option value={scope}>Collection unavailable</option>
          )}
          {collections.length > 0 && (
            <optgroup label="Collections">
              {collections.map((path) => (
                <option key={path} value={'collection:' + path}>
                  {path}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <small>{count(current.length, 'item')}</small>
      </div>
      <select aria-label="Export format" value={format} disabled={busy}
        onChange={(event) => setFormat(event.currentTarget.value as Format)}>
        {(Object.keys(mimeTypes) as Format[]).map(id => <option value={id} key={id}>{formats[id]}</option>)}
      </select>
      <p class="io-warning">
        <LockOpen aria-hidden="true" />
        <span id="export-warning">Unencrypted export</span>
      </p>
      {!current.length && (
        <p>
          {scope === 'all'
            ? 'Your library is empty.'
            : scope === 'selection'
              ? 'No items selected.'
              : 'No items in this collection.'}
        </p>
      )}
      <button class="io-primary" disabled={busy || !current.length} aria-describedby="export-warning" onClick={() => void download()}>
        Export
      </button>
      {status && <output role="status">{status}</output>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function TransferSettings(props: Props) {
  return (
    <div class="transfer-wrap">
      <div class="transfer-cards">
        <ImportNotes {...props} />
        <ExportNotes {...props} />
      </div>
    </div>
  );
}
