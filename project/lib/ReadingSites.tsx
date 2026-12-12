// SPDX-License-Identifier: AGPL-3.0-or-later
import type {ComponentChildren} from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { ChevronRight, Trash2 } from 'lucide-preact';
import { colors, type Color } from './model';
import { colorName } from './palette';
import './reading-sites.css';

interface Rule {
  show?: boolean;
  open: boolean;
}
type Rules = Record<string, Rule>;
export function ReadingSites({automatic,colorKey}:{automatic?:ComponentChildren;colorKey?:ComponentChildren}) {
  const [rules, setRules] = useState<Rules>({});
  const [ready, setReady] = useState(false);
  const [site, setSite] = useState('');
  const [display, setDisplay] = useState('default');
  const [open, setOpen] = useState(false);
  const [message, report] = useState('');
  const [full, setFull] = useState(false);
  const [previews, setPreviews] = useState(true);
  const [color, setColor] = useState<Color>('ochre');
  useEffect(() => {
    let live = true;
    const load = () =>
      void browser.storage.local
        .get(['readingSites', 'lastColor', 'fullExcerpts', 'notePreviews'])
        .then((data) => {
          if (!live) return;
          setRules((data.readingSites || {}) as Rules);
          setFull(data.fullExcerpts === true);
          setPreviews(data.notePreviews !== false);
          setColor(colors.includes(data.lastColor as Color) ? (data.lastColor as Color) : 'ochre');
          setReady(true);
        })
        .catch(() => report('Could not load display settings.'));
    load();
    function changed(changes: Record<string, unknown>) {
      if (['readingSites', 'lastColor', 'fullExcerpts', 'notePreviews'].some((key) => key in changes)) load();
    }
    browser.storage.onChanged.addListener(changed);
    return () => {
      live = false;
      browser.storage.onChanged.removeListener(changed);
    };
  }, []);
  async function save(changes: Record<string, unknown>) {
    if (!ready) return;
    try {
      await browser.storage.local.set(changes);
      report('Saved');
      return true;
    } catch {
      report('Could not save. Try again.');
      return false;
    }
  }
  async function add() {
    const name = site.trim().toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(name) || name.includes('..') || name.startsWith('.') || name.endsWith('.')) {
      report('Enter a domain such as example.org.');
      return;
    }
    const rule: Rule = { open };
    if (display !== 'default') rule.show = display === 'show';
    if (await save({ readingSites: { ...rules, [name]: rule } })) {
      setSite('');
      setDisplay('default');
      setOpen(false);
    }
  }
  return (
    <section class="reading-sites" aria-label="Reading preferences">
      <div class="rs-line preview-pick">
        <strong>Sidebar preview</strong>
        <div class="rs-options">
          {['Compact', 'Full'].map((name, index) => (
            <button
              key={name}
              disabled={!ready}
              aria-pressed={full === !!index}
              onClick={() => {
                const next = !!index;
                setFull(next);
                void save({ fullExcerpts: next }).then((ok) => {
                  if (!ok) setFull(full);
                });
              }}
            >
              <span class={'rs-sample ' + (index ? 'long' : '')} aria-hidden="true" />
              {name}
            </button>
          ))}
        </div>
      </div>
      <h3>Highlights</h3><div class="pref-group">{automatic}<div class="rs-line">
        <strong>Default color</strong>
        <div class="rs-options">
          {colors.map((name) => (
            <button
              key={name}
              disabled={!ready}
              aria-label={colorName(name)}
              title={colorName(name)}
              aria-pressed={color === name}
              onClick={() => void save({ lastColor: name })}
            >
              <span class={'rs-chip ' + name}>{color === name ? '✓' : ''}</span>
            </button>
          ))}
        </div>
      </div>
      {colorKey}</div><h3>Notes</h3><label class="rs-line">
        <strong>Show note previews</strong>
        <input
          type="checkbox"
          role="switch"
          checked={previews}
          disabled={!ready}
          onChange={(event) => {
            const next = event.currentTarget.checked;
            setPreviews(next);
            void save({ notePreviews: next }).then((ok) => {
              if (!ok) setPreviews(previews);
            });
          }}
        />
      </label>
      <details>
        <summary>
          <ChevronRight size={14} /> Site preferences
        </summary>
        <p>
          Rules apply to one domain. Site exclusions take priority. Chrome may require a click to open the
          panel.
        </p>
        {Object.entries(rules).map(([host, rule]) => (
          <div key={host} class="rs-line">
            <button
              onClick={() => {
                setSite(host);
                setOpen(rule.open);
                setDisplay(rule.show === undefined ? 'default' : rule.show ? 'show' : 'hide');
              }}
            >
              {host}
            </button>
            <small>
              {rule.show === undefined ? 'Default' : rule.show ? 'Show' : 'Hide'}
              {rule.open ? ' · Open panel' : ''}
            </small>
            <button
              aria-label={'Remove ' + host}
              onClick={() => {
                const next = { ...rules };
                delete next[host];
                void save({ readingSites: next });
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <div class="controls">
          <input
            aria-label="Site domain"
            placeholder="example.org"
            spellcheck={false}
            value={site}
            onInput={(e) => setSite(e.currentTarget.value)}
          />
          <select
            aria-label="Highlights on site"
            value={display}
            onChange={(e) => setDisplay(e.currentTarget.value)}
          >
            <option value="default">Use default</option>
            <option value="show">Show highlights</option>
            <option value="hide">Hide highlights</option>
          </select>
          <label>
            <input type="checkbox" checked={open} onChange={() => setOpen(!open)} />
            Open panel on annotated pages
          </label>
          <button disabled={!ready || !site.trim()} onClick={() => void add()}>
            Save site
          </button>
        </div>
      </details>
      {message && <output role="status">{message}</output>}
    </section>
  );
}
