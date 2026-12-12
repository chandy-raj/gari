// SPDX-License-Identifier: AGPL-3.0-or-later
import { useRef, useState, useEffect } from 'preact/hooks';
import { db, isVaultLocked } from './db';
import { localDay } from './backup';
import { archiveLimit, saveLibrary, restoreLibrary } from './portable-backup';

export function LibraryBackup({
  reload,
  mode,
  connected,
  onBusy,
}: {
  reload: () => void;
  mode: 'save' | 'restore';
  connected: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const changed = () => setOnline(navigator.onLine);
    window.addEventListener('online', changed);
    window.addEventListener('offline', changed);
    return () => {
      window.removeEventListener('online', changed);
      window.removeEventListener('offline', changed);
    };
  }, []);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  async function run() {
    const controls = form.current;
    if (!controls || busy) return;
    const data = new FormData(controls);
    const password = String(data.get('phrase') || '');
    if (mode === 'save' && password !== data.get('repeat')) {
      setMessage('The passphrases must match.');
      return;
    }
    const file = data.get('archive');
    if (mode === 'restore' && (!(file instanceof File) || !file.size || file.size > archiveLimit)) {
      setMessage('Choose your own .gari backup file up to 128 MB.');
      return;
    }
    if (mode === 'restore') {
      if (navigator.onLine || connected) {
        setMessage('Go offline and disconnect folder sync before restoring.');
        return;
      }
      if (!confirm('Restore library from your encrypted backup to this empty profile?')) return;
    }
    setBusy(true);
    onBusy(true);
    setMessage(mode === 'save' ? 'Encrypting on this device…' : 'Checking your backup…');
    try {
      if (mode === 'save') {
        const bytes = await saveLibrary(db, password);
        if (!mounted.current || (await isVaultLocked())) {
          bytes.fill(0);
          return;
        }
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Gari-' + localDay() + '.gari';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        setMessage('Download started. Keep the file and passphrase separately.');
      } else if (file instanceof File) {
        const count = await restoreLibrary(
          db,
          new Uint8Array(await file.arrayBuffer()),
          password,
          () => mounted.current && !navigator.onLine && !connected,
        );
        setMessage(count + ' library records restored. Reopen Library to see all changes.');
        reload();
      }
      controls.reset();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Backup failed. Keep your original profile.');
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <form
      class="bk-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
      ref={form}
    >
      <fieldset disabled={busy}>
        {mode === 'save' ? (
          <>
            <details class="io-disclosure">
              <summary>What’s included?</summary>
              <p>
                Private notes, highlights, saved pages, PDFs, screenshots, outlines, searches, collections,
                words, dictionaries and reading lenses.
              </p>
              <p>
                Excludes accounts, keys, agent access, sync history, classroom files, drafts and sharing
                links. Site watches stay off after restore.
              </p>
              <p>Up to 128 MB or 250,000 records.</p>
            </details>
          </>
        ) : (
          <>
            <p>Restore in an empty offline profile with no integrations.</p>
            {(online || connected) && (
              <p role="alert">
                {connected
                  ? 'Stop folder sync before restoring.'
                  : 'Disconnect from the internet to restore.'}
              </p>
            )}
            <label>
              Choose .gari file
              <input type="file" required name="archive" accept=".gari" />
            </label>
          </>
        )}
        <label>
          Passphrase
          <input name="phrase" aria-describedby={mode === 'save' ? 'backup-phrase-help' : undefined} type="password" minLength={12} required autoComplete="off" />
        </label>
        {mode === 'save' && <small id="backup-phrase-help">12+ characters. Save your passphrase. Gari can’t recover it.</small>}
        {mode === 'save' && (
          <label>
            Confirm passphrase
            <input name="repeat" type="password" minLength={12} required autoComplete="off" />
          </label>
        )}
        <button class="io-primary" disabled={mode === 'restore' && (online || connected)} type="submit">
          {mode === 'save' ? 'Download .gari' : 'Restore library'}
        </button>
      </fieldset>
      {message && <output role="status">{message}</output>}
    </form>
  );
}
