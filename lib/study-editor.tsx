// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { getSetting, setSetting, isVaultLocked, deleteSetting } from './db';
import { validMemory } from './memory-data';
import { ankiClient, cloze, prepareNotes, sourceUrl, type CardDraft } from './study-anki';
import { digest } from './study-dictionary';
import type { StudyProps } from './Study';

interface Choices {
  deck: string;
  type: string;
  decks: string[];
  types: string[];
}
const first: Choices = { deck: 'Default', type: 'Basic', decks: ['Default'], types: ['Basic', 'Cloze'] };
const settings = 'study-anki-v1';
// Browser-held vault only. No Anki keys or card drafts enter library archives.
const accessId = 'study-anki-access-v1';
interface Access {
  checkedAt: number;
  key?: string;
}

const permission = { origins: ['http://127.0.0.1/*'] };
function available() {
  return (
    location.protocol.endsWith('-extension:') &&
    !browser.runtime.getManifest().version_name?.endsWith(' pilot') &&
    !!browser.permissions?.request
  );
}
function initial({ mode, rows, text, note, memory, url }: StudyProps): CardDraft[] {
  if (mode === 'anki-settings') return [];
  const draft = (front: string, back: string, raw?: string, image?: StudyProps['memory']): CardDraft => {
    const url = sourceUrl(raw);
    return {
      front,
      back,
      url,
      includeSource: !!url,
      memory: validMemory(image) ? image : undefined,
      includeImage: false,
    };
  };
  if (!text && rows)
    return rows
      .filter((row) => !row.private)
      .map((row) => draft(row.anchor?.quote.exact || row.title, row.note, row.url, row.memory));
  return [draft(text || '', note || '', url, memory)];
}
function message(error: unknown) {
  return error instanceof Error ? error.message : 'Open Anki with AnkiConnect, then retry.';
}
export function AnkiEditor(props: StudyProps) {
  const preferences = props.mode === 'anki-settings';
  const [cards, replace] = useState(() => initial(props));
  const [prefs, setPrefs] = useState(first);
  const [status, report] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, working] = useState(false);
  const [sent, setSent] = useState(false);
  const [connected, connect] = useState(false);
  const [lastCheck, setLastCheck] = useState<Access>();
  const [enteredKey, changeKey] = useState('');
  const [checked, setChecked] = useState(false);
  const [advanced, expand] = useState(false);
  const [retry, failed] = useState(false);
  const [shortcut, showShortcut] = useState(false);
  const deckId = useId();
  const key = useRef('');
  const queue = useRef(Promise.resolve());
  const enabled = available();
  const active = useRef(true);
  const localKey = async () =>
    (preferences && enteredKey.trim()) || (await getSetting<Access>(accessId))?.key;
  const client = ankiClient(
    fetch,
    async () => active.current && enabled && !(await isVaultLocked()),
    localKey,
  );
  useEffect(() => {
    active.current = true;
    void (async () => {
      const old = await getSetting<Choices>(settings);
      if (old && active.current) setPrefs(old);
      if (preferences && enabled) {
        const access = await getSetting<Access>(accessId);
        if (access && active.current) setLastCheck(access);
      }
      if (!preferences) {
        key.current =
          'study-draft-' +
          (await digest(JSON.stringify(cards.map((card) => [card.url, card.front, card.back]))));
        const previous = await getSetting<CardDraft[]>(key.current);
        if (previous && active.current && previous.length === cards.length) {
          replace(
            cards.map((card, i) => ({
              ...card,
              front: previous[i]!.front,
              back: previous[i]!.back,
              includeSource: previous[i]!.includeSource,
              includeImage: !!card.memory && previous[i]!.includeImage,
            })),
          );
          report('Draft restored');
        }
      }
      if (active.current) setReady(true);
    })().catch(() => report('Unlock Gari to open this editor.'));
    return () => {
      active.current = false;
    };
  }, []);
  function persist(operation: () => Promise<void>) {
    queue.current = queue.current
      .then(operation)
      .catch(() => report('Could not save locally. Keep this editor open.'));
    return queue.current;
  }
  function remember(value: Choices) {
    setPrefs(value);
    void persist(() => setSetting(settings, value));
  }
  function revise(i: number, changes: Partial<CardDraft>) {
    const next = cards.map((card, index) => (i === index ? { ...card, ...changes } : card));
    replace(next);
    report('');
    failed(false);
    void saveDraft(next);
  }
  function saveDraft(next: CardDraft[]) {
    return persist(() =>
      setSetting(
        key.current,
        next.map(({ front, back, includeSource, includeImage }) => ({
          front,
          back,
          includeSource,
          includeImage,
        })),
      ),
    );
  }
  async function disconnect() {
    if (!enabled || !ready || busy) return;
    working(true);
    try {
      await queue.current;
      await deleteSetting(accessId);
      await deleteSetting(settings);
      setLastCheck(undefined);
      setPrefs(first);
      connect(false);
      setChecked(false);
      changeKey('');
      expand(false);
      report('Anki preferences cleared. Your cards are unchanged.');
    } catch {
      report('Unlock Gari to remove the saved connection.');
    } finally {
      working(false);
    }
  }
  async function perform(kind: 'connect' | 'create' | 'send') {
    if (!enabled || !ready || busy || sent) return;
    working(true);
    failed(false);
    report('Connecting to Anki…');
    try {
      if (!(await browser.permissions.request(permission)))
        throw Error(
          preferences
            ? 'Allow local access to test Anki.'
            : 'Local access declined. Your draft is still here.',
        );
      if (kind === 'connect') {
        if (preferences) {
          report('If Anki asks, allow Gari.');
          await client.requestAccess();
        }
        const options = await client.connect();
        if (preferences) {
          const validated = { checkedAt: Date.now(), key: await localKey() };
          await setSetting(accessId, validated);
          if (!active.current) return;
          setLastCheck(validated);
          setChecked(true);
          changeKey('');
          expand(true);
        }
        const deck = options.decks.includes(prefs.deck) ? prefs.deck : options.decks[0]!;
        const type = options.types.includes(prefs.type) ? prefs.type : options.types[0]!;
        remember({ ...options, deck, type });
        connect(true);
        report(preferences ? 'Choose a deck and note type below.' : 'Connected to Anki');
      } else if (kind === 'create') {
        const deck = prefs.deck.trim();
        await client.create(deck);
        remember({ ...prefs, deck, decks: [...new Set([...prefs.decks, deck])] });
        report('Deck created');
      } else {
        const notes = await prepareNotes(cards, prefs.deck.trim(), prefs.type);
        const result = await client.send(notes);
        setSent(true);
        await persist(() => deleteSetting(key.current));
        await persist(() => setSetting(settings, { ...prefs, deck: prefs.deck.trim() }));
        report(
          [
            result.added ? result.added + ' added to Anki' : '',
            result.existing ? result.existing + ' already in Anki' : '',
            cards.length > notes.length ? cards.length - notes.length + ' duplicate skipped' : '',
          ]
            .filter(Boolean)
            .join(' · '),
        );
      }
    } catch (error) {
      connect(false);
      if (preferences) {
        setChecked(true);
        expand(true);
      }
      failed(kind === 'send');
      report(message(error));
      if (kind === 'send' && key.current) await saveDraft(cards);
    } finally {
      working(false);
    }
  }
  const cancel = async () => {
    if (key.current && !sent) await persist(() => deleteSetting(key.current));
    if (props.onClose) props.onClose();
    else {
      replace(initial(props));
      failed(false);
      report('Draft discarded');
      setSent(false);
    }
  };
  const changedDeck = prefs.deck.trim() && !prefs.decks.includes(prefs.deck.trim());
  const canSend =
    enabled &&
    !busy &&
    !sent &&
    ready &&
    !!cards.length &&
    cards.every((card) => card.front.trim()) &&
    !!prefs.deck.trim();
  const clozeType = prefs.types.find((option) => /cloze/i.test(option));
  const setup = (
    <details>
      <summary>Anki setup</summary>
      <p>
        In Anki, open Tools → Add-ons. If AnkiConnect is missing, choose Get Add-ons, enter 2055492159
        and restart Anki. Test the connection here and allow Gari if prompted.
      </p>
      <small>
        On this computer · 127.0.0.1:8765. Anki can sync cards to AnkiWeb if you enable sync in Anki.
      </small>
    </details>
  );
  const destination = (
    <>
      <label>
        Deck
        <input
          list={deckId}
          autoComplete="off"
          value={prefs.deck}
          onInput={(event) => setPrefs({ ...prefs, deck: event.currentTarget.value })}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (prefs.decks.includes(value)) remember({ ...prefs, deck: value });
          }}
        />
      </label>
      <datalist id={deckId}>
        {prefs.decks.map((name) => (
          <option value={name} key={name} />
        ))}
      </datalist>
      {enabled && changedDeck && (
        <button
          onClick={(event) => {
            if (event.isTrusted) void perform('create');
          }}
        >
          Create deck “{prefs.deck.trim()}”
        </button>
      )}
      <label>
        Note type
        <select
          aria-label="Note type"
          value={prefs.type}
          onChange={(e) => remember({ ...prefs, type: e.currentTarget.value })}
        >
          {prefs.types.map((type) => (
            <option value={type} key={type}>
              {type}
            </option>
          ))}
        </select>
      </label>
    </>
  );
  if (preferences && enabled)
    return (
      <details class="anki-settings">
        <summary>
          Anki
          <span class="anki-indicator p-value" data-connected={connected}>
            {busy ? 'Checking…' : connected ? 'Connected' : checked ? 'Check setup' : 'Not tested'}
          </span>
        </summary>
        <div class="anki-connection study-editor">
          <div class="study-heading">
          <button
            class="anki-test"
            disabled={busy || !ready}
            onClick={(event) => {
              if (event.isTrusted) void perform('connect');
            }}
          >
            Test connection
          </button>
        </div>
        {lastCheck && (
          <small>
            Last connected{' '}
            {new Date(lastCheck.checkedAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </small>
        )}
        {status && <output role="status">{status}</output>}
        <details open={advanced} onToggle={(event) => expand(event.currentTarget.open)}>
          <summary>Deck &amp; connection</summary>
          <fieldset disabled={!ready || busy}>
            {destination}
            <label>
              AnkiConnect API key · optional
              <input
                type="password"
                spellcheck={false}
                autoComplete="off"
                placeholder={
                  lastCheck?.key ? 'Key saved on this device' : 'Only if configured in AnkiConnect'
                }
                value={enteredKey}
                onInput={(event) => {
                  changeKey(event.currentTarget.value);
                  connect(false);
                  setChecked(false);
                  report('Test to save this key on this device.');
                }}
              />
            </label>
            {(lastCheck || connected) && (
              <button
                onClick={(event) => {
                  if (event.isTrusted) void disconnect();
                }}
              >
                Forget Anki settings
              </button>
            )}
          </fieldset>
        </details>
        {setup}
        </div>
      </details>
    );
  return (
    <div
      class="study-editor"
      onKeyDown={(event) => {
        if (
          event.isTrusted &&
          (event.ctrlKey || event.metaKey) &&
          event.key === 'Enter' &&
          canSend &&
          !preferences
        ) {
          event.preventDefault();
          if (!event.repeat) void perform('send');
        }
      }}
    >
      <div class="study-heading">
        <h3>Anki</h3>
        {!preferences && (
          <button disabled={busy} onClick={() => void cancel()}>
            {sent ? 'Done' : 'Cancel'}
          </button>
        )}
      </div>
      {!enabled && (
        <p>Sending needs the full desktop extension and local AnkiConnect. You can prepare a draft here.</p>
      )}
      {enabled && (
        <div class="study-actions">
          <button
            disabled={busy || !ready || sent}
            onClick={(event) => {
              if (event.isTrusted) void perform('connect');
            }}
          >
            {connected ? 'Refresh decks' : 'Load decks'}
          </button>
          <small>Local AnkiConnect · 127.0.0.1:8765</small>
        </div>
      )}
      <fieldset disabled={!ready || busy || sent}>
        {destination}
        {!preferences && !cards.length && <p>No eligible cards selected.</p>}
        {cards.map((card, index) => (
          <div key={index} class="study-row">
            {cards.length > 1 && <strong>Card {index + 1}</strong>}
            <label>
              Front
              <textarea
                rows={3}
                spellcheck={false}
                value={card.front}
                onInput={(e) => revise(index, { front: e.currentTarget.value })}
              />
            </label>
            <label>
              Back
              <textarea
                rows={3}
                spellcheck={false}
                value={card.back}
                onInput={(e) => revise(index, { back: e.currentTarget.value })}
              />
            </label>
            {card.url && (
              <label class="study-check">
                <input
                  type="checkbox"
                  checked={card.includeSource}
                  onChange={(e) => revise(index, { includeSource: e.currentTarget.checked })}
                />
                Include source
              </label>
            )}
            {card.memory && (
              <label class="study-check">
                <input
                  type="checkbox"
                  checked={card.includeImage}
                  onChange={(e) => revise(index, { includeImage: e.currentTarget.checked })}
                />
                {card.memory.kind === 'openverse' ? 'Include memory image' : 'Include sticker'}
              </label>
            )}
            <div class="study-preview" role="group" aria-label={'Card preview ' + (index + 1)}>
              <small>
                Preview · {prefs.deck} · {prefs.type}
              </small>
              <p>{cloze(card.front.trim(), prefs.type)}</p>
              {card.includeImage && card.memory && (
                <img width="56" height="56" src={card.memory.data} alt={card.memory.title} />
              )}
              <p>{card.back}</p>
              {card.includeSource && <small>{card.url}</small>}
              {card.includeImage && card.memory && (
                <small>
                  {card.memory.kind === 'sticker' ? card.memory.title : [card.memory.title, card.memory.creator, card.memory.license, card.memory.source].join(' · ')}
                </small>
              )}
            </div>
          </div>
        ))}
        {!preferences && clozeType && !/cloze/i.test(prefs.type) && (
          <button onClick={() => remember({ ...prefs, type: clozeType })}>Use cloze</button>
        )}
        {!preferences && /cloze/i.test(prefs.type) && (
          <small>Use {'{{c1::word}}'} to hide part of the front. Otherwise the entire front is hidden.</small>
        )}
      </fieldset>
      {!preferences && enabled && !sent && (
        <button
          class="study-primary"
          disabled={!canSend}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          onFocus={() => showShortcut(true)}
          onClick={(event) => {
            if (event.isTrusted) void perform('send');
          }}
        >
          {retry ? 'Retry · ' : ''}Add to Anki{cards.length > 1 ? ' (' + cards.length + ')' : ''}
        </button>
      )}
      {!preferences && enabled && !sent && (
        <small>{shortcut ? 'Shortcut · ' : ''}Ctrl or ⌘ + Enter · Send preview</small>
      )}
      {enabled && setup}
      {retry && props.onSettings && <button onClick={props.onSettings}>Open Anki settings</button>}
      <output role="status">{status}</output>
    </div>
  );
}
