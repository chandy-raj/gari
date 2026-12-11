// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { getSetting } from './db';
import { colorKeyId, type ColorKey } from './query';
import type { Annotation } from './model';
import { blank, checked, drafts, eligible, project, standalone, type ShareTarget } from './share-data';
import { Fields, Review } from './ShareReview';

import {browser} from 'wxt/browser';
const offlinePilot=location.protocol.endsWith('-extension:')&&browser.runtime.getManifest().version_name?.endsWith(' pilot');
const networks = ['X', 'Bluesky', 'Mastodon', 'LinkedIn', 'Threads'];
export function Share({
  row,
  rows,
  selectedIds,
  onDismiss,
}: {
  onDismiss?:()=>void;
  row?: Annotation;
  rows: Annotation[];
  selectedIds?: readonly string[];
}) {
  const [open, setOpen] = useState(!!onDismiss);
  const [destination, setDestination] = useState('HTML');
  const [fields, setFields] = useState(blank);
  const [scope, setScope] = useState('');
  const [key, setKey] = useState<ColorKey>({});
  const [status, setStatus] = useState('');
  const requested = selectedIds ?? (row ? [row.id] : []);
  const signature = JSON.stringify(requested);
  // Clear the previous selection before the reader can edit this preview.
  useLayoutEffect(() => {
    setOpen(!!onDismiss);
    reset();
  }, [signature]);
  useEffect(() => {
    if (open)
      void getSetting<ColorKey>(colorKeyId)
        .then((k) => setKey(k ?? {}))
        .catch(() => setStatus('Color key unavailable.'));
  }, [open]);
  function reset() {
    setFields(blank);
    setScope('');
    setStatus('');
    setDestination('HTML');
  }
  if (!requested.length || row?.private) return null;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        Share
      </button>
    );
  const all = eligible(rows);
  const selected = all.filter((item) => requested.includes(item.id));
  const first = selected[0];
  const collections = [
    ...new Set(
      selected
        .flatMap((item) => [item.collection, ...(item.collections || [])])
        .filter((s): s is string => !!s),
    ),
  ];
  const sending =
    scope === 'page'
      ? all.filter((item) => item.url === first?.url)
      : scope.startsWith('collection:')
        ? all.filter(
            (item) => item.collection === scope.slice(11) || item.collections?.includes(scope.slice(11)),
          )
        : selected;
  const html = destination === 'HTML';
  const items = project(sending, fields, key);
  const message = drafts(items)[destination];
  const draft = message ? new URL(message) : null;
  const preview =
    draft?.searchParams.get('body') || draft?.searchParams.get('text') || draft?.searchParams.get('url');
  const exact = items[0];
  const fragment =
    items.length === 1 && exact?.url && exact.quote
      ? exact.url + '#:~:text=' + encodeURIComponent(exact.quote).replaceAll('-', '%2D')
      : '';
  async function run(action: () => unknown) {
    setStatus('');
    try {
      await checked(sending, fields, key, items);
      await action();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not share. Try again.');
    }
  }
  function download() {
    const link = document.createElement('a');
    link.download = 'gari-page.html';
    link.href = URL.createObjectURL(new Blob([standalone(items)], { type: 'text/html' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    setStatus('Saved a standalone copy.');
  }
  function online(mode: ShareTarget) {
    window.dispatchEvent(
      new CustomEvent('gari:open-shared', { detail: { mode, ids: sending.map((item) => item.id) } }),
    );
    reset();
    setOpen(false);onDismiss?.();
  }
  return (
    <section aria-label="Share selection" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      <div class="controls">
        <strong>Share a copy</strong>
        <select
          aria-label="Items to share"
          value={scope}
          onChange={(e) => {
            setScope(e.currentTarget.value);
            setFields(blank);
            setStatus('');
          }}
        >
          <option value="">Selected items ({selected.length})</option>
          {first && selected.every((r) => r.url === first.url) && <option value="page">Whole page</option>}
          {collections.map((name) => (
            <option value={'collection:' + name}>Collection · {name}</option>
          ))}
        </select>
        <button
          onClick={() => {
            reset();
            setOpen(false);onDismiss?.();
          }}
        >
          Cancel
        </button>
      </div>
      <p>Only this copy is shared. Anyone who receives it can keep or forward it.</p>
      <div class="controls">
        <label>
          Destination{' '}
          <select
            aria-label="Share destination"
            value={destination}
            onChange={(e) => {
              setDestination(e.currentTarget.value);
              setFields(blank);
              setStatus('');
            }}
          >
            <option value="HTML">Standalone HTML</option>
            {['Email', ...networks].map((name) => (
              <option value={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      {destination === 'LinkedIn' ? (
        <label>
          <input
            type="checkbox"
            checked={fields.source}
            onChange={(e) => setFields({ ...blank, source: e.currentTarget.checked })}
          />{' '}
          Include source URL
        </label>
      ) : (
        <Fields
          rows={sending}
          value={fields}
          change={setFields}
          rich={html}
          page={html && scope === 'page'}
        />
      )}
      {html ? (
        <Review items={items} recipient="Standalone HTML on this device" />
      ) : (
        <section aria-label="Recipient preview" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          <strong>
            {destination === 'Email'
              ? 'Email draft · Choose recipients in your mail app'
              : destination + ' · Review the audience in the external app'}
          </strong>
          {draft?.searchParams.get('subject') && <p>Subject · {draft.searchParams.get('subject')}</p>}
          <p>
            {preview || (destination === 'LinkedIn' ? 'Select one source URL.' : 'Choose what to include.')}
          </p>
        </section>
      )}
      <div class="controls">
        {html ? (
          <button disabled={!items.length} onClick={() => void run(download)}>
            Save page HTML
          </button>
        ) : (
          message &&
          preview && (
            <a
              href={message}
              rel="noopener noreferrer"
              target="_blank"
              onClick={(event) => {
                event.preventDefault();
                void run(() => window.open(message, '_blank', 'noopener,noreferrer'));
              }}
            >
              {destination}
            </a>
          )
        )}
        {html && fragment && (
          <button
            title={fragment}
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(fragment);
                setStatus('Copied source URL and highlighted text.');
              })
            }
          >
            Copy link
          </button>
        )}
      </div>
      {html && fragment && <small>Copy link includes the source URL and highlight only.</small>}
      {!offlinePilot&&<div class="controls">
        <button disabled={!sending.length} onClick={() => online('link')}>
          Encrypted link…
        </button>
        <button disabled={!sending.length} onClick={() => online('group')}>
          Share with group…
        </button>
        <button disabled={!sending.length} onClick={() => online('publish')}>
          Publish…
        </button>
      </div>}
      <output role="status">{status}</output>
    </section>
  );
}
