// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useLayoutEffect, useState, useRef } from 'preact/hooks';
import { browser } from 'wxt/browser';
import {
  companionStatus,
  pairedCount,
  nativeRequest,
  syncCompanion,
  type AccessEntry,
  type AgentGrant,
} from './companion-client';
import { onVaultLock } from './db';
import type { Annotation } from './model';
import './companion.css';

export function AgentCount() {
  const [status, setStatus] = useState('Not connected');
  useEffect(() => {
    let ticket = 0;
    const update = () => {
      const current = ++ticket;
      void pairedCount()
        .then((n) => {
          if (ticket === current) setStatus(n === undefined ? 'Not connected' : n + ' authorized');
        })
        .catch(() => {
          if (ticket === current) setStatus('Unavailable');
        });
    };
    update();
    window.addEventListener('gari:agents-changed', update);
    window.addEventListener('focus', update);
    return () => {
      ticket++;
      window.removeEventListener('gari:agents-changed', update);
      window.removeEventListener('focus', update);
    };
  }, []);
  return <span>{status}</span>;
}

export function Companion({
  rows,
  reload,
  openAgents = false,
}: {
  rows: Annotation[];
  reload: () => void;
  openAgents?: boolean;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  const access = useRef<HTMLDetailsElement>(null);
  const [connected, setConnected] = useState<boolean>();
  const [error, setError] = useState('');

  const [message, setMessage] = useState('');
  const [state, setState] = useState<'paused' | 'resume' | 'ready'>();
  const refreshState = () =>
    void companionStatus()
      .then(setState)
      .catch(() => setState('paused'));
  useEffect(() => {
    refreshState();
    window.addEventListener('focus', refreshState);
    const off = onVaultLock((locked) => {
      if (locked) {
        setSecret(undefined);
        setConfirm(undefined);
      }
      refreshState();
    });
    return () => {
      off();
      window.removeEventListener('focus', refreshState);
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [entries, setEntries] = useState<AccessEntry[] | undefined>();
  const [scope, setScope] = useState<string[] | null>([]);
  const [more, setMore] = useState(false);
  const [agents, setAgents] = useState<AgentGrant[]>();
  const [lastSync, setLastSync] = useState<string>();
  const [legacy, setLegacy] = useState(false);
  const [secret, setSecret] = useState<string>();
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState('');
  const [confirm, setConfirm] = useState<'revoke' | 'disconnect' | 'rotate'>();
  useEffect(() => {
    if (!secret) return;
    const clear = () => setSecret(undefined);
    const timer = setTimeout(clear, 60000);
    document.addEventListener('visibilitychange', clear);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', clear);
    };
  }, [secret]);
  const publicRows = rows.filter((row) => !row.private);
  const paths = [
    ...new Set(
      [
        ...publicRows.flatMap((row) => [row.collection ?? '', ...(row.collections ?? [])]),
        ...(scope ?? []),
      ].filter(Boolean),
    ),
  ].sort();
  const pendingOpen = useRef(openAgents);
  useLayoutEffect(() => {
    const revealAccess = () => {
      pendingOpen.current = !root.current;
      if (!root.current) return;
      root.current.open = true;
      if (access.current) access.current.open = true;
      root.current?.scrollIntoView({ block: 'nearest' });
    };
    if (openAgents || pendingOpen.current) revealAccess();
    window.addEventListener('gari:open-agents', revealAccess);
    return () => window.removeEventListener('gari:open-agents', revealAccess);
  }, [openAgents, state]);
  const refreshAccess = async (before?: number) => {
    const result = await nativeRequest({ action: 'agentAccess', before });
    setConnected(true);
    setEntries((previous) => (before ? [...(previous ?? []), ...result.entries] : result.entries));
    if (!before) {
      setScope(result.collections);
      setAgents(result.agents);
      setLegacy(!!result.legacy);
      setLastSync(result.lastSync);
      window.dispatchEvent(new Event('gari:agents-changed'));
    }
    setMore(result.entries.length === 200);
    return '';
  };
  const [uris, setUris] = useState<string[]>([]);
  const agent = agents?.find((item) => item.id === chosen) ?? agents?.[0];
  if (!browser?.runtime?.sendNativeMessage || !state) return null;
  if (state === 'paused')
    return (
      <details ref={root} id="gari-mcp-agents" onToggle={refreshState}>
        <summary>Companion · MCP agents</summary>
        <p>App lock pauses the companion and MCP. Disable app lock in Settings, then sync to resume.</p>
      </details>
    );
  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError('');
    setMessage('Connecting…');
    setUris([]);
    try {
      setMessage(await action());
      reload();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Companion unavailable.';
      if (
        /native (messaging |application|host)|host not found|forbidden|disconnected|host has exited|permission denied/i.test(
          reason,
        )
      ) {
        setConnected(false);
        setAgents(undefined);
        setEntries(undefined);
        setConfirm(undefined);
        setSecret(undefined);
        setError('Install the companion for this extension ID, then check again.');
      } else setError(reason);
      setMessage('');
    } finally {
      setBusy(false);
      refreshState();
    }
  };
  return (
    <details
      id="gari-mcp-agents"
      ref={root}
      class="mcp-panel"
      onToggle={(event) => {
        refreshState();
        if (!event.currentTarget.open) {
          setConfirm(undefined);
          setSecret(undefined);
        }
      }}
    >
      <summary>Companion · MCP agents</summary>
      <div class="mcp-head">
        <strong>MCP agents</strong>
        <button disabled={busy || state === 'resume'} onClick={() => run(() => refreshAccess())}>
          Check connection
        </button>
      </div>
      <div class="mcp-health">
        <div>
          <span>Local host</span>
          <span>
            {state === 'resume'
              ? 'Paused'
              : connected === undefined
                ? 'Not checked'
                : connected
                  ? 'Connected'
                  : 'Unavailable'}
          </span>
        </div>
        <div>
          <span>Last sync</span>
          <span>{lastSync ? new Date(lastSync).toLocaleString() : connected ? 'Never' : 'Unknown'}</span>
        </div>
        <div>
          <span>Paired agents</span>
          <span>{connected && agents ? agents.length + Number(legacy) : '—'}</span>
        </div>
        <div>
          <span>{agent ? agent.name + ' · last read' : 'Client access'}</span>
          <span>
            {connected && agent?.lastRead ? new Date(agent.lastRead.time).toLocaleString() : 'Unverified'}
          </span>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <details class="mcp-how">
        <summary>Client setup</summary>
        <p>Install Gari Companion using Node 24 or newer. Run this in the companion folder.</p>
        <code>node setup.mjs --chrome-id {browser.runtime.id}</code>
        <p>Check the connection, sync, then pair a client. Every new client starts with no access.</p>
        <p>
          Run the command below and paste the token into its hidden prompt. Use the returned launcher path in
          your MCP client.
        </p>
        <code>node setup.mjs --client research --chrome-id {browser.runtime.id}</code>
        <p>
          Grant a collection and ask the client to list tags. Check the connection again to see the last
          successful client read. A local permission test does not verify the client.
        </p>
      </details>
      {state === 'resume' && (
        <p>Sync to refresh privacy settings and restore access for paired MCP clients.</p>
      )}
      <div class="controls">
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const n = await syncCompanion(state === 'resume');
              setConnected(true);
              setLastSync(new Date().toISOString());
              return n + ' synced';
            })
          }
        >
          {state === 'resume' ? 'Sync and resume' : 'Sync'}
        </button>
      </div>
      <p>
        Sync copies eligible notes, quotes, tags, collections and source links to this computer. Private items
        and attachments stay out. Sync again after edits or deletions.
      </p>
      <details
        ref={access}
        onToggle={(event) => {
          if (event.currentTarget.open && !busy && state === 'ready') void run(() => refreshAccess());
          if (!event.currentTarget.open) {
            setSecret(undefined);
            setConfirm(undefined);
          }
        }}
      >
        <summary>Agent access and Access log</summary>
        <p>
          Each agent needs the local companion on this computer. An authorized client may send results to its
          provider.
        </p>
        {entries && (
          <p>
            {agents
              ? 'Connected · ' + agents.length + ' individually paired'
              : 'Update the companion for individual pairing.'}
          </p>
        )}
        {agents && (
          <>
            <div class="controls">
              <label>
                Agent name{' '}
                <input
                  maxLength={48}
                  value={name}
                  onInput={(event) => setName(event.currentTarget.value)}
                  placeholder="Research assistant"
                />
              </label>
              <button
                disabled={busy || !name.trim()}
                onClick={() =>
                  run(async () => {
                    const pair = await nativeRequest({ action: 'pairAgent', name: name.trim() });
                    setChosen(pair.id ?? '');
                    setName('');
                    setSecret(pair.token);
                    setConfirm(undefined);
                    await refreshAccess();
                    return 'Paired. No collections granted.';
                  })
                }
              >
                Pair agent
              </button>
            </div>
            {secret && (
              <div>
                <p>
                  Save this token now. It disappears after one minute or when you leave this view. Rotate the
                  token if you lose it.
                </p>
                <button
                  onClick={() =>
                    void navigator.clipboard.writeText(secret).then(
                      () => setMessage('Token copied. Clear the clipboard after saving it.'),
                      () => setMessage('Clipboard unavailable. Reveal the token to copy it manually.'),
                    )
                  }
                >
                  Copy token
                </button>
                <details>
                  <summary>Reveal token</summary>
                  <code style={{ overflowWrap: 'anywhere' }}>{secret}</code>
                </details>
                <button onClick={() => setSecret(undefined)}>Done</button>
              </div>
            )}
            {agent && (
              <>
                <label>
                  Paired agent{' '}
                  <select
                    value={agent.id}
                    onChange={(event) => {
                      setChosen(event.currentTarget.value);
                      setSecret(undefined);
                      setConfirm(undefined);
                    }}
                  >
                    {agents.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <AgentPermissions
                  key={JSON.stringify([agent.id, agent.collections, agent.write])}
                  agent={agent}
                  paths={paths}
                  busy={busy}
                  save={(collections, write) =>
                    run(async () => {
                      await nativeRequest({ action: 'configureAgent', id: agent.id, collections, write });
                      await refreshAccess();
                      return 'Permissions saved.';
                    })
                  }
                />
                <div class="controls">
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const result = await nativeRequest({ action: 'testAgent', id: agent.id });
                        await refreshAccess();
                        return (
                          agent.name +
                          ' can read ' +
                          result.count +
                          (result.count === 1 ? ' item' : ' items') +
                          ' in the mirror.'
                        );
                      })
                    }
                  >
                    Test read access
                  </button>
                  <button disabled={busy} onClick={() => setConfirm('rotate')}>
                    Rotate token
                  </button>
                  <button disabled={busy} onClick={() => setConfirm('revoke')}>
                    Revoke
                  </button>
                </div>
              </>
            )}
            {(agents.length > 0 || legacy) && (
              <button disabled={busy} onClick={() => setConfirm('disconnect')}>
                Disconnect all agents
              </button>
            )}
            {confirm && (
              <div role="group" aria-label="Confirm agent change">
                <p>
                  {confirm === 'disconnect'
                    ? 'Disconnect every named agent and the legacy client?'
                    : confirm === 'rotate'
                      ? 'Replace the token for ' + agent?.name + '?'
                      : 'Revoke access for ' + agent?.name + '?'}{' '}
                  Existing credentials will stop working immediately.
                </p>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const action =
                        confirm === 'disconnect'
                          ? 'disconnectAgents'
                          : confirm === 'rotate'
                            ? 'rotateAgent'
                            : 'revokeAgent';
                      setSecret(undefined);
                      const result = await nativeRequest({ action, id: agent?.id });
                      setConfirm(undefined);
                      if (result.token) setSecret(result.token);
                      await refreshAccess();
                      return result.token ? 'Token replaced.' : 'Access revoked.';
                    })
                  }
                >
                  Confirm
                </button>
                <button disabled={busy} onClick={() => setConfirm(undefined)}>
                  Cancel
                </button>
              </div>
            )}
          </>
        )}
        {entries && (
          <>
            {(legacy || !agents) && (
              <>
                <h4>Legacy shared client</h4>
                <p>
                  Private items stay hidden. Select no collections to block access. This grant is independent
                  of individually paired agents.
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={scope === null}
                    onChange={(event) => setScope(event.currentTarget.checked ? null : [])}
                  />
                  All non-private items
                </label>
                {scope !== null &&
                  paths.map((path) => (
                    <label key={path} style={{ display: 'block' }}>
                      <input
                        type="checkbox"
                        checked={scope.includes(path)}
                        onChange={(event) =>
                          setScope(
                            event.currentTarget.checked
                              ? [...scope, path]
                              : scope.filter((value) => value !== path),
                          )
                        }
                      />
                      {path}
                    </label>
                  ))}
                <div class="controls">
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await nativeRequest({ action: 'setAgentScope', collections: scope });
                        return 'Access saved.';
                      })
                    }
                  >
                    Save access
                  </button>
                </div>
              </>
            )}
            <h4>Access log</h4>
            <div class="controls">
              <button disabled={busy} onClick={() => run(() => refreshAccess())}>
                Refresh log
              </button>
              <button
                disabled={busy || !entries.length}
                onClick={() =>
                  run(async () => {
                    await nativeRequest({ action: 'clearAgentAccess' });
                    setEntries([]);
                    setAgents((current) => current?.map((a) => ({ ...a, lastRead: undefined })));
                    setMore(false);
                    return 'Access log cleared.';
                  })
                }
              >
                Clear log
              </button>
            </div>
            {!entries.length && <p>No agent requests.</p>}
            <ol style={{ maxHeight: '18rem', overflow: 'auto' }}>
              {entries.map((entry) => (
                <li key={entry.id}>
                  <time dateTime={entry.time}>{new Date(entry.time).toLocaleString()}</time> · {entry.client}{' '}
                  · {entry.tool} · {entry.denied ? 'Denied' : entry.count + ' returned'}
                </li>
              ))}
            </ol>
            {more && (
              <button disabled={busy} onClick={() => run(() => refreshAccess(entries.at(-1)?.id))}>
                Older requests
              </button>
            )}
          </>
        )}
      </details>
      {!!publicRows.length && (
        <div class="controls">
          <select
            multiple
            aria-label="Annotations to send"
            style={{ maxWidth: '100%', flex: '1 1 240px' }}
            onChange={(event) =>
              setIds(Array.from(event.currentTarget.selectedOptions, (option) => option.value))
            }
          >
            {publicRows.map((row) => (
              <option key={row.id} value={row.id}>
                {row.anchor?.quote.exact || row.title}
              </option>
            ))}
          </select>
          <button
            disabled={busy || !ids.length}
            onClick={() =>
              run(async () => {
                await syncCompanion();
                const result = await nativeRequest({ action: 'obsidian', ids });
                setUris(result.uris?.filter((uri) => uri.startsWith('obsidian://new?')) ?? []);
                return result.count + ' files written';
              })
            }
          >
            Obsidian
          </button>
        </div>
      )}
      <output role="status">{message}</output>
      {uris.map((uri, index) => (
        <p key={index}>
          <a href={uri}>Open in Obsidian · {index + 1}</a>
        </p>
      ))}
    </details>
  );
}

