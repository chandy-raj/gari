// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';
import { getSetting, setSetting, deleteSetting, onVaultLock } from './db';
import { safeStyle } from './custom-css';

const key = 'reading-style';
const extension = () => location.protocol.endsWith('-extension:');
export function bindReadingStyle(onChange?: (text: string) => void) {
  const sheet = document.createElement('style');
  // Editor subscriptions only mirror the CSS. The library owns its sheet across settings navigation.
  if (!onChange) document.head.append(sheet);
  let generation = 0;
  const clear = () => {
    generation++;
    sheet.textContent = '';
  };
  async function refresh() {
    const ticket = ++generation;
    try {
      const text = safeStyle((await getSetting<string>(key)) || '');
      if (ticket !== generation) return;
      sheet.textContent = text;
      onChange?.(text);
    } catch {
      if (ticket === generation) clear();
    }
  }
  const update = () => void refresh();
  const changed = (values: Record<string, unknown>, area: string) => {
    if (area === 'local' && values.readingStyleRevision) update();
  };
  const off = onVaultLock((locked) => (locked ? clear() : update()));
  if (extension()) browser.storage.onChanged.addListener(changed);
  window.addEventListener('gari:reading-style', update);
  update();
  return () => {
    clear();
    sheet.remove();
    off();
    if (extension()) browser.storage.onChanged.removeListener(changed);
    window.removeEventListener('gari:reading-style', update);
  };
}
export async function saveReadingStyle(input: string) {
  const css = safeStyle(input);
  if (css) await setSetting(key, css);
  else await deleteSetting(key);
  window.dispatchEvent(new Event('gari:reading-style'));
  if (extension()) await browser.storage.local.set({ readingStyleRevision: crypto.randomUUID() });
}
