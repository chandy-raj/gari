// SPDX-License-Identifier: AGPL-3.0-or-later
import { liveQuery } from 'dexie';
import type PocketBase from 'pocketbase';
import { useEffect, useMemo, useState, useRef } from 'preact/hooks';
import { db } from './db';
import type { Annotation } from './model';
import { sharedUrl } from './privacy';
import {eligible,type ShareRequest} from './share-data';

type Link = { url: string; title: string };
type Feed = { id: string; scope: string; links: string };
type Subscription = { id: string; feed: string; links: Link[] };

async function fingerprint(owner: string, scope: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(owner + ' ' + scope));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function safeLinks(rows: Link[]) {
  return rows.map((row) => ({ url: sharedUrl(row.url), title: String(row.title) }));
}
function scopes(rows: Annotation[]) {
  const grouped = new Map<string, Map<string, Link>>();
  grouped.set('profile', new Map());
  for (const row of eligible(rows)) {
    let url: string;
    try {
      url = sharedUrl(row.url);
    } catch {
      continue;
    }
    const title = row.title.trim().replace(/https?:\/\/[^\s]+/gi, (value) => {
      try {
        return sharedUrl(value);
      } catch {
        return '';
      }
    });
    const link = { url, title: title || url };
    const names = [
      'profile',
      ...row.tags.map((tag) => 'tag:' + tag),
      ...(row.collections ?? (row.collection ? [row.collection] : [])).map(
        (folder) => 'collection:' + folder,
      ),
    ];
    for (const name of names) {
      const existing = grouped.get(name) ?? new Map<string, Link>();
      if (!existing.has(url)) existing.set(url, link);
      grouped.set(name, existing);
    }
  }
  return grouped;
}
export function Publishing({ client }: { client: PocketBase }) {
  const owner = client.authStore.record!.id;
  const base = client.baseURL.replace(/\/$/, '') + '/api/gari/public/';
  const root=useRef<HTMLDetailsElement>(null);
  const [rows, setRows] = useState<Annotation[]>([]);
  const grouped = useMemo(() => scopes(rows), [rows]);
  const [scope, setScope] = useState('profile');
  const [id, setId] = useState('');
  const [selected, setSelected] = useState<Link[]>([]);
  const [following, setFollowing] = useState<Subscription[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [publications, setPublications] = useState<Feed[]>([]);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(50);
  const page = base + id + '/page';
  const choices = useMemo(() => {
    const merged = new Map(grouped.get(scope));
    for (const link of selected) merged.set(link.url, link);
    return [...merged.values()].filter((link) =>
      (link.title + ' ' + link.url).toLowerCase().includes(query.toLowerCase()),
    );
  }, [grouped, scope, selected, query]);
  function fail(error: unknown) {
    setBusy(false);
    setError(error instanceof Error ? error.message : 'Public feed unavailable.');
  }
  async function load(name: string, picked?: string[]) {
    setBusy(true);
    setReady(false);
    setError('');
    setStatus('');
    setScope(name);
    setQuery('');
    setLimit(50);
    setSelected([]);
    setId('');
    try {
      const hash = await fingerprint(owner, name);
      const result = await client
        .collection('public_feeds')
        .getList<Feed>(1, 1, { filter: client.filter('scope = {:hash}', { hash }) });
      const data = result.items[0];
      if (data) {
        setId(data.id);
        setSelected(safeLinks(JSON.parse(data.links)));
      }
      if(picked){
        const saved=eligible(await db.annotations.toArray()).filter(row=>picked.includes(row.id));
        setSelected([...(scopes(saved).get('profile')?.values()||[])]);
      }
      setReady(true);
      setBusy(false);
    } catch (error) {
      fail(error);
    }
  }
  async function refresh() {
    const records = await client.collection('subscriptions').getFullList<{ id: string; feed: string }>();
    const items = await Promise.all(
      records.map(async (record) => {
        if (!/^[a-zA-Z0-9]{15}$/.test(record.feed)) throw new Error('Invalid feed.');
        const result = await client.send<{ links: Link[] }>('/api/gari/public/' + record.feed + '/feed', {
          method: 'GET',
        });
        return { ...record, links: safeLinks(result.links) };
      }),
    );
    setFollowing(items);
  }
  useEffect(() => {
    const watcher = liveQuery(() => db.annotations.toArray()).subscribe({ next: setRows, error: fail });
    void load('profile');
    void refresh().catch(fail);
    function open(event:Event){
      const request=(event as CustomEvent<ShareRequest>).detail;
      if(request.mode!=='publish'||!root.current)return;
      root.current.open=true;
      void load('profile',request.ids);
      requestAnimationFrame(()=>root.current?.scrollIntoView({block:'center'}));
    }
    window.addEventListener('gari:open-shared',open);
    return () => {watcher.unsubscribe();window.removeEventListener('gari:open-shared',open)};
  }, [client]);
  async function action(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await task();
    } catch (exception) {
      fail(exception);
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    const current=scopes(await db.annotations.toArray()).get(scope);
    if(selected.some(link=>current?.get(link.url)?.title!==link.title))
      throw Error('An item changed or is now private. Remove it and review the preview again.');
    const result = await client.send<{ id: string }>('/api/gari/publish', {
      method: 'POST',
      body: { scope: await fingerprint(owner, scope), links: safeLinks(selected) },
    });
    setId(result.id);
    setStatus('Public · ' + selected.length);
    if (publications.length) await listPublications();
  }
  async function listPublications() {
    const feeds = await client.collection('public_feeds').getFullList<Feed>();
    setPublications(feeds);
    if (!feeds.length) setStatus('No public pages');
  }
  async function withdraw(feed: Feed) {
    await client.collection('public_feeds').delete(feed.id);
    setPublications(publications.filter((item) => item.id !== feed.id));
    if (id === feed.id) {
      setId('');
      setSelected([]);
    }
    setStatus('Withdrawn');
  }
  async function follow() {
    const feed = input
      .trim()
      .slice(base.length)
      .match(/^([a-zA-Z0-9]{15})\/page$/)?.[1];
    if (!input.trim().startsWith(base) || !feed) throw new Error('Enter a public page on this server.');
    await client.collection('subscriptions').create({ owner, feed });
    setInput('');
    await refresh();
  }
  return (
    <details ref={root}>
      <summary>Publishing</summary>
      <p>Anyone can read the selected titles and URLs. Each list publishes separately.</p>
      <div class="controls">
        <select
          aria-label="Public scope"
          value={scope}
          disabled={busy}
          onChange={(e) => void load(e.currentTarget.value)}
        >
          {[...new Set([...grouped.keys(), scope])].map((key) => (
            <option key={key} value={key}>
              {key === 'profile' ? 'My public page' : key.replace(':', ' · ')}
            </option>
          ))}
        </select>
        {!ready && !busy && <button onClick={() => void load(scope)}>Retry</button>}
      </div>
      {ready && (
        <>
          {rows.length > 50 && (
            <input
              type="search"
              aria-label="Find bookmarks to publish"
              value={query}
              placeholder="Find bookmarks"
              onInput={(e) => {
                setQuery(e.currentTarget.value);
                setLimit(50);
              }}
            />
          )}
          <div style={{ maxHeight: '20rem', overflowY: 'auto' }}>
            {choices.slice(0, limit).map((link) => (
              <div key={link.url} style={{ overflowWrap: 'anywhere' }}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={'Publish ' + link.title}
                    checked={selected.some((item) => item.url === link.url)}
                    disabled={busy}
                    onChange={(e) => {
                      setStatus('');
                      setSelected(
                        e.currentTarget.checked
                          ? [...selected, link]
                          : selected.filter((item) => item.url !== link.url),
                      );
                    }}
                  />
                  {link.title} · {link.url}
                </label>
              </div>
            ))}
            {choices.length > limit && <button onClick={() => setLimit(limit + 50)}>More bookmarks</button>}
          </div>
          <section aria-label="Public preview" style={{overflowWrap:'anywhere'}}>
            <strong>Public preview · Anyone on the web</strong>
            <p>These titles and addresses will appear on the page, in its RSS feed and in embeds on {new URL(base).host}. Changes apply when you publish again. Others may save copies.</p>
            {id&&<p>This replaces the existing public list.</p>}
            {selected.length?<ol>{selected.map(link=><li key={link.url}>{link.title} · {link.url}</li>)}</ol>:<p>No bookmarks selected.</p>}
          </section>
          <button disabled={busy || (!id && !selected.length)} onClick={() => void action(publish)}>
            Publish selection
          </button>
          <button disabled={busy} onClick={()=>void load(scope)}>Cancel changes</button>
          {id && (
            <div class="controls">
              <label>
                Permalink <input readOnly value={page} />
              </label>
              <label>
                RSS link <input readOnly value={base + id + '/rss'} />
              </label>
              <label>
                Embed code{' '}
                <input
                  readOnly
                  value={
                    '<iframe title="Public bookmarks" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" src="' +
                    page.replaceAll('&', '&amp;').replaceAll('"', '&quot;') +
                    '"></iframe>'
                  }
                />
              </label>
            </div>
          )}
        </>
      )}
      <button disabled={busy} onClick={() => void action(listPublications)}>
        Manage public pages
      </button>
      {publications.map((feed) => (
        <div key={feed.id} class="controls">
          <a href={base + feed.id + '/page'} target="_blank" rel="noreferrer">
            Page {feed.id.slice(-6)}
          </a>
          <details><summary>Preview published list</summary>
            <p>No expiry. The page, RSS and embeds remain public until withdrawn.</p>
            {safeLinks(JSON.parse(feed.links)).map(link=><p key={link.url}>{link.title} · {link.url}</p>)}
          </details>
          <button disabled={busy} onClick={() => void action(() => withdraw(feed))}>
            Withdraw
          </button>
        </div>
      ))}
      <output role="status">{status}</output>
      {error && <p role="alert">{error}</p>}
      <section aria-label="Following">
        <h3>Following</h3>
        <div class="controls">
          <input
            aria-label="Public page URL"
            placeholder="Public page URL"
            value={input}
            onInput={(e) => setInput(e.currentTarget.value)}
          />
          <button disabled={busy || !input.trim()} onClick={() => void action(follow)}>
            Follow
          </button>
          <button disabled={busy} onClick={() => void action(refresh)}>
            Refresh following
          </button>
        </div>
        {following.map((feed) => (
          <div key={feed.id}>
            <ul>
              {feed.links.map((link) => (
                <li key={link.url}>
                  <a target="_blank" rel="noreferrer" href={link.url}>
                    {link.title}
                  </a>
                </li>
              ))}
            </ul>
            <button
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await client.collection('subscriptions').delete(feed.id);
                  await refresh();
                })
              }
            >
              Unfollow
            </button>
          </div>
        ))}
      </section>
    </details>
  );
}
