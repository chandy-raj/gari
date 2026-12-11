// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState, useEffect } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { History, LockKeyhole, Ellipsis } from 'lucide-preact';
import { FolderSync } from './FolderSync';
import { LibraryBackup } from './LibraryBackup';
import { backup, restoreBackup } from './backup';
import { db } from './db';
import './transfer-settings.css';

let syncStatus = 'Off';
const listeners = new Set<(status: string) => void>();
function publish(value: string) {
  syncStatus = value;
  for (const update of listeners) update(value);
}
export function SyncOverview() {
  const [value, setValue] = useState(syncStatus);
  useEffect(() => {
    listeners.add(setValue);
    setValue(syncStatus);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return <span>{value}</span>;
}

type Task = 'history' | 'save' | 'restore' | 'folder';
const extension = location.protocol.endsWith('-extension:');
function dayLabel(day: string) {
  return new Date(day + 'T12:00:00').toLocaleDateString(undefined, { dateStyle: 'medium' });
}
export function BackupSettings({ reload, active }: { reload: () => void; active: boolean }) {
  const [days, setDays] = useState<string[]>([]);
  const [day, setDay] = useState('');
  const [enabled, setEnabled] = useState(localStorage.getItem('backups') !== 'off');
  const [task, setTask] = useState<Task>();
  const [status, report] = useState('');
  const [more, showMore] = useState(false);
  const [busy, working] = useState(false);
  const [connected, setConnected] = useState(syncStatus !== 'Off');
  function update(value: string) {
    publish(value);
    setConnected(value !== 'Off');
  }
  async function history() {
    const keys = await db.backups.orderBy('day').reverse().primaryKeys();
    setDays(keys);
    setDay((now) => (keys.includes(now) ? now : keys[0] || ''));
  }
  useEffect(() => {
    if (!active && !busy) {
      setTask(undefined);
      showMore(false);
    }
  }, [active, busy]);
  useEffect(() => {
    let live = true;
    async function refresh() {
      if (extension) await browser.storage.local.set({ dailyBackups: enabled });
      if (enabled) await backup();
      if (live) await history();
    }
    void refresh().catch(() => {
      if (live) report('Backup unavailable. Check free space.');
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key === 'backups') setEnabled(e.newValue !== 'off');
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  function openTask(next: Task) {
    setTask((prev) => (prev === next ? undefined : next));
    showMore(false);
    if (next === 'history') void history().catch(() => report('History unavailable.'));
  }
  async function recover() {
    working(true);
    try {
      const count = await restoreBackup(day);
      report(count === 1 ? '1 item restored' : count + ' items restored');
      reload();
    } catch {
      report('Restore failed. Try another date.');
    } finally {
      working(false);
    }
  }
  async function clear() {
    if (!confirm('Delete all daily backup copies? Your library stays intact.')) return;
    working(true);
    try {
      await db.backups.clear();
      setDays([]);
      setDay('');
      showMore(false);
      report('');
    } catch {
      report('Could not clear backups.');
    } finally {
      working(false);
    }
  }
  return (
    <div class="backup-wrap">
      <div class="backup-panel">
        <section class="bk-row">
          <div class="bk-head">
            <div class="bk-name">
              <History aria-hidden="true" />
              <span>
                Daily backups
              </span>
            </div>
            <div class="io-actions">
              <button
                class="io-link"
                disabled={busy}
                aria-expanded={task === 'history'}
                onClick={() => openTask('history')}
              >
                History
              </button>
              <input
                type="checkbox"
                class="bk-switch"
                role="switch"
                aria-label="Daily backups"
                checked={enabled}
                disabled={busy}
                onChange={(e) => {
                  const value = e.currentTarget.checked;
                  try {
                    localStorage.setItem('backups', value ? 'on' : 'off');
                    setEnabled(value);
                    report('');
                  } catch {
                    report('Could not save your preference.');
                  }
                }}
              />
            </div>
          </div>
          {task === 'history' && (
            <div class="bk-task">
              <small>On this device · Up to 3 days</small>
              {days.length ? (
                <>
                  <div class="io-actions">
                    <select
                      aria-label="Backup date"
                      value={day}
                      onChange={(e) => setDay(e.currentTarget.value)}
                    >
                      {days.map((key) => (
                        <option key={key} value={key}>
                          {dayLabel(key)}
                        </option>
                      ))}
                    </select>
                    <button class="io-button" disabled={busy || !day} onClick={() => void recover()}>
                      Restore missing items
                    </button>
                    <button
                      class="io-remove"
                      title="More"
                      aria-label="More backup actions"
                      disabled={busy}
                      aria-expanded={more}
                      onClick={() => showMore(!more)}
                    >
                      <Ellipsis />
                    </button>
                  </div>
                  <small>Keeps newer edits.</small>
                  {more && (
                    <button class="io-button io-danger" disabled={busy} onClick={() => void clear()}>
                      Clear backups
                    </button>
                  )}
                </>
              ) : (
                <p>No backups yet</p>
              )}
            </div>
          )}
          {status && <output role="status">{status}</output>}
        </section>
        <section class="bk-row">
          <div class="bk-head">
            <div class="bk-name">
              <LockKeyhole aria-hidden="true" />
              <span>Encrypted backup</span>
            </div>
            <div class="io-actions">
              <button
                class="io-link"
                aria-expanded={task === 'restore'}
                disabled={busy}
                onClick={() => openTask('restore')}
              >
                Restore
              </button>
              <button
                class="io-button"
                aria-expanded={task === 'save'}
                disabled={busy}
                onClick={() => openTask('save')}
              >
                Back up
              </button>
            </div>
          </div>
          {(task === 'save' || task === 'restore') && (
            <div class="bk-task">
              <LibraryBackup key={task} mode={task} connected={connected} reload={reload} onBusy={working} />
            </div>
          )}
        </section>
        <FolderSync
          reload={reload}
          expanded={task === 'folder'}
          disabled={busy}
          toggle={() => openTask('folder')}
          notify={update}
          onConnect={() => setTask((prev) => (prev === 'folder' ? undefined : prev))}
          onBusy={working}
        />
      </div>
    </div>
  );
}
