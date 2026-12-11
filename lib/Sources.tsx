// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { githubStars, type Source } from './github-stars';

const permission = { origins: ['https://api.github.com/*'] };
export function Sources({ reload }: { reload: () => void }) {
  const [state, setState] = useState<Awaited<ReturnType<Source['status']>>>();
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const refresh = () =>
      void githubStars
        .status()
        .then(setState)
        .catch(() => setMessage('Open local storage to see your sources.'));
    refresh();
    const id = setInterval(refresh, 20000);
    return () => clearInterval(id);
  }, [open]);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await task();
      setState(await githubStars.status());
      reload();
    } catch (error) {
      setMessage(
        error instanceof Error && /^(GitHub|Enter a GitHub|Allow access)/.test(error.message)
          ? error.message
          : 'Check the GitHub connection and retry.',
      );
    } finally {
      setBusy(false);
    }
  };
  const connect = () =>
    run(async () => {
      const token = input.current?.value.trim() ?? '';
      if (input.current) input.current.value = '';
      if (!token) throw Error('Enter a GitHub token.');
      if (!(await browser.permissions.request(permission)))
        throw Error('Allow access to api.github.com to import your stars.');
      await githubStars.connect(token);
    });
  const disconnect = (deleteItems: boolean) =>
    run(async () => {
      if (deleteItems && !confirm('Delete GitHub star items, including your edits to their notes?')) return;
      await githubStars.remove(deleteItems);
      setRemove(false);
      await browser.permissions.remove(permission).catch(() => false);
    });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Sources</summary>
      {state && (
        <>
          <p>
            <strong>{githubStars.name}</strong> · Public repositories only
          </p>
          {!state.enabled ? (
            <>
              <p>
                Allow api.github.com to read your starred projects and their READMEs daily. Use a token with
                read-only access to stars and public repository contents.
              </p>
              <div class="controls">
                <input
                  type="password"
                  aria-label="GitHub token"
                  placeholder="GitHub token"
                  autoComplete="off"
                  spellcheck={false}
                  ref={input}
                />
                <button disabled={busy} onClick={connect}>
                  Connect GitHub stars
                </button>
              </div>
            </>
          ) : (
            <div class="controls">
              <button disabled={busy} onClick={() => run(() => githubStars.sync(true))}>
                Sync stars
              </button>
              {!remove ? (
                <button disabled={busy} onClick={() => setRemove(true)}>
                  Remove source
                </button>
              ) : (
                <>
                  <button disabled={busy} onClick={() => disconnect(false)}>
                    Remove and keep items
                  </button>
                  <button disabled={busy} onClick={() => disconnect(true)}>
                    Remove and delete items
                  </button>
                  <button disabled={busy} onClick={() => setRemove(false)}>
                    Cancel
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
      <output role="status">
        {message ||
          (busy
            ? 'Updating stars…'
            : state?.enabled
              ? [
                  state.last ? new Date(state.last).toLocaleString() : 'Import started',
                  state.added + ' added',
                  state.pending ? 'More queued' : '',
                  state.error,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : '')}
      </output>
    </details>
  );
}
