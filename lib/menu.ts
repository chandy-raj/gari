// SPDX-License-Identifier: AGPL-3.0-or-later
import {allowedSiteFor} from './site-access';
import {isVaultLocked} from './db';
import {saveMenuImage} from './image-menu';
import {PRODUCT_NAME} from './brand';
import { browser } from "wxt/browser";
import {colorName} from './palette';
import {markNames} from './marks';
import { colors } from "./model";

const hotkeys = {
  highlight: ["Highlight", "h"],
  note: ["Highlight + Sticky Note", "n"],
  sticky: ["Sticky", "t"],
  memory: ["Stickers", "i"],
  save: ["Save page", "b"],
  later: ["Read later", "l"],
  sidebar: ["Open panel", "s"],
} as const;

type Shortcut = keyof typeof hotkeys;

function shortcut(id: Shortcut, settings: unknown) {
  const [label, fallback] = hotkeys[id];
  const key = (settings as Record<string, unknown> | undefined)?.[fallback];
  const letter =
    typeof key === "string" && /^[a-z]$/.test(key) ? key : fallback;
  return label + " · Alt+" + letter.toUpperCase();
}

async function search(query: string, web: boolean) {
  if (!query.trim()) return;
  await browser.tabs.create({
    url:
      browser.runtime.getURL("/library.html") +
      "?q=" +
      encodeURIComponent(query),
  });
  if (!web) return;
  if (browser.search?.query) {
    await browser.search.query({ text: query, disposition: "NEW_TAB" });
    return;
  }
  const firefox = browser.search as unknown as
    { search?: (input: { query: string }) => Promise<void> } | undefined;
  if (firefox?.search) await firefox.search({ query });
  else throw new Error("Default search unavailable.");
}

export function menus() {
  const api = browser.contextMenus;
  if (!api) return;
  browser.runtime.onInstalled.addListener(async () => {
    await api.removeAll();
    const { shortcuts } = await browser.storage.local.get("shortcuts");
    const root = "gari";
    api.create({ id: root, title: PRODUCT_NAME, contexts: ["all"] });
    const add = (
      id: string,
      title: string,
      context: "page" | "selection" | "link" | "image" | "all",
      parentId = root,
    ) => {
      api.create({ id, title, contexts: [context], parentId });
    };
    add("bookmark", "Save Bookmark", "page");
    add("sidebar", "Annotate Article", "page");
    api.create({ id: "pdf", title: "Annotate PDF", contexts: ["page", "link"], parentId: root });
    add("capture", "Annotate Screenshot", "page");
    add("later", "Read Later", "page");
    add("sticky-page", "Sticky note", "page");
    add("highlight", shortcut("highlight", shortcuts), "selection");
    add("colors", "Color", "selection");
    for (const color of colors) add(color, colorName(color), "selection", "colors");
    add("note", shortcut("note", shortcuts), "selection");
    api.create({ id:"sticky", title:shortcut("sticky",shortcuts), contexts:["selection"], parentId:root });
    add("memory", shortcut("memory", shortcuts), "selection");
    add("dictionary", "Dictionary", "selection");
    add("google", "Google Search", "selection");
    add("anki", "Add to Anki", "selection");
    add("mark", "Mark", "selection");
    for(const name of markNames)add("mark-"+name,name,"selection","mark");
    add("theme","Theme","page");
    for(const option of ["Dark","Light","System"])add("theme-"+option,option,"page","theme");
    if(!browser.runtime.getManifest().version_name?.endsWith(" pilot"))add("readwise", "Send to Readwise", "selection");
    add("search", "Search "+PRODUCT_NAME, "selection");
    if (browser.search) add("web", "Search "+PRODUCT_NAME+" + web", "selection");
    if(!browser.runtime.getManifest().version_name?.endsWith(" pilot"))add("reader", "Save to Reader", "page");
    add("link", "Save link", "link");
    add("linkLater", "Read later", "link");
    add("image", "Save image", "image");
    for (const [id, title] of [
      ["edit", "Note"],
      ["change", "Change color"],
      ["remove", "Remove"],
    ] as const)
      api.create({
        id,
        title,
        parentId: root,
        contexts: ["all"],
        visible: false,
      });
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.shortcuts) return;
    for (const id of ["highlight", "note", "sticky", "memory"] as const)
      void api.update(id, { title: shortcut(id, changes.shortcuts.newValue) }).catch(() => undefined);
  });
  api.onClicked.addListener(async (info, tab) => {
    const action = String(info.menuItemId);
    if (!tab?.id) return;
    try {
      if (action === 'pdf') {
        if (tab.incognito || await isVaultLocked()) throw Error('Open your PDF in the unlocked Gari library.');
        let location = browser.runtime.getURL('/library.html') + '?open=pdf';
        const target = URL.canParse(info.linkUrl || info.pageUrl || '') ? new URL(info.linkUrl || info.pageUrl!) : undefined;
        const session = browser.storage.session;
        let key: string | undefined;
        if (target && session && target.protocol === 'https:' && /\.pdf$/i.test(target.pathname) &&
            !target.username && !target.password && !target.search &&
            await allowedSiteFor(target.hostname, false) &&
            await browser.permissions.contains({origins: [target.origin + '/*']})) {
          key = 'pdf-open-' + crypto.randomUUID();
          target.hash = '';
          await session.set({[key]: {url: target.href, expires: Date.now() + 30000}});
          location += '&request=' + key;
        }
        try {
          await browser.tabs.create({url: location});
        } catch (error) {
          if (key) await session?.remove(key);
          throw error;
        }
        return;
      }
      if (action === 'image') {
        const result=await saveMenuImage(tab.id,tab.windowId,info);
        if (!result) throw Error('Gari is unavailable on this page.');
        return;
      }
      if (action.startsWith("theme-")){
        await browser.storage.local.set({theme:action.slice(6).toLowerCase()});
        return;
      }
      if (action === "search"  || action === "web") {
        await search(info.selectionText || "", action === "web");
        return;
      }
      const reply = await browser.tabs.sendMessage(tab.id, {
        action,
        text: info.selectionText,
        link: info.linkUrl,
        image: info.srcUrl,
      });
      if (reply?.ok !== true) throw Error('Gari is unavailable on this page.');
    } catch {
      await browser.action?.setBadgeText({ tabId: tab.id, text: "!" });
      await browser.action?.setTitle({
        tabId: tab.id,
        title: PRODUCT_NAME+" · Action unavailable",
      });
    }
  });
}
