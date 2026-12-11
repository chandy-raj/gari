// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState, useRef, useEffect, useMemo, useLayoutEffect } from 'preact/hooks';
import {
  Library,
  Settings,
  Search,
  Bookmark,
  Clock3,
  Ellipsis,
  ChevronUp,
  ChevronDown,
  ArrowLeft,
  BookOpen,
  Camera,
  BookMarked,
  UserRound,
  BookOpenText,
} from 'lucide-preact';
import { browser } from 'wxt/browser';
import { groupReactions } from '../../lib/reactions';
import { reactionGlyphs,reactionNames } from '../../lib/marks';
import { ThemePicker } from '../../lib/ThemePicker';
import { LensMenu, tagWithLens } from '../../lib/Research';
import { Study } from '../../lib/Study';
import { db, getSetting, setSetting } from '../../lib/db';
import { makeIndex, colors, type Annotation } from '../../lib/model';
import { colorKeyId, type ColorKey } from '../../lib/query';
import { colorName } from '../../lib/palette';
import { coffee, claimSupportLine } from '../../lib/support';
import { PRODUCT_NAME } from '../../lib/brand';
import { AnnotationRow, type PanelRow, type Editor } from './AnnotationRow';
import { IconButton, StripIcon } from './IconButton';

export interface View {
  rows: PanelRow[];
  located: string[];
  highlights: boolean;
  focus?: 'note' | 'tag' | 'memory' | 'anki' | 'dictionary' | 'marks';
  url: string;
  title: string;
  text: string;
  revision: number;
  id?: string;
  kindle?: boolean;
}
const explanation = {
  closed: 'The original tab closed. Open an article to annotate it.',
  private: 'Gari is off in private windows. Open this page in a regular window.',
  restricted: 'This browser page does not allow extensions. Open a web article to annotate it.',
  excluded: 'This site is excluded from Gari.',
  permission: 'Chrome has not shared this page with Gari. Check site access in the Extensions menu.',
  unsupported: 'This site is outside the pilot. Try example.org or English Wikipedia.',
  stale: 'Refresh this page to reconnect Gari.',
};
export type AccessIssue = keyof typeof explanation;
interface Props {
  view?: View;
  issue?: AccessIssue;
  send: (
    action: string,
    id?: string,
    color?: string,
  ) => Promise<{ ok?: boolean; error?: string; html?: string }>;
  reload: () => void;
  refresh: () => void;
  library: (suffix?: string) => void;
  back?: () => void;
}
type StudyState = { mode: 'anki' | 'dictionary' | 'words'; text?: string; row?: Annotation };
const pilot = !!browser.runtime.getManifest().version_name?.endsWith(' pilot');

