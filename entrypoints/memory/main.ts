// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';
import { protectFrame } from '../../lib/frame-lock';
import { validMemory } from '../../lib/memory-data';

const unlocked = protectFrame(() => document.body.replaceChildren());
async function authorize(event: MessageEvent) {
  if (window === window.parent || event.source !== window.parent || event.data?.kind !== 'gari-memory')
    return;
  const token = event.data.token;
  const [port] = event.ports;
  if (!port || typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) return;
  const key = 'memory:' + token;
  const expiry = (await browser.storage.local.get(key))[key];
  if (typeof expiry !== 'number' || expiry < Date.now()) return;
  await browser.storage.local.remove(key);
  window.removeEventListener('message', receive);
  port.onmessage = async (event) => {
    const image = event.data;
    if (!validMemory(image) || !(await unlocked())) return;
    const button = document.createElement('button');
    button.title = 'Edit sticker · ' + image.title;
    const img = document.createElement('img');
    img.src = image.data;
    img.alt = image.title;
    button.append(img);
    // Moving a cross-origin frame between pointerdown and click can drop
    // the click. Keep the target still for quick taps and expand on dwell.
    let hover: number | undefined;
    const cancel = () => window.clearTimeout(hover);
    button.onpointerenter = () => {
      cancel();
      hover = window.setTimeout(() => port.postMessage('enter'), 150);
    };
    button.onpointerdown = cancel;
    button.onfocus = () => {
      if (button.matches(':focus-visible')) port.postMessage('enter');
    };
    button.onpointerleave = button.onblur = () => {
      cancel();
      port.postMessage('leave');
    };
    button.onclick = (e) => {
      cancel();
      if (e.isTrusted) port.postMessage('edit');
    };
    document.body.replaceChildren(button);
  };
  port.postMessage('ready');
}
function receive(event: MessageEvent) {
  void authorize(event).catch(() => document.body.replaceChildren());
}
window.addEventListener('message', receive);
