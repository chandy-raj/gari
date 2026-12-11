// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { db, lockVault, noteVaultActivity, onVaultLock } from './db';
import {LockKeyhole} from 'lucide-preact';
import { PRODUCT_NAME } from './brand';
import { enableAppLock } from './companion-client';

export function VaultGate({ children }: { children: ComponentChildren }) {
  const [state, setState] = useState<'checking' | 'open' | 'locked' | 'error'>('checking');
  const [phrase, setPhrase] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    let epoch = 0;
    const refresh = async () => {
      const sequence = ++epoch;
      try {
        const result = await db.lock.status();
        if (alive && epoch === sequence) setState(result.locked ? 'locked' : 'open');
      } catch (error) {
        if (!alive || epoch !== sequence) return;
        setFailure(error instanceof Error ? error.message : 'Storage unavailable.');
        setState('error');
      }
    };
    const off = onVaultLock((locked) => {
      ++epoch;
      setPhrase('');
      setFailure('');
      setState(locked ? 'locked' : 'open');
    });
    function activity(event: Event) {
      if (!event.isTrusted) return;
      if (
        event instanceof KeyboardEvent &&
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'l'
      ) {
        event.preventDefault();
        void lockVault().catch(() => setState('locked'));
        return;
      }
      noteVaultActivity();
    }
    const resume = () => {
      if (!document.hidden) void refresh();
    };
    const suspend = () => {
      if (document.visibilityState === 'hidden') setPhrase('');
    };
    for (const type of ['pointerdown', 'keydown', 'wheel', 'input'])
      document.addEventListener(type, activity, true);
    document.addEventListener('visibilitychange', resume);
    document.addEventListener('visibilitychange', suspend);
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
    void refresh();
    return () => {
      alive = false;
      off();
      for (const type of ['pointerdown', 'keydown', 'wheel', 'input'])
        document.removeEventListener(type, activity, true);
      document.removeEventListener('visibilitychange', resume);
      document.removeEventListener('visibilitychange', suspend);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', resume);
    };
  }, []);
  async function unlock() {
    if (busy) return;
    const pending = phrase;
    setPhrase('');
    setBusy(true);
    setFailure('');
    try {
      await db.lock.unlock(pending);
      setState('open');
    } catch {
      setFailure('Check your passphrase and try again.');
    } finally {
      setBusy(false);
    }
  }
  if (state === 'checking') return null;
  if (state === 'open') return <>{children}</>;
  return (
    <main aria-label="Locked library">
      <h1>{PRODUCT_NAME}</h1>
      {state === 'locked' && (
        <>
          <p>Library locked</p>
          <form
            class="controls"
            onSubmit={(event) => {
              event.preventDefault();
              void unlock();
            }}
          >
            <input
              type="password"
              aria-label="Unlock passphrase"
              placeholder="Passphrase"
              autoComplete="off"
              value={phrase}
              disabled={busy}
              onInput={(event) => setPhrase(event.currentTarget.value)}
            />
            <button type="submit" disabled={busy || !phrase}>
              {busy ? 'Unlocking…' : 'Unlock'}
            </button>
          </form>
        </>
      )}
      {failure && <p role="alert">{failure}</p>}
    </main>
  );
}

export function AppLock() {
  const [enabled, setEnabled] = useState<boolean>();
  const [minutes, setMinutes] = useState(5);
  const [phrase, setPhrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const refresh = () =>
      void db.lock
        .status()
        .then((status) => {
          setEnabled(status.enabled);
          setMinutes(status.minutes);
        })
        .catch(() => setError('App lock settings unavailable.'));
    refresh();
    return onVaultLock((locked) => {
      if (!locked) refresh();
    });
  }, []);
  async function change() {
    if (busy || enabled === undefined) return;
    if (!enabled && phrase !== confirm) {
      setError('Passphrases do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (enabled) {
        await db.lock.disable(phrase);
        setEnabled(false);
      } else await enableAppLock(phrase, minutes);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : 'Could not change app lock.');
    } finally {
      setBusy(false);
      setPhrase('');
      setConfirm('');
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          setPhrase('');
          setConfirm('');
          setError('');
        }
      }}
    >
      <summary aria-label="App lock"><LockKeyhole class="p-icon purple"/>App lock<span class="p-value">{enabled === undefined ? '…' : enabled ? minutes + ' min' : 'Off'}</span></summary>
      {enabled !== undefined && (
        <>
          {enabled ? (
            <div class="controls">
              <button disabled={busy} onClick={() => void lockVault()}>
                Lock now
              </button>
              <span>Ctrl/⌘ + Shift + L · {minutes} min idle</span>
            </div>
          ) : (
            <p>
              Use 12 or more characters. Losing the passphrase locks you out of this local library and its
              backups. If you synced the companion, reconnect it first. App lock pauses the companion and MCP
              until you disable the lock and sync again.
            </p>
          )}
          <form
            class="controls"
            onSubmit={(event) => {
              event.preventDefault();
              void change();
            }}
          >
            <input
              type="password"
              autoComplete="off"
              aria-label={enabled ? 'Current passphrase' : 'New passphrase'}
              placeholder={enabled ? 'Current passphrase' : 'New passphrase'}
              value={phrase}
              disabled={busy}
              onInput={(event) => setPhrase(event.currentTarget.value)}
            />
            {!enabled && (
              <>
                <input
                  type="password"
                  aria-label="Confirm passphrase"
                  placeholder="Confirm passphrase"
                  autoComplete="off"
                  value={confirm}
                  disabled={busy}
                  onInput={(event) => setConfirm(event.currentTarget.value)}
                />
                <label>
                  Lock after{' '}
                  <select
                    aria-label="Lock after"
                    disabled={busy}
                    value={minutes}
                    onChange={(event) => setMinutes(Number(event.currentTarget.value))}
                  >
                    {[1, 5, 15, 30, 60].map((n) => (
                      <option key={n} value={n}>
                        {n} min
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <button disabled={busy || !phrase} type="submit">
              {busy ? 'Updating…' : enabled ? 'Disable lock' : 'Enable lock'}
            </button>
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
