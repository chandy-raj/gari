// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks';
import { FolderSync as FolderIcon } from 'lucide-preact';
import { generateSecret } from './sync';
import { openFolder } from './folder-sync';

type Link = Awaited<ReturnType<typeof openFolder>>;
type Picker = () => Promise<FileSystemDirectoryHandle>;

export function FolderSync({
  reload,
  expanded,
  toggle,
  notify,
  disabled,
  onConnect,
  onBusy,
}: {
  reload: () => void;
  expanded: boolean;
  toggle: () => void;
  notify: (value: string) => void;
  disabled: boolean;
  onConnect: () => void;
  onBusy: (value: boolean) => void;
}) {
  const [mode, setMode] = useState<'off' | 'create' | 'join' | 'active'>('off');
  const [secret, setSecret] = useState('');
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = useRef<Link | null>(null);
  const working = useRef(false);
  const mounted = useRef(true);
  const available = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  const stop = () => {
    live.current?.close();
    live.current = null;
    setSecret('');
    setStatus('');
    setMode('off');
    notify('Off');
  };
  async function sync(pick?: Picker) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setFailed(false);
    if (pick) onBusy(true);
    setStatus('Syncing…');
    let link = live.current;
    try {
      if (pick) link = await openFolder(await pick(), secret, mode === 'create');
      if (!link) return;
      if (!mounted.current) {
        link.close();
        return;
      }
      const result = await link.sync();
      if (!mounted.current) {
        link.close();
        return;
      }
      live.current = link;
      setMode('active');
      setSecret('');
      setStatus(result.count + (result.count === 1 ? ' item synced' : ' items synced'));
      notify('Synced ' + new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
      if (pick) onConnect();
      if (result.changed) reload();
    } catch (error) {
      if (link !== live.current) link?.close();
      setFailed(true);
      if (mounted.current && live.current) notify('Sync failed');
      if (error instanceof DOMException) {
        setStatus(
          error.name === 'AbortError'
            ? ''
            : error.name === 'NotFoundError'
              ? 'Choose the folder containing gari-sync.'
              : 'Folder unavailable. Check access and try again.',
        );
      } else setStatus(error instanceof Error ? error.message : 'Could not sync this folder.');
    } finally {
      working.current = false;
      setBusy(false);
      if (pick) onBusy(false);
    }
  }
  useEffect(() => {
    if (mode !== 'active') return;
    const interval = window.setInterval(() => void sync(), 60000);
    return () => clearInterval(interval);
  }, [mode]);
  useEffect(
    () => () => {
      mounted.current = false;
      live.current?.close();
      notify('Off');
    },
    [],
  );
  useEffect(() => {
    if (!expanded && !busy && mode !== 'active') stop();
  }, [expanded, busy, mode]);
  return (
    <section class="bk-row">
      <div class="bk-head">
        <div class="bk-name">
          <FolderIcon aria-hidden="true" />
          <span>
            Folder sync{mode === 'active' && <small role="status" aria-label="Folder sync status">{busy ? 'Syncing…' : failed ? 'Sync failed' : status}</small>}
          </span>
        </div>
        <div class="io-actions">
          {mode === 'active' ? (
            <>
              <button
                type="button"
                class="io-link"
                aria-expanded={expanded}
                disabled={disabled || busy}
                onClick={toggle}
              >
                Manage
              </button>
              <button type="button" class="io-button" disabled={disabled || busy} onClick={() => void sync()}>
                Sync now
              </button>
            </>
          ) : (
            <>
              <small>Off</small>
              <button
                type="button"
                class="io-button"
                aria-expanded={expanded}
                disabled={disabled || busy}
                onClick={toggle}
              >
                Set up
              </button>
            </>
          )}
        </div>
      </div>
      {expanded && (
        <div class="bk-task">
          {mode === 'active' && <small>Syncs every minute while this tab is open.</small>}
          {mode === 'active' && failed && status && <p role="alert">{status}</p>}
          {!available ? (
            <p>This browser can’t open a sync folder.</p>
          ) : (
            <>
              {mode === 'off' && (
                <div class="io-actions">
                  <button
                    onClick={() => {
                      setMode('create');
                      setSecret(generateSecret());
                    }}
                  >
                    New folder
                  </button>
                  <button onClick={() => setMode('join')}>Join folder</button>
                </div>
              )}
              {(mode === 'create' || mode === 'join') && (
                <>
                  <p>
                    {mode === 'create'
                      ? 'Save this key outside the folder. You’ll need it on each device.'
                      : 'Enter the key from your other device. Keep it separate from the folder.'}
                  </p>
                  <div class="io-actions">
                    {mode === 'create' ? (
                      <input
                        aria-label="Folder key"
                        type="text"
                        readOnly
                        value={secret}
                        autoComplete="off"
                        spellcheck={false}
                      />
                    ) : (
                      <input
                        aria-label="Folder key"
                        type="password"
                        disabled={busy}
                        autoComplete="off"
                        spellcheck={false}
                        value={secret}
                        onInput={(e) => setSecret(e.currentTarget.value)}
                      />
                    )}
                    {mode === 'create' && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void navigator.clipboard.writeText(secret).then(
                            () => setStatus('Copied'),
                            () => setStatus('Select the key to copy it.'),
                          )
                        }
                      >
                        Copy key
                      </button>
                    )}
                    <button
                      disabled={busy || !secret.trim()}
                      onClick={() =>
                        void sync(() =>
                          (
                            window as unknown as {
                              showDirectoryPicker: (options: {
                                mode: 'readwrite';
                              }) => Promise<FileSystemDirectoryHandle>;
                            }
                          ).showDirectoryPicker({ mode: 'readwrite' }),
                        )
                      }
                    >
                      Choose folder
                    </button>
                    <button disabled={busy} onClick={stop}>
                      Cancel
                    </button>
                  </div>
                </>
              )}
              {mode === 'active' && (
                <button class="io-button io-danger" disabled={busy} onClick={stop}>
                  Stop sync
                </button>
              )}
            </>
          )}
        </div>
      )}
      {status && mode !== 'active' && (
        <output role="status" aria-label="Folder sync status">
          {status}
        </output>
      )}
    </section>
  );
}
