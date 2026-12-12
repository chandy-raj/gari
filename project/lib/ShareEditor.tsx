// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks';
import type PocketBase from 'pocketbase';
import { getSetting } from './db';
import { colorKeyId, type ColorKey } from './query';
import type { Annotation } from './model';
import {
  blank,
  checked,
  project,
  receipt,
  history,
  type Receipt,
  type Copy,
  type ShareRequest,
} from './share-data';
import { decrypt, encrypt, generateSecret, importSecret } from './sync';
import { Fields, RecipientCopy, Review } from './ShareReview';

const paths = (item: Annotation) =>
  [item.collection, ...(item.collections || [])].filter((s): s is string => !!s);
interface Transfer {
  items: Copy[];
  ids: string[];
  days: number;
}
export function ShareEditor({
  rows,
  mode,
  recipient,
  submit,
  onSelection,
}: {
  onSelection?: () => void;
  rows: Annotation[];
  mode: 'link' | 'group';
  recipient: string;
  submit: (data: Transfer) => Promise<void>;
}) {
  const [choice, setChoice] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [fields, change] = useState(blank);
  const [days, setDays] = useState(7);
  const [key, setKey] = useState<ColorKey>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const link = mode === 'link';
  function reset(value = '') {
    if (value) onSelection?.();
    setChoice(value);
    change(blank);
    setError('');
    setDays(7);
  }
  useEffect(() => {
    const open = (event: Event) => {
      const next = (event as CustomEvent<ShareRequest>).detail;
      if (next.mode !== mode) return;
      setPicked(next.ids);
      reset('selected');
      const details = root.current?.closest('details');
      if (details) details.open = true;
      requestAnimationFrame(() => root.current?.scrollIntoView({ block: 'center' }));
    };
    window.addEventListener('gari:open-shared', open);
    return () => window.removeEventListener('gari:open-shared', open);
  }, [mode]);
  useEffect(() => {
    if (!choice) return;
    void getSetting<ColorKey>(colorKeyId)
      .then((value) => setKey(value ?? {}))
      .catch(() => setError('Color key unavailable.'));
  }, [choice]);
  const selection = rows.filter((row) =>
    choice === 'selected'
      ? picked.includes(row.id)
      : choice === 'item:' + row.id ||
        choice === 'page:' + row.url ||
        paths(row).some((name) => choice === 'collection:' + name),
  );
  const items = project(selection, fields, key);
  const pages = [...new Map(rows.map((row) => [row.url, row.title]))];
  const collections = [...new Set(rows.flatMap(paths))];
  const savingPage = link && choice.startsWith('page:');
  const missing = choice === 'selected' && picked.length !== selection.length;
  async function send() {
    if (busy || missing || !items.length) return;
    setBusy(true);
    setError('');
    try {
      await checked(selection, fields, key, items);
      const ids = selection.filter((row) => project([row], fields, key).length).map((row) => row.id);
      await submit({ items, ids, days });
      reset();
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : 'Could not send. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div ref={root}>
      <select
        aria-label={link ? 'Share selection' : 'Group selection'}
        style={{ maxWidth: '100%' }}
        value={choice}
        disabled={busy}
        onChange={(event) => reset(event.currentTarget.value)}
      >
        <option value="">Choose an item</option>
        {!!picked.length && <option value="selected">Library selection ({picked.length})</option>}
        <optgroup label="Annotations">
          {rows.map((row) => (
            <option key={row.id} value={'item:' + row.id}>
              {(row.anchor?.quote.exact || row.title || row.url).slice(0, 64)}
            </option>
          ))}
        </optgroup>
        <optgroup label="Pages">
          {pages.map(([url, title]) => (
            <option key={url} value={'page:' + url}>
              {(title || url).slice(0, 64)}
            </option>
          ))}
        </optgroup>
        <optgroup label="Collections">
          {collections.map((title) => (
            <option key={title} value={'collection:' + title}>
              {title}
            </option>
          ))}
        </optgroup>
      </select>
      {choice && (
        <>
          <Fields value={fields} change={change} rows={selection} rich page={savingPage} disabled={busy} />
          {link && (
            <label>
              Link expiry{' '}
              <select
                aria-label="Link expiry"
                value={days}
                disabled={busy}
                onChange={(e) => setDays(Number(e.currentTarget.value))}
              >
                <option value={1}>1 day</option>
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={0}>No expiry</option>
              </select>
            </label>
          )}
          {missing ? (
            <p role="alert">Selection changed. Choose the items again.</p>
          ) : (
            <Review items={items} recipient={recipient} />
          )}
          <p>
            {link
              ? 'This is a fixed copy. Anyone with the full link can read and forward it.'
              : 'All members can read this copy, including members who join later.'}{' '}
            Downloaded copies cannot be recalled.
          </p>
          <div class="controls">
            <button disabled={busy || missing || !items.length} onClick={() => void send()}>
              {link ? 'Create link' : 'Send to group'}
            </button>
            <button disabled={busy} onClick={() => reset()}>
              Cancel
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function PrivateLinks({ rows, client }: { rows: Annotation[]; client: PocketBase }) {
  const server = client.baseURL,
    owner = client.authStore.record!.id;
  const [links, setLinks] = useState<Receipt[]>([]);
  const [active, setActive] = useState<Receipt>();
  const [preview, setPreview] = useState<{ id: string; items: Copy[] }>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const address = (r: Receipt) => server + '/share.html#' + r.id + '.' + r.secret;
  const expired = (r: Receipt) => !!r.expires && Date.parse(r.expires) <= Date.now();
  async function list() {
    const local = (await history()).filter((r) => r.owner === owner && r.server === server && !r.group);
    const current = await client
      .collection('shares')
      .getFullList<{ id: string; expires: string }>({ fields: 'id,expires' });
    const missing = current
      .filter((r) => !local.some((copy) => copy.id === r.id))
      .map((r) => ({ ...r, server, owner, ids: [] }));
    setLinks([
      ...local.filter((r) => expired(r) || current.some((remote) => remote.id === r.id)),
      ...missing,
    ]);
  }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      await task();
    } catch {
      setStatus('Could not update shared links. Reconnect and retry.');
    } finally {
      setBusy(false);
    }
  }
  async function create({ items, ids, days }: Transfer) {
    const secret = generateSecret();
    const { key } = await importSecret(secret);
    const payload = await encrypt(key, 'share', new TextEncoder().encode(JSON.stringify(items)));
    const expires = days ? new Date(Date.now() + days * 86400000).toISOString() : '';
    const record = await client.collection('shares').create({ owner, payload, expires });
    try {
      if (expires && Date.parse(String(record.expires).replace(' ', 'T')) !== Date.parse(expires))
        throw Error('Update the server to support expiring links.');
      const saved = { id: record.id, server, owner, ids, secret, expires };
      await receipt(saved);
      setActive(saved);
      setLinks((previous) => [saved, ...previous]);
      setStatus('Link created.');
    } catch (error) {
      await client.collection('shares').delete(record.id);
      throw error;
    }
  }
  async function revoke(r: Receipt) {
    try {
      await client.collection('shares').delete(r.id);
    } catch (error) {
      if ((error as { status?: number }).status !== 404) throw error;
    }
    await receipt(r, true);
    if (active?.id === r.id) setActive(undefined);
    setLinks((previous) => previous.filter((link) => link.id !== r.id));
    setPreview(undefined);
    setStatus('Revoked');
  }
  async function inspect(r: Receipt) {
    if (!r.secret || expired(r)) return;
    const encrypted = await client.collection('shares').getOne(r.id);
    const { key } = await importSecret(r.secret);
    const bytes = await decrypt(key, 'share', encrypted.payload);
    setPreview({ id: r.id, items: JSON.parse(new TextDecoder().decode(bytes)) });
  }
  return (
    <details>
      <summary>Sharing</summary>
      <ShareEditor
        mode="link"
        onSelection={() => setActive(undefined)}
        rows={rows}
        recipient={'Anyone with the link · ' + new URL(server).host}
        submit={create}
      />
      {active && (
        <div class="controls">
          <input readOnly value={address(active)} aria-label="Private link" />
          <button
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(address(active));
                setStatus('Copied');
              })
            }
          >
            Copy link
          </button>
          <button disabled={busy} onClick={() => void run(() => revoke(active))}>
            Revoke
          </button>
        </div>
      )}
      <details
        onToggle={(event) => {
          if (event.currentTarget.open) void run(list);
          else setPreview(undefined);
        }}
      >
        <summary>Shared links</summary>
        <p>Anyone with a link can forward it. Revoking stops future downloads.</p>
        {!links.length && !busy && <p>No shared links.</p>}
        {links.map((r) => (
          <div key={r.id} style={{ overflowWrap: 'anywhere' }}>
            <strong>Snapshot · {r.id.slice(-6)}</strong> ·{' '}
            {r.expires
              ? (expired(r) ? 'Expired' : 'Expires') + ' ' + new Date(r.expires).toLocaleString()
              : 'No expiry'}
            <div class="controls">
              {r.secret && !expired(r) ? (
                <>
                  <button disabled={busy} onClick={() => void run(() => inspect(r))}>
                    Preview snapshot
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await navigator.clipboard.writeText(address(r));
                        setStatus('Copied');
                      })
                    }
                  >
                    Copy snapshot link
                  </button>
                </>
              ) : (
                !r.secret && <span>This device does not have the original key.</span>
              )}
              <button disabled={busy} onClick={() => void run(() => revoke(r))}>
                Revoke link
              </button>
            </div>
            {preview?.id === r.id && <RecipientCopy items={preview.items} />}
          </div>
        ))}
      </details>
      <output role="status">{status}</output>
    </details>
  );
}
