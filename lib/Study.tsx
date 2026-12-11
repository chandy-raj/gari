// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks';
import { type Annotation } from './model';
import { type MemoryImage } from './memory-data';
import { bundled, type Pack, downloadPack, lookup, readPack, sizeOf } from './study-dictionary';
import {
  install,
  installed,
  removePack,
  sortPacks,
  saveWord,
  removeWord,
  type SavedWord,
  words,
} from './study-storage';
import { singleWord } from './study-word';
import { AnkiEditor } from './study-editor';
import './study.css';

export interface StudyProps {
  mode: 'dictionary' | 'anki' | 'words' | 'dictionaries' | 'anki-settings';
  text?: string;
  url?: string;
  title?: string;
  note?: string;
  memory?: MemoryImage;
  rows?: Annotation[];
  onClose?: () => void;
  onSettings?: () => void;
}
function failure(error: unknown) {
  return error instanceof Error ? error.message : 'Local storage unavailable. Try again.';
}
function describe(pack: Pack, condensed = false) {
  const locale = new Intl.DisplayNames(['en'], { type: 'language' });
  let language = pack.language;
  try {
    language = locale.of(pack.language) || pack.language;
  } catch {
    /* Show valid language tags unfamiliar to this browser. */
  }
  const source = <small>{pack.source} · {pack.license} · {pack.attribution}</small>;
  return (
    <>
      <strong>{pack.name}</strong>
      <small>
        {language} · Edition {pack.edition} · {pack.entries.length} entries · {Math.ceil(sizeOf(pack) / 1024)}{' '}
        KiB
      </small>
      {condensed ? <details class="pack-source">
        <summary>Source & license</summary>
        {source}
        {pack.notices && <p>{pack.notices}</p>}
      </details> : <>
        {source}
        {pack.notices && <details><summary>License notices</summary><p>{pack.notices}</p></details>}
      </>}
    </>
  );
}
async function download(pack: Pack) {
  const blob = await downloadPack(pack);
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = pack.id + '-' + pack.edition + '.gari-dictionary.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
}
function Packs({
  packs,
  changed,
  compact = false,
}: {
  packs: Pack[];
  changed: (packs: Pack[]) => void;
  compact?: boolean;
}) {
  const [candidate, stage] = useState<Pack>();
  const [approved, approve] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [remove, askRemove] = useState('');
  const revision = useRef(0);
  const existing = packs.find((pack) => pack.id === candidate?.id);
  const run = async (operation: () => Promise<Pack[]>, message: string) => {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      changed(await operation());
      setStatus(message);
      stage(undefined);
      askRemove('');
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  };
  async function read(file: File) {
    const turn = ++revision.current;
    stage(undefined);
    approve(false);
    setStatus('Checking file…');
    try {
      const pack = await readPack(file);
      if (turn !== revision.current) return;
      const previous = packs.find((p) => p.id === pack.id);
      if (previous && previous.edition >= pack.edition)
        throw Error('This edition or a newer one is already installed.');
      stage(pack);
      setStatus('');
    } catch (error) {
      if (turn === revision.current) setStatus(failure(error) + ' Installed packs are unchanged.');
    }
  }
  return (
    <div class="study-packs">
      <h3>{compact ? 'Pick a dictionary' : 'Offline dictionaries'}</h3>
      {!compact && (
        <p>
          Lookups stay on this device.
        </p>
      )}
      {!compact &&
        packs.map((pack, index) => {
          const update = bundled.find((p) => p.id === pack.id && p.edition > pack.edition);
          return (
            <div class="study-row" key={pack.id}>
              {describe(pack, !compact)}
              <small>
                {index === 0 ? 'Default' : 'Installed'}{update ? ' · Update available' : ''}
              </small>
              <div class="study-actions">
                {!!update && (
                  <button disabled={busy} onClick={() => void run(() => install(update), 'Updated')}>
                    Update
                  </button>
                )}
                {index > 0 && (
                  <button
                    disabled={busy}
                    onClick={() => void run(() => sortPacks(pack.id, -index), 'Default saved')}
                  >
                    Set default
                  </button>
                )}
                <button
                  disabled={busy || !index}
                  aria-label={'Move ' + pack.name + ' up'}
                  onClick={() => void run(() => sortPacks(pack.id, -1), 'Order saved')}
                >
                  ↑
                </button>
                <button
                  disabled={busy || index === packs.length - 1}
                  aria-label={'Move ' + pack.name + ' down'}
                  onClick={() => void run(() => sortPacks(pack.id, 1), 'Order saved')}
                >
                  ↓
                </button>
                <button onClick={() => void download(pack).catch((e) => setStatus(failure(e)))}>
                  Download
                </button>
                <button onClick={() => askRemove(pack.id)}>Remove</button>
              </div>
              {remove === pack.id && (
                <div class="study-actions">
                  <p>Remove this pack? Saved Words keep their definitions.</p>
                  <button disabled={busy} onClick={() => void run(() => removePack(pack.id), 'Pack removed')}>
                    Remove pack
                  </button>
                  <button onClick={() => askRemove('')}>Cancel</button>
                </div>
              )}
            </div>
          );
        })}
      {bundled
        .filter((item) => !packs.some((p) => p.id === item.id))
        .map((pack) => (
          <div class="study-row" key={pack.id}>
            {describe(pack, !compact)}
            <small>Sample</small>
            <div class="study-actions">
              <button
                class="study-primary"
                disabled={busy}
                onClick={() => void run(() => install(pack), 'Installed')}
              >
                Use {pack.language === 'en' ? 'English' : 'Kannada'}
              </button>
              {!compact && (
                <button onClick={() => void download(pack).catch((e) => setStatus(failure(e)))}>
                  Download
                </button>
              )}
            </div>
          </div>
        ))}
      <label>
        Import dictionary
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void read(file);
          }}
        />
      </label>
      {!compact && (
        <details>
          <summary>Pack format</summary>
          <p>
            Download a sample for the JSON structure. Use a unique lowercase ID without the reserved gari-
            prefix. Supply the language code, edition number, source, license, attribution and entries.
          </p>
          <p>
            UTF-8, up to 8 MiB and 25,000 entries. The sha256 field is the lowercase SHA-256 digest of the
            UTF-8 bytes of JSON.stringify(pack). A checksum detects changes. Verify the publisher yourself.
          </p>
          <p>
            Use material you may redistribute under CC0-1.0, CC-BY-4.0 or AGPL-3.0-or-later. Keep all required
            notices with it. No remote updates or online lookup.
          </p>
        </details>
      )}
      {candidate && (
        <div class="study-row">
          {describe(candidate)}
          <small>
            {existing ? 'Update available · installed edition ' + existing.edition : 'Ready to install'}
          </small>
          <label class="study-check">
            <input type="checkbox" checked={approved} onChange={(e) => approve(e.currentTarget.checked)} />I
            checked the source, attribution and redistribution rights.
          </label>
          <div class="study-actions">
            <button
              class="study-primary"
              disabled={busy || !approved}
              onClick={() => void run(() => install(candidate), existing ? 'Updated' : 'Installed')}
            >
              {existing ? 'Install update' : 'Install pack'}
            </button>
            <button onClick={() => stage(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      <output role="status">{status}</output>
    </div>
  );
}
type TranslatorAPI = {
  availability: (pair: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create: (pair: {
    sourceLanguage: string;
    targetLanguage: string;
  }) => Promise<{ translate: (word: string) => Promise<string>; destroy: () => void }>;
};
function Translation({ word, language }: { word: string; language: string }) {
  const translator = (globalThis as typeof globalThis & { Translator?: TranslatorAPI }).Translator;
  const [target, setTarget] = useState(language === 'en' ? 'kn' : 'en');
  const [message, setMessage] = useState('');
  if (!translator) return null;
  async function translate() {
    const pair = { sourceLanguage: language, targetLanguage: target };
    try {
      if (!translator || (await translator.availability(pair)) !== 'available') throw Error();
      const local = await translator.create(pair);
      try {
        setMessage(await local.translate(word));
      } finally {
        local.destroy();
      }
    } catch {
      setMessage('This language pair is not installed on this device.');
    }
  }
  return (
    <details>
      <summary>Translate on device</summary>
      <label>
        Language code
        <input
          value={target}
          maxLength={12}
          onInput={(e) => {
            setTarget(e.currentTarget.value.trim());
            setMessage('');
          }}
        />
      </label>
      <button onClick={() => void translate()}>Translate</button>
      <output role="status">{message}</output>
    </details>
  );
}
function Dictionary(props: StudyProps) {
  const { url, title, text, onSettings, onClose } = props;
  const word = singleWord(text ?? '');
  const [packs, setPacks] = useState<Pack[]>();
  const [chosen, choose] = useState('');
  const [sense, setSense] = useState(0);
  const [saved, setSaved] = useState('');
  const [editor, edit] = useState(false);
  useEffect(() => {
    let live = true;
    const refresh = () =>
      void installed().then(
        (value) => {
          if (live) setPacks(value);
        },
        (error) => {
          if (live) setSaved(failure(error));
        },
      );
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      window.removeEventListener('focus', refresh);
    };
  }, []);
  if (!packs) return <output role="status">{saved || 'Opening dictionaries…'}</output>;
  if (props.mode === 'dictionaries') return <Packs packs={packs} changed={setPacks} />;
  if (!word) return <p>Select one word.</p>;
  const pack = packs.find((p) => p.id === chosen) ?? packs.find((p) => lookup(p, word).length) ?? packs[0];
  const hits = pack ? lookup(pack, word) : [];
  const entry = hits[sense] ?? hits[0];
  const save = async () => {
    if (!url) return;
    try {
      await saveWord({
        word,
        url,
        title: title || url,
        entry,
        source: entry ? pack?.source : undefined,
        language: pack?.language,
        edition: entry ? pack?.edition : undefined,
        attribution: entry ? pack?.attribution : undefined,
        license: entry ? pack?.license : undefined,
      });
      setSaved('Saved to Words');
    } catch (error) {
      setSaved(failure(error));
    }
  };
  if (editor)
    return (
      <AnkiEditor
        {...props}
        mode="anki"
        text={word}
        note={entry?.meaning ?? props.note}
        onClose={() => edit(false)}
      />
    );
  return (
    <>
      <div class="study-heading">
        <h3>{word}</h3>
        {onClose && <button onClick={onClose}>Close</button>}
      </div>
      {!packs.length ? (
        <Packs packs={packs} changed={setPacks} compact />
      ) : (
        <label>
          Dictionary
          <select
            value={pack?.id}
            onChange={(e) => {
              choose(e.currentTarget.value);
              setSense(0);
              setSaved('');
            }}
          >
            {packs.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {pack && !entry && <p>No entry in this pack. Try another dictionary or save the word for later.</p>}
      {pack && entry && (
        <>
          {hits.length > 1 && (
            <label>
              Meaning
              <select
                value={sense}
                onChange={(e) => {
                  setSense(Number(e.currentTarget.value));
                  setSaved('');
                }}
              >
                {hits.map((item, i) => (
                  <option value={i} key={i}>
                    {i + 1}. {item.part} · {item.meaning}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div class="study-row">
            <small>
              {[entry.word !== word ? entry.word : '', entry.part, entry.pronunciation]
                .filter(Boolean)
                .join(' · ')}
            </small>
            <p>{entry.meaning}</p>
            {entry.example && (
              <p>
                <em>{entry.example}</em>
              </p>
            )}
            {!!entry.synonyms?.length && <p>Synonyms · {entry.synonyms.join(', ')}</p>}
            <small>
              {pack.source} · Edition {pack.edition} · {pack.license} · {pack.attribution}
            </small>
          </div>
          <Translation key={word + pack.language} word={word} language={pack.language} />
        </>
      )}
      <div class="study-actions">
        {url && (
          <button class="study-primary" onClick={() => void save()}>
            Save to Words
          </button>
        )}
        <button onClick={() => edit(true)}>Prepare Anki card</button>
        {onSettings && <button onClick={onSettings}>Manage dictionaries</button>}
      </div>
      <output role="status">{saved}</output>
    </>
  );
}
function Words({ url, onClose }: StudyProps) {
  const [items, setItems] = useState<SavedWord[]>([]);
  const [status, report] = useState('Loading…');
  const [filter, search] = useState('');
  const [selected, select] = useState<SavedWord>();
  const [action, act] = useState<'anki' | 'dictionary'>('dictionary');
  const [removing, remove] = useState<SavedWord>();
  useEffect(() => {
    let live = true;
    const refresh = () =>
      void words(url).then(
        (list) => {
          if (live) {
            setItems(list);
            report('');
          }
        },
        (e) => report(failure(e)),
      );
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      window.removeEventListener('focus', refresh);
    };
  }, [url, selected]);
  if (selected)
    return (
      <DictionaryOrAnki
        mode={action}
        text={selected.word}
        note={selected.entry?.meaning}
        url={selected.url}
        title={selected.title}
        onClose={() => select(undefined)}
      />
    );
  const found = items.filter((value) =>
    [value.word, value.entry?.meaning, value.title]
      .join(' ')
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <div class="study-heading">
        <h3>{url ? 'Words on this page' : 'Words'}</h3>
        {onClose && <button onClick={onClose}>Close</button>}
      </div>
      <input
        type="search"
        aria-label="Search Words"
        placeholder="Find a word"
        value={filter}
        onInput={(e) => search(e.currentTarget.value)}
      />
      <output role="status">
        {status || (!found.length ? (filter ? 'No matches' : 'No saved words') : '')}
      </output>
      {found.map((item) => (
        <div class="study-row" key={JSON.stringify([item.url, item.word])}>
          <strong>{item.word}</strong>
          <p>{item.entry?.meaning || 'No saved definition'}</p>
          {item.source && (
            <small>
              {item.source} · Edition {item.edition} · {item.license} · {item.attribution}
            </small>
          )}
          <a href={item.url} rel="noreferrer" target="_blank">
            {item.title}
          </a>
          <div class="study-actions">
            <button
              onClick={() => {
                act('dictionary');
                select(item);
              }}
            >
              Dictionary
            </button>
            <button
              onClick={() => {
                act('anki');
                select(item);
              }}
            >
              Prepare Anki card
            </button>
            <button onClick={() => remove(item)}>Remove</button>
          </div>
          {removing === item && (
            <div class="study-actions">
              <button
                onClick={() =>
                  void removeWord(item).then(
                    (next) => {
                      setItems(url ? next.filter((row) => row.url === item.url) : next);
                      remove(undefined);
                    },
                    (e) => report(failure(e)),
                  )
                }
              >
                Remove word
              </button>
              <button onClick={() => remove(undefined)}>Cancel</button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}
function DictionaryOrAnki(props: StudyProps) {
  return props.mode === 'anki' || props.mode === 'anki-settings' ? (
    <AnkiEditor {...props} />
  ) : (
    <Dictionary {...props} />
  );
}
export function Study(props: StudyProps) {
  return (
    <div
      class="study"
      role="region"
      aria-label={props.mode.startsWith('anki') ? 'Anki' : props.mode === 'words' ? 'Words' : 'Dictionary'}
    >
      {props.mode === 'words' ? (
        <Words {...props} />
      ) : (
        <DictionaryOrAnki
          key={JSON.stringify([
            props.mode,
            props.text,
            props.url,
            props.rows?.map((row) => [row.id, row.private]),
          ])}
          {...props}
        />
      )}
    </div>
  );
}
