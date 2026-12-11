// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';

// Call open synchronously in the user gesture path, before any storage work.
type SideApis = {
  sidePanel?: {
    open: (options: { windowId: number }) => Promise<void>;
    close?: (options: { windowId: number }) => Promise<void>;
  };
  sidebarAction?: { open: () => Promise<void>; close: () => Promise<void> };
};
const apis = browser as unknown as SideApis;
export async function openPanel(tabId: number, windowId: number) {
  try {
    if (apis.sidePanel?.open) {
      await apis.sidePanel.open({ windowId });
      return;
    }
    if (apis.sidebarAction?.open) {
      await apis.sidebarAction.open();
      return;
    }
  } catch {
    /* Unsupported host or activation lost across processes. Keep the article intact. */
  }
  const url = browser.runtime.getURL('/sidebar.html') + '?source=' + tabId;
  const existing = (await browser.tabs.query({ windowId })).find((t) => t.url === url);
  if (existing?.id) await browser.tabs.update(existing.id, { active: true });
  else await browser.tabs.create({ windowId, url, openerTabId: tabId });
}
export async function closePanel(windowId: number) {
  if (apis.sidePanel?.close) await apis.sidePanel.close({ windowId });
  else if (apis.sidebarAction?.close) await apis.sidebarAction.close();
  else window.close();
}
