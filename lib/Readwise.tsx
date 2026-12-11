// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import {
  connectReadwise,
  configureReadwise,
  disconnectReadwise,
  readwiseStatus,
  readwiseTick,
  type ReadwiseOptions,
} from './readwise.ts';
import { locations } from './readwise-import';

const permission = { origins: ['https://readwise.io/*'] };
const labels = { new: 'Inbox', later: 'Later', shortlist: 'Shortlist', archive: 'Archive', feed: 'Feed' };
type View = Awaited<ReturnType<typeof readwiseStatus>>;

export function Readwise({ reload }: { reload: () => void }) {
  const [status, setStatus] = useState<View>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connectedForm, setConnectedForm] = useState(false);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const extension = location.protocol.endsWith('-extension:');
  useEffect(() => {
    if (!open) return;
    const refresh = () =>
      void readwiseStatus()
        .then(setStatus)
        .catch(() => setError('Unlock local storage to see Readwise settings.'));
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [open]);
  if (!extension || browser.runtime.getManifest().version_name?.endsWith(' pilot')) return null;
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setStatus(await readwiseStatus());
    } catch (e) {
      setError(
        e instanceof Error && /^(Readwise|Enter a valid|Cannot reach|Allow access)/.test(e.message)
          ? e.message
          : 'Could not update Readwise. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  const change = (update: Partial<ReadwiseOptions>) => {
    if (status) setStatus({ ...status, prefs: { ...status.prefs, ...update } });
    return run(async () => {
      try {
        await configureReadwise(update);
      } catch (error) {
        setStatus(status);
        throw error;
      }
    });
  };
  const connect = () =>
    run(async () => {
      const token = input.current?.value.trim() ?? '';
      if (input.current) input.current.value = '';
      if (!token) throw Error('Enter a valid Readwise token.');
      if (!(await browser.permissions.request(permission)))
        throw Error('Allow access to readwise.io to connect.');
      await connectReadwise(token);
      setConnectedForm(false);
    });
  const prefs = status?.prefs;
  const sync = () =>
    run(async () => {
      await readwiseTick(true);
      reload();
    });
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Readwise and Reader</summary>
      {status && (!status.connected || connectedForm) && (
        <>
          <p>
            Allow readwise.io to verify your{' '}
            <a href="https://readwise.io/access_token" rel="noreferrer" target="_blank">
              access token
            </a>
            . Sync stays off until you choose a direction.
          </p>
          <div class="controls">
            <input
              type="password"
              autocomplete="off"
              spellcheck={false}
              ref={input}
              aria-label="Readwise access token"
              placeholder="Access token"
            />
            <button disabled={busy} onClick={connect}>
              Connect Readwise
            </button>
          </div>
        </>
      )}
      {status?.connected && prefs && (
        <>
          <p>Only new and edited highlights are sent automatically. Private items stay local.</p>
          <fieldset
            disabled={busy}
            style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: '0.55rem' }}
          >
            <label>
              <input
                type="checkbox"
                checked={prefs.sendHighlights}
                onChange={(event) => change({ sendHighlights: event.currentTarget.checked })}
              />{' '}
              Send highlights to Readwise
            </label>
            {prefs.sendHighlights && (
              <div class="controls">
                <label>
                  Collection{' '}
                  <input
                    value={prefs.collection}
                    placeholder="All collections"
                    onChange={(event) => change({ collection: event.currentTarget.value.trim() })}
                  />
                </label>
                <label>
                  Tag{' '}
                  <input
                    value={prefs.tag}
                    placeholder="All tags"
                    onChange={(event) => change({ tag: event.currentTarget.value.trim() })}
                  />
                </label>
              </div>
            )}
            <label>
              <input
                type="checkbox"
                checked={prefs.importHighlights}
                onChange={(event) => change({ importHighlights: event.currentTarget.checked })}
              />{' '}
              Import Readwise highlights
            </label>
            <label>
              <input
                type="checkbox"
                checked={prefs.saveReader}
                onChange={(event) => change({ saveReader: event.currentTarget.checked })}
              />{' '}
              Save pages to Reader
            </label>
            {prefs.saveReader && (
              <label>
                <input
                  type="checkbox"
                  checked={prefs.autoLater}
                  onChange={(event) => change({ autoLater: event.currentTarget.checked })}
                />{' '}
                Also send new Read later items
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={prefs.importReader}
                onChange={(event) => change({ importReader: event.currentTarget.checked })}
              />{' '}
              Import Reader documents and highlights
            </label>
            {prefs.importReader && (
              <div class="controls">
                {locations.map((value) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      checked={prefs.locations.includes(value)}
                      onChange={(event) =>
                        change({
                          locations: event.currentTarget.checked
                            ? [...prefs.locations, value]
                            : prefs.locations.filter((item) => item !== value),
                        })
                      }
                    />{' '}
                    {labels[value]}
                  </label>
                ))}
              </div>
            )}
            <div class="controls">
              <button onClick={sync}>{status.error ? 'Retry' : 'Sync now'}</button>
              <button onClick={() => setConnectedForm(!connectedForm)}>
                {connectedForm ? 'Cancel' : 'Change token'}
              </button>
              <button
                onClick={() =>
                  run(async () => {
                    const current = await readwiseStatus();
                    if (
                      current.pending &&
                      !confirm(
                        'Disconnect and discard ' +
                          current.pending +
                          ' queued sync tasks? Your saved items stay in Gari.',
                      )
                    )
                      return;
                    await disconnectReadwise();
                    setConnectedForm(false);
                    await browser.permissions.remove(permission).catch(() => false);
                  })
                }
              >
                Disconnect
              </button>
            </div>
          </fieldset>
        </>
      )}
      <output role="status">
        {error ||
          (busy
            ? 'Updating…'
            : status?.connected
              ? [
                  status.last ? new Date(status.last).toLocaleString() : 'No sync yet',
                  status.sent + ' sent',
                  status.received + ' received',
                  status.pending ? status.pending + ' queued' : '',
                  status.error,
                  status.pending > 0 && status.retryAt > Date.now()
                    ? 'Retry after ' + new Date(status.retryAt).toLocaleTimeString()
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : '')}
      </output>
    </details>
  );
}
