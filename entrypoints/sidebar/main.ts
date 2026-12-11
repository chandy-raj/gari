// SPDX-License-Identifier: AGPL-3.0-or-later
import { h, render } from 'preact';
import { browser } from 'wxt/browser';
import { closePanel } from '../../lib/native-panel';
import { protectFrame } from '../../lib/frame-lock';
import { bindReadingStyle } from '../../lib/reading-style';
import { bindTheme } from '../../lib/theme';
import { defaults, excludes } from '../../lib/site-access';
import { Panel, type View, type AccessIssue } from './Panel';
import './style.css';

const root = document.querySelector('aside')!;
const source = Number(new URLSearchParams(location.search).get('source')) || undefined;
let boundTab: number | undefined;
let ownWindow: number | undefined;
let revision = 0;
let shortcut = 's';
function clear() {
  render(null, root);
  root.replaceChildren();
}
function library(suffix = '') {
  void browser.tabs.create({ url: browser.runtime.getURL('/library.html') + suffix });
}
const unlocked = protectFrame(() => {
  revision++;
  clear();
  render(h('button', { type: 'button', onClick: () => library() }, 'Unlock Gari in Library'), root);
});
async function close() {
  if (boundTab !== undefined)
    await browser.tabs.sendMessage(boundTab, { action: 'panel-dismiss' }).catch(() => undefined);
  if (source) {
    await browser.tabs.update(source, { active: true }).catch(() => undefined);
    window.close();
  } else if (ownWindow !== undefined) await closePanel(ownWindow).catch(() => window.close());
}

// The browser can withhold the URL as well as the content script. Never
// request wider access just to classify a tab or show the library.
async function explain(id: number): Promise<AccessIssue> {
  const tab = await browser.tabs.get(id).catch(() => undefined);
  if (!tab) return 'closed';
  const prefs = await browser.storage.local.get(['excludedSites', 'trustedSites', 'privateWindows']);
  if (tab.incognito && prefs.privateWindows !== true) return 'private';
  if (!tab.url) return 'permission';
  const url = new URL(tab.url);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    ['chromewebstore.google.com', 'addons.mozilla.org'].includes(host) ||
    (host === 'chrome.google.com' && url.pathname.startsWith('/webstore'))
  )
    return 'restricted';
  if (
    excludes(host, Array.isArray(prefs.excludedSites) ? prefs.excludedSites : []) ||
    (excludes(host, defaults) && !(Array.isArray(prefs.trustedSites) && prefs.trustedSites.includes(host)))
  )
    return 'excluded';
  const matches =
    browser.runtime.getManifest().content_scripts?.flatMap((script) => script.matches || []) || [];
  if (
    matches.length &&
    !matches.some(
      (rule) =>
        rule.startsWith(url.protocol + '//*') || rule.startsWith(url.origin + '/') || rule === '<all_urls>',
    )
  )
    return 'unsupported';
  return 'stale';
}
function show(tabId: number, view?: View, issue?: AccessIssue) {
  const send = async (action: string, id?: string, color?: string) => {
    if (boundTab !== tabId) throw Error('Return to the original page.');
    return browser.tabs.sendMessage(tabId, { action, id, color, fromPanel: true });
  };
  render(
    h(Panel, {
      key: tabId + '|' + (view?.url || issue),
      view,
      issue,
      send,
      library,
      back: source ? () => void close() : undefined,
      reload: () => void load(),
      refresh: () => void browser.tabs.reload(tabId).catch(() => void load()),
    }),
    root,
  );
}
async function load() {
  const ticket = ++revision;
  const [id, active] = await Promise.all([
    source ??
      browser.tabs
        .query({ active: true, currentWindow: true })
        .then((list) => list[0]?.id)
        .catch(() => undefined),
    unlocked(),
  ]);
  if (ticket !== revision || !active) return;
  if (boundTab !== id) {
    clear();
    boundTab = id;
  }
  if (!id) {
    show(0, undefined, 'closed');
    return;
  }
  const view: (View & { blocked?: 'private' | 'excluded' }) | undefined = await browser.tabs
    .sendMessage(id, { action: 'panel-data', consumer: source ? 'fallback' : 'native' })
    .catch(() => undefined);
  if (ticket !== revision) return;
  const issue = view?.url
    ? undefined
    : (view?.blocked ?? (await explain(id).catch(() => 'permission' as const)));
  if (ticket !== revision || !(await unlocked()) || ticket !== revision) return;
  show(id, view?.url ? view : undefined, issue);
}
if (window.top === window) {
  bindTheme();
  bindReadingStyle();
  function bind(value: unknown) {
    shortcut = (value as { s?: string })?.s || 's';
  }
  void browser.storage.local.get('shortcuts').then((values) => bind(values.shortcuts));
  void browser.windows
    .getCurrent()
    .then((w) => {
      ownWindow = w.id;
    })
    .catch(() => undefined);
  browser.runtime.onMessage.addListener((message, sender) => {
    if (message?.kind !== 'panel-update' || !sender.tab?.id || sender.tab.id !== boundTab) return false;
    if (message.close) void close();
    else void load();
    return false;
  });
  browser.tabs.onActivated.addListener(({ windowId, tabId }) => {
    if (source || windowId !== ownWindow || boundTab === tabId) return;
    boundTab = undefined;
    clear();
    void load();
  });
  browser.tabs.onUpdated.addListener((id, change) => {
    if (id !== boundTab) return;
    if (change.status === 'loading') {
      revision++;
      clear();
    }
    if (change.status === 'complete') void load();
  });
  browser.tabs.onRemoved.addListener((id) => {
    if (id !== boundTab) return;
    revision++;
    clear();
    boundTab = undefined;
    void load();
  });
  browser.storage.onChanged.addListener((changes) => {
    if (changes.shortcuts) bind(changes.shortcuts.newValue);
    if (changes.gariLocked?.newValue === false) void load();
  });
  document.addEventListener('keydown', (event) => {
    if (!event.isTrusted || event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape' || (event.altKey && event.code === 'Key' + shortcut.toUpperCase())) {
      event.preventDefault();
      void close();
    }
  });
  void load();
}