function usePreferences() {
  const [full, setFull] = useState(false);
  const [previews, setPreviews] = useState(true);
  const [key, setKey] = useState<ColorKey>({});
  useEffect(() => {
    const legend = () =>
      void getSetting<ColorKey>(colorKeyId)
        .then((value) => setKey(value || {}))
        .catch(() => setKey({}));
    legend();
    void browser.storage.local.get(['fullExcerpts', 'notePreviews']).then((prefs) => {
      setFull(prefs.fullExcerpts === true);
      setPreviews(prefs.notePreviews !== false);
    });
    function changed(changes: Record<string, { newValue?: unknown }>) {
      if (changes.fullExcerpts) setFull(changes.fullExcerpts.newValue === true);
      if (changes.notePreviews) setPreviews(changes.notePreviews.newValue !== false);
      if (changes.colorKeyRevision) legend();
    }
    browser.storage.onChanged.addListener(changed);
    return () => browser.storage.onChanged.removeListener(changed);
  }, []);
  return { full, previews, key };
}
function Support() {
  const [visible, show] = useState(false);
  useEffect(() => {
    if (!pilot && coffee)
      void claimSupportLine()
        .then(show)
        .catch(() => undefined);
  }, []);
  return visible && coffee ? (
    <div class="support">
      <a href={coffee} rel="noopener noreferrer" target="_blank">
        ☕ $4
      </a>
      <button onClick={() => show(false)}>Dismiss</button>
    </div>
  ) : null;
}
export function Panel({ view, issue, send, reload, refresh, library, back }: Props) {
  const [notice, report] = useState('');
  const [more, menu] = useState(false);
  const [study, review] = useState<StudyState>();
  const [query, type] = useState('');
  const [pageOnly, filter] = useState(false);
  const [busy, working] = useState(false);
  const [all, found] = useState<Annotation[]>();
  const [failed, unavailable] = useState(false);
  const [limit, show] = useState(25);
  const search = useRef<HTMLInputElement>(null);
  const moreBox = useRef<HTMLDivElement>(null);
  const moreTrigger = useRef<HTMLDivElement>(null);
  const { full, previews, key } = usePreferences();
  const actionsBlocked = !view || busy;
  const term = query.trim();
  const rows = useMemo(
    () =>
      [...(view?.rows || [])].sort(
        (a, b) => (a.anchor?.position.start ?? Infinity) - (b.anchor?.position.start ?? Infinity),
      ),
    [view],
  );
  const located = useMemo(() => new Set(view?.located), [view]);
  const savedPage = rows.some(
    (row) =>
      !row.anchor && !row.hasImage && !row.image && !row.sticky && row.pin === undefined &&
      !row.later && !row.parentId,
  );
  const later = rows.some((row) => row.later);
  const resultsShown = !!term && (!pageOnly || !view);
  const fullResults = () => library('?q=' + encodeURIComponent(term));
  const request = useRef<Promise<Annotation[]> | undefined>(undefined);
  function choices() {
    return (request.current ??= db.annotations.orderBy('created').reverse().toArray());
  }
  useEffect(() => {
    request.current = undefined;
    found(undefined);
  }, [view]);
  useEffect(() => {
    if (!resultsShown || all) return;
    let live = true;
    unavailable(false);
    void choices()
      .then((data) => {
        if (live) found(data);
      })
      .catch(() => {
        if (live) unavailable(true);
      });
    return () => {
      live = false;
    };
  }, [resultsShown, view, all]);
  const index = useMemo(() => (all ? makeIndex(groupReactions(all), key) : undefined), [all, key]);
  const hits = useMemo(() => (term && index ? index(term) : []), [term, index]);
  const visible = useMemo(() => {
    if (!pageOnly || !term) return rows;
    const match = term.toLocaleLowerCase();
    return rows.filter((row) =>
      [
        row.anchor?.quote.exact,
        row.destination?.quote.exact,
        row.title,
        row.description,
        row.note,
        ...row.tags,
        row.collection,
        ...(row.collections || []),
        row.symbol,
        row.meaning,
        ...reactionNames(row), ...reactionGlyphs(row),
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(match),
    );
  }, [term, pageOnly, rows]);
  function clearSearch() {
    type('');
    filter(false);
    show(25);
  }
  function closeMore(focus = false) {
    menu(false);
    if (focus) moreTrigger.current?.querySelector<HTMLButtonElement>('[aria-label="More"]')?.focus();
  }
  useEffect(() => {
    if (!more) return;
    const outside = (event: Event) => {
      if (
        !moreBox.current?.contains(event.target as Node) &&
        !moreTrigger.current?.contains(event.target as Node)
      )
        closeMore();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [more]);
  function leaveStudy() {
    review(undefined);
    void send('panel-dismiss').catch(() => undefined);
  }
  useLayoutEffect(() => {
    if (!view?.focus) return;
    clearSearch();
    menu(false);
    if (view.focus === 'anki' || view.focus === 'dictionary') review({ mode: view.focus, text: view.text });
    else review(undefined);
  }, [view?.focus, view?.id, view?.revision]);
  async function perform(action: string, id?: string, color?: string) {
    const primary = ['note', 'save', 'later', 'highlight', 'reader', 'capture', 'kindle'].includes(action);
    if (primary) {
      if (busy) return;
      working(true);
      clearSearch();
      menu(false);
    }
    if (action !== 'panel-refresh') report('');
    try {
      const reply = await send(action, id, color);
      if (!reply?.ok) throw Error(reply?.error || 'Refresh this page to reconnect Gari.');
      if (action === 'kindle' && reply.html) {
        await setSetting('pendingKindle', reply.html);
        library('?kindle=1');
      }
      if (action === 'highlight' || action === 'save') report('Saved');
      if (action === 'later') report('Added to Later');
      if (action === 'reader') report('Check the page for Reader status.');
      if (action === 'panel-refresh') {
        request.current = undefined;
        reload();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message.replace(/^Error: /, '') : '';
      if (/select text first/i.test(message)) report('Select text to highlight');
      else if (
        !message ||
        /context invalidated|receiving end|could not establish|port closed|no tab/i.test(message)
      )
        report(explanation.stale);
      else report(message);
    } finally {
      if (primary) working(false);
    }
  }
  const orphans = visible.filter((row) => row.sticky && row.orphaned);
  function rowCard(row: PanelRow) {
    let initial: Editor | undefined;
    if (view?.id === row.id) {
      if (view.focus === 'marks') initial = 'details';
      if (view.focus === 'tag') initial = 'tags';
      if (view.focus === 'note' || view.focus === 'memory') initial = view.focus;
    }
    return (
      <AnnotationRow
        key={row.id}
        item={row}
        located={located.has(row.id)}
        initial={initial}
        focusId={initial ? view!.revision : 0}
        full={full}
        previews={previews}
        choices={choices}
        send={perform}
        library={library}
        study={(item) => review({ mode: 'anki', row: item, text: item.anchor!.quote.exact })}
      />
    );
  }
  return (
    <div
      class="panel-root"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (more) closeMore(true);
        else if (term) {
          clearSearch();
          search.current?.focus();
        } else if (study) leaveStudy();
        else return;
        event.stopPropagation();
        event.preventDefault();
      }}
    >
      <header>
        <h1>{PRODUCT_NAME}</h1>
        {back && (
          <button type="button" class="back" onClick={back}>
            <ArrowLeft size={13} aria-hidden="true" />
            Back to page
          </button>
        )}
        <IconButton name="Library" action={() => library()}>
          <Library />
        </IconButton>
        <IconButton name="Settings" className="edge-end" action={() => library('#settings')}>
          <Settings />
        </IconButton>
      </header>
      {study && view && (
        <Study
          key={JSON.stringify([study.mode, study.text, study.row?.id])}
          mode={study.mode}
          text={study.text}
          note={study.row?.note}
          memory={study.row?.memory}
          url={view.url}
          title={view.title}
          onClose={leaveStudy}
          onSettings={() => library(study.mode === 'anki' ? '#integrations' : '#dictionaries')}
        />
      )}
      <div hidden={!!study}>
        <Support />
        <div class="search-field">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search notes and highlights"
            aria-label="Search notes and highlights"
            ref={search}
            value={query}
            onInput={(e) => {
              type(e.currentTarget.value);
              show(25);
              if (!e.currentTarget.value.trim()) filter(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.isComposing && term) {
                e.preventDefault();
                fullResults();
              }
            }}
            autoComplete="off"
            spellcheck={false}
          />
        </div>
        {term && view && (
          <div role="group" aria-label="Search scope" class="scope">
            <button aria-pressed={!pageOnly} onClick={() => filter(false)}>
              Library
            </button>
            <button aria-pressed={pageOnly} onClick={() => filter(true)}>
              This page
            </button>
          </div>
        )}
        {!term && (
          <div class="page-tools" ref={moreTrigger} role="group" aria-label="Page actions">
            <IconButton
              name="Highlight"
              className="edge-start"
              action={() => void perform('highlight')}
              disabled={actionsBlocked}
            >
              <StripIcon name="highlight" />
            </IconButton>
            <IconButton name="Note" action={() => void perform('note')} disabled={actionsBlocked}>
              <StripIcon name="sticky" />
            </IconButton>
            <IconButton
              name="Save page"
              action={() => void perform('save')}
              filled={savedPage}
              disabled={actionsBlocked}
            >
              <Bookmark />
            </IconButton>
            <IconButton
              name="Read later"
              action={() => void perform('later')}
              filled={later}
              disabled={actionsBlocked}
            >
              <Clock3 />
            </IconButton>
            <IconButton
              name="More"
              className="edge-end"
              action={() => menu(!more)}
              expanded={more}
              controls={more ? 'secondary' : undefined}
            >
              <Ellipsis />
            </IconButton>
          </div>
        )}
        {more && !term && (
          <div id="secondary" ref={moreBox} class="secondary" role="group" aria-label="More actions">
            {view && !pilot && !back && (
              <button onClick={() => void perform('capture')}>
                <Camera />
                Screenshot
              </button>
            )}
            {view && !pilot && (
              <button onClick={() => void perform('reader')}>
                <BookMarked />
                Save to Reader
              </button>
            )}
            {view?.kindle && (
              <button onClick={() => void perform('kindle')}>
                <BookOpenText />
                Kindle import
              </button>
            )}
            {view && (
              <button
                onClick={() => {
                  closeMore();
                  review({ mode: 'words' });
                }}
              >
                <BookOpen />
                Words
              </button>
            )}
            <label>
              Theme
              <ThemePicker />
            </label>
            {!pilot && (
              <button onClick={() => library('#account')}>
                <UserRound />
                Account
              </button>
            )}
          </div>
        )}
        <div class="notice" role="status">
          {notice}
          {notice === explanation.stale && <button onClick={refresh}>Refresh page</button>}
        </div>
        {resultsShown && (
          <div class="search-results">
            {!index ? (
              <p role="status">{failed ? 'Search unavailable. Open Library to try again.' : 'Searching…'}</p>
            ) : !hits.length ? (
              <p role="status">No matches</p>
            ) : (
              hits.slice(0, limit).map((row) => (
                <article key={row.id}>
                  <button onClick={fullResults}>
                    <span class="excerpt">{row.anchor?.quote.exact || row.note || row.title}</span>
                    {row.anchor && <small>{row.title || row.url}</small>}
                  </button>
                </article>
              ))
            )}
            {hits.length > limit && <button onClick={() => show(limit + 25)}>Show more results</button>}
            <button onClick={fullResults}>Open results in Library</button>
          </div>
        )}
        <div hidden={resultsShown}>
          {issue && (
            <div class="access" role="status">
              <p>{explanation[issue]}</p>
              {issue === 'stale' ? (
                <button onClick={refresh}>Refresh page</button>
              ) : issue === 'permission' ? (
                <button onClick={reload}>Check again</button>
              ) : issue === 'excluded' ? (
                <button onClick={() => library('#settings')}>Open settings</button>
              ) : (
                <button onClick={() => library()}>Open Library</button>
              )}
            </div>
          )}
          {view && (
            <>
              <div class="source-line">
                <div class="page-name" title={view.title || view.url}>
                  {view.title || view.url}
                </div>
                {located.size > 0 && (
                  <>
                    <IconButton name="Previous annotation" action={() => void perform('panel-previous')}>
                      <ChevronUp />
                    </IconButton>
                    <IconButton
                      name="Next annotation"
                      className="edge-end"
                      action={() => void perform('panel-next')}
                    >
                      <ChevronDown />
                    </IconButton>
                  </>
                )}
              </div>
              {!!Object.keys(key).length && (
                <div class="legend" role="group" aria-label="Color key">
                  {Object.entries(key).map(([token, meaning]) => (
                    <span key={token} class={(colors as readonly string[]).includes(token) ? token : ''}>
                      {colorName(token)} · {meaning}
                    </span>
                  ))}
                </div>
              )}
              {!view.highlights && (
                <button onClick={() => void perform('panel-show')}>Show highlights</button>
              )}
              {!visible.length && <p class="empty">{term ? 'No matches on this page' : 'No annotations'}</p>}
              {visible.filter((row) => !row.sticky || !row.orphaned).map(rowCard)}
              {!!orphans.length && (
                <>
                  <h2>Unlocated stickies</h2>
                  {orphans.map(rowCard)}
                </>
              )}
              <LensMenu
                rows={rows}
                tag={async (id, name) => {
                  await tagWithLens(id, name);
                  await perform('panel-refresh', id);
                }}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