function AgentPermissions({
  agent,
  paths,
  busy,
  save,
}: {
  agent: AgentGrant;
  paths: string[];
  busy: boolean;
  save: (paths: string[], write: boolean) => Promise<void>;
}) {
  const [scope, setScope] = useState(agent.collections);
  const [write, setWrite] = useState(agent.write);
  const choices = [...new Set([...paths, ...agent.collections])].sort();
  return (
    <fieldset disabled={busy}>
      <legend>
        {agent.name} · {agent.write ? 'Writing enabled' : 'Read only'} · {agent.collections.length}{' '}
        collections
      </legend>
      <p>Each collection is granted separately. Selecting a parent does not grant its children.</p>
      {!choices.length && <p>Add an item to a collection in Library, then sync.</p>}
      {choices.map((path) => (
        <label key={path} style={{ display: 'block' }}>
          <input
            type="checkbox"
            checked={scope.includes(path)}
            onChange={(event) => {
              const next = event.currentTarget.checked
                ? [...scope, path]
                : scope.filter((value) => value !== path);
              setScope(next);
              if (!next.length) setWrite(false);
            }}
          />
          {path}
        </label>
      ))}
      <label>
        <input
          type="checkbox"
          checked={write}
          disabled={!scope.length}
          onChange={(event) => setWrite(event.currentTarget.checked)}
        />{' '}
        Allow this agent to create annotations
      </label>
      {write && (
        <p>
          Restart this agent with --write to make the creation tool available. Turning permission off blocks
          further writes immediately.
        </p>
      )}
      <div class="controls">
        <button onClick={() => void save(scope, write)}>Save permissions</button>
        <button
          onClick={() => {
            setScope(agent.collections);
            setWrite(agent.write);
          }}
        >
          Reset changes
        </button>
      </div>
    </fieldset>
  );
}
