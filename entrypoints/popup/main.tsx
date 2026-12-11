// SPDX-License-Identifier: AGPL-3.0-or-later
import {VaultGate} from '../../lib/AppLock';
import {ThemePicker} from '../../lib/ThemePicker';
import {PRODUCT_NAME} from '../../lib/brand';
import {bindTheme} from '../../lib/theme';
bindTheme();
import { render } from "preact";
import { Search, Settings } from "lucide-preact";
import { useState, useEffect, useMemo } from "preact/hooks";
import { browser } from "wxt/browser";
import { db, setSetting } from "../../lib/db";
import { makeIndex, type Annotation } from "../../lib/model";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/nunito";
import "../library/style.css";
import "./popup.css";

function Popup() {
  const pilot = browser.runtime.getManifest().version_name?.endsWith(" pilot");
  const [tab, setTab] = useState<number>();
  const [rows, setRows] = useState<Annotation[]>([]);
  const [all, setAll] = useState<Annotation[]>([]);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [kindle, setKindle] = useState(false);
  const [ready, setReady] = useState(false);
  const [limit, setLimit] = useState(30);
  const find = useMemo(() => makeIndex(all), [all]);
  const results = useMemo(
    () => (query.trim() ? find(query) : rows),
    [query, find, rows],
  );
  function refresh() {
    void db.annotations
      .toArray()
      .then((data) => {
        setAll(data);
        setReady(true);
      })
      .catch(() => setStatus("Search unavailable. Reopen the popup."));
  }
  function load(id: number) {
    void browser.tabs
      .sendMessage(id, { action: "info" })
      .then((info) => {
        if (!info) throw Error("Page unavailable");
        setRows(info.rows);
        setKindle(info.kindle);
      })
      .catch(() => setStatus("Open a web page to annotate."));
  }
  useEffect(() => {
    refresh();
    if (!browser.tabs?.query) return;
    void browser.tabs
      .query({ currentWindow: true, active: true })
      .then(([active]) => {
        const id =
          Number(new URLSearchParams(location.search).get("tab")) || active?.id;
        if (id) {
          setTab(id);
          load(id);
        }
      })
      .catch(() => setStatus("Open a web page to annotate."));
  }, []);
  function open(hash = "") {
    void browser.tabs.create({
      url: browser.runtime.getURL("/library.html") + hash,
    });
  }
  async function send(action: string, id?: string) {
    if (!tab) return;
    try {
      const reply = await browser.tabs.sendMessage(tab, { action, id });
      if (!reply?.ok) throw Error(reply?.error || "Page unavailable.");
      if (action === "kindle") {
        await setSetting('pendingKindle',reply.html);
        open("?kindle=" + tab);
      }
      if (action === "save" || action === "later") {
        load(tab);
        refresh();
        setStatus("Saved");
      } else window.close();
    } catch (error) {
      setStatus(String(error));
    }
  }
  return (
    <main>
      <header>
        <h1 class="brand">
          <img class="quill" alt="" src="./quill.svg"/>{PRODUCT_NAME}
        </h1>
        <button onClick={() => open()}>Library</button><button title="Settings" aria-label="Settings" onClick={()=>open("#settings")}><Settings/></button>
      </header>
      <label class="search">
        <Search aria-hidden="true" />
        <input
          type="search"
          aria-label="Search"
          placeholder="Search"
          autoComplete="off"
          spellcheck={false}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setLimit(30);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && query.trim())
              open("?q=" + encodeURIComponent(query));
          }}
        />
      </label>
      <div class="controls">
        <button onClick={() => send("highlight")}>Highlight</button>
        <button onClick={() => send("note")}>Note</button>
        <button onClick={() => send("sidebar")}>Open panel</button>
      </div>
      <div class="controls">
        <button onClick={() => send("save")}>Save page</button>
        <button onClick={() => send("later")}>Read later</button>
      </div>
      <details>
        <summary>Page</summary>
        <div class="controls">
          <ThemePicker/>
          {!pilot && <button onClick={() => send("reader")}>Save to Reader</button>}
          {!pilot && (
            <button onClick={() => send("capture")}>Screenshot</button>
          )}
          {kindle && <button onClick={() => send("kindle")}>Kindle</button>}
          {!pilot && <button onClick={() => open("#account")}>Account</button>}
        </div>
      </details>
      <output role="status">{status||(rows.length?rows.length+" saved on this page":"")}</output>
      {query.trim() && !results.length && (
        <p role="status">{ready ? "No matches" : "Searching…"}</p>
      )}
      {results.slice(0, limit).map((row) => (
        <article key={row.id} class={row.color}>
          <button
            onClick={() =>
              query
                ? open("?q=" + encodeURIComponent(query))
                : send("jump", row.id)
            }
          >
            {row.anchor ? (
              <mark class={row.color}>{row.anchor.quote.exact}</mark>
            ) : (
              row.title
            )}
          </button>
          {row.note && <p>{row.note}</p>}
          <div>{row.tags.join(", ")}</div>
          <div>{row.collections?.join(", ") || row.collection}</div>
        </article>
      ))}
      {results.length > limit && (
        <button onClick={() => setLimit(limit + 30)}>More</button>
      )}
    </main>
  );
}
render(<VaultGate><Popup /></VaultGate>, document.getElementById("app")!);
