// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';
import { useEffect, useState } from 'preact/hooks';
import { clearWatchDigest, resolveChange, watchDigest, type Change } from './watch';
import { clearReleaseDigest, releaseDigest } from './github-stars';
import type { Annotation } from './model';

function ReviewChange({ change, refresh }: { change: Change; refresh: () => Promise<void> }) {
  const [replacement, setReplacement] = useState(change.suggestion);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const resolve = async (action: 'keep' | 'update' | 'reanchor') => {
    setBusy(true);
    try {
      await resolveChange(change, action, replacement);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Refresh the digest and try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section style={{ marginBlock: '1rem' }}>
      <a href={change.url} target="_blank" rel="noreferrer">
        {change.title}
      </a>
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {change.diff.prefix}
        <del>{change.diff.removed}</del> <ins>{change.diff.added}</ins>
        {change.diff.suffix}
      </p>
      {change.missing && (
        <>
          <strong>Highlight no longer matches</strong>
          <blockquote>{change.exact}</blockquote>
          <label>
            Replacement passage
            <textarea
              aria-label="Replacement passage"
              value={replacement}
              onInput={(e) => setReplacement(e.currentTarget.value)}
              placeholder="Paste a unique passage from the updated page"
            />
          </label>
        </>
      )}
      <div class="controls">
        {change.missing ? (
          <button disabled={busy || !replacement.trim()} onClick={() => resolve('reanchor')}>
            Re-anchor
          </button>
        ) : (
          <button disabled={busy} onClick={() => resolve('update')}>
            Use new copy
          </button>
        )}
        <button disabled={busy} onClick={() => resolve('keep')}>
          Keep old copy
        </button>
      </div>
      {error && <output role="alert">{error}</output>}
    </section>
  );
}

export function Maintenance({ rows, reload }: { rows: Annotation[]; reload: () => void }) {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [digest, setDigest] = useState<Awaited<ReturnType<typeof watchDigest>>>();
  const [releases, setReleases] = useState<Awaited<ReturnType<typeof releaseDigest>>>([]);
  const counts = new Map<string, number>();
  for (const row of rows)
    if (!row.private && !row.anchor && !row.note && !row.image)
      counts.set(row.url, (counts.get(row.url) ?? 0) + 1);
  const duplicates = [...counts].filter(([, count]) => count > 1);
  const refresh = async () => {
    const [prefs, updates, tags] = await Promise.all([
      browser.storage.local.get('checkLinks'),
      watchDigest(),
      releaseDigest(),
    ]);
    setEnabled(prefs.checkLinks === true);
    setDigest(updates);
    setReleases(tags);
  };
  useEffect(() => {
    if (open) void refresh().catch(() => setStatus('Open local storage to see the digest.'));
  }, [open, rows]);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setStatus('Checking…');
    try {
      await task();
      await refresh();
      reload();
      setStatus('');
    } catch {
      setStatus('Could not refresh the digest. Check your connection or site access.');
    } finally {
      setBusy(false);
    }
  };
  const check = () =>
    run(async () => {
      const reply = await browser.runtime.sendMessage({ kind: 'checkWatched' });
      if (!reply?.ok) throw Error('Unavailable');
    });
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Weekly digest</summary>
      <p>
        Choose Watch in an item's Note editor. Each selected site sees your IP address. Checks omit cookies,
        query strings and referrers. The first GitHub release check sets a baseline.
      </p>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => {
            const value = event.currentTarget.checked;
            setEnabled(value);
            void run(() => browser.storage.local.set({ checkLinks: value }));
          }}
        />{' '}
        Weekly checks for watched items
      </label>
      <div class="controls">
        <button disabled={busy || !enabled} onClick={check}>
          Check now
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              await clearWatchDigest();
              await clearReleaseDigest();
            })
          }
        >
          Clear digest
        </button>
      </div>
      <output role="status">
        {status ||
          (digest?.checked ? 'Last checked ' + new Date(digest.checked).toLocaleString() : 'No checks yet')}
      </output>
      {!!digest?.unavailable && (
        <p>{digest.unavailable} unavailable. Previous results have been retained.</p>
      )}
      {digest?.checked &&
        !digest.changes.length &&
        !digest.broken.length &&
        !releases.length &&
        !digest.unavailable && <p>No pending changes.</p>}
      {releases.map((change) => (
        <p key={change.id}>
          <a
            href={'https://github.com/' + change.name + '/releases/latest'}
            target="_blank"
            rel="noreferrer"
          >
            {change.name}
          </a>{' '}
          · {change.previous || 'First release'} → {change.current}
        </p>
      ))}
      {digest?.changes.map((change) => (
        <ReviewChange
          key={change.id + change.version}
          change={change}
          refresh={async () => {
            await refresh();
            reload();
          }}
        />
      ))}
      {digest?.broken.map((item) => (
        <p key={item.url}>
          {item.status} · {item.url}
        </p>
      ))}
      {duplicates.map(([url, count]) => (
        <p key={url}>
          {count} bookmarks · {url}
        </p>
      ))}
    </details>
  );
}
