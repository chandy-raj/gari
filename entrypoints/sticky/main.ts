// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';
import { protectFrame } from '../../lib/frame-lock';
import { markdown } from '../../lib/markdown';
import { bindTheme } from '../../lib/theme';
import './style.css';

const main = document.querySelector('main')!;
const note = document.querySelector('textarea')!;
const color = document.querySelector('select')!;
const preview = document.querySelector('article')!;
const status = document.querySelector('output')!;
const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!;
const dot = button('restore');
let active: MessagePort | undefined;
const unlocked = protectFrame(() => {
  active?.close();
  active = undefined;
  main.hidden = dot.hidden = true;
  note.value = status.value = '';
  preview.replaceChildren();
});

function handleDrag(port: MessagePort, resize: boolean) {
  const control = button(resize ? 'resize' : 'move');
  let point: { x: number; y: number; pointerId: number } | undefined;
  const send = (kind: string, dx = 0, dy = 0) => port.postMessage({ kind, dx, dy, resize });
  control.onpointerdown = (event) => {
    if (!event.isTrusted || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    control.setPointerCapture(event.pointerId);
    point = { x: event.screenX, y: event.screenY, pointerId: event.pointerId };
    send('start');
  };
  control.onpointermove = (event) => {
    if (point && event.isTrusted && event.pointerId === point.pointerId)
      send('move', event.screenX - point.x, event.screenY - point.y);
  };
  control.onpointerup = control.onpointercancel = (event) => {
    if (!point || !event.isTrusted || event.pointerId !== point.pointerId) return;
    send('end', event.screenX - point.x, event.screenY - point.y);
    point = undefined;
  };
  control.onkeydown = (event) => {
    if (!event.isTrusted || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 10;
    send('start');
    send(
      'end',
      event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0,
      event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0,
    );
  };
}
async function authorize(event: MessageEvent) {
  if (
    active ||
    window.parent === window ||
    event.source !== window.parent ||
    event.data?.kind !== 'gari-sticky'
  )
    return;
  const token = event.data.token;
  const [port] = event.ports;
  if (!port || typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) return;
  const key = 'sticky:' + token;
  const grant = (await browser.storage.local.get(key))[key];
  if (typeof grant !== 'number' || grant < Date.now()) return;
  await browser.storage.local.remove(key);
  if (!(await unlocked()) || active) return;
  active = port;
  window.removeEventListener('message', receive);
  bindTheme();
  let revision = 0;
  let dirty = false;
  let view = 0;
  function click(id: string, fn: () => void) {
    button(id).onclick = (event) => {
      if (event.isTrusted && active === port) fn();
    };
  }
  click('min', () => port.postMessage({ kind: 'toggle' }));
  click('restore', () => port.postMessage({ kind: 'toggle' }));
  click('pin', () => port.postMessage({ kind: 'pin' }));
  click('delete', () => port.postMessage({ kind: 'remove' }));
  click('preview', () => {
    preview.hidden = !preview.hidden;
    note.hidden = !preview.hidden;
    button('preview').textContent = preview.hidden ? 'Preview' : 'Edit';
    if (preview.hidden) note.focus();
    else preview.innerHTML = markdown(note.value);
  });
  color.onchange = (event) => {
    if (event.isTrusted) port.postMessage({ kind: 'color', color: color.value });
  };
  let pending: number | undefined;
  function recovery(show: boolean) {
    button('copy').hidden = button('retry').hidden = !show;
    button('preview').hidden = button('pin').hidden = show;
  }
  const save = () => {
    dirty = true;
    recovery(false);
    status.value = 'Saving…';
    clearTimeout(pending);
    pending = window.setTimeout(() => {
      if (!dirty || active !== port) return;
      status.value = 'Unsaved';
      recovery(true);
    }, 4000);
    port.postMessage({ kind: 'note', note: note.value, revision: ++revision });
  };
  note.oninput = (event) => {
    if (event.isTrusted && active === port) save();
  };
  click('retry', save);
  click('copy', () => {
    // Clipboard access may be restricted inside an embedded frame.
    preview.hidden = true;
    button('preview').textContent = 'Preview';
    note.hidden = false;
    note.focus();
    note.select();
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(note.value).then(() => {
        if (active === port && dirty) status.value = 'Copied';
      }).catch(() => { if (active === port && dirty) status.value = '⌘/Ctrl+C'; });
    } else status.value = '⌘/Ctrl+C';
  });
  handleDrag(port, false);
  handleDrag(port, true);
  port.onmessage = async (event) => {
    const data = event.data;
    if (active !== port) return;
    if (data.kind === 'saved' || data.kind === 'failed') {
      if (data.revision === revision) {
        clearTimeout(pending);
        dirty = data.kind === 'failed';
        recovery(dirty);
        status.value = dirty ? 'Unsaved' : 'Saved';
      }
      return;
    }
    if (data.kind !== 'show') return;
    const current = ++view;
    if (!(await unlocked()) || active !== port || current !== view) return;
    main.hidden = data.minimized;
    dot.hidden = !data.minimized;
    main.className = dot.className = color.value = data.color;
    const pin = button('pin');
    pin.ariaLabel = pin.title = data.pinned ? 'Pin to page' : 'Pin to paragraph';
    pin.textContent = data.pinned ? 'Unpin' : 'Pin';
    if (!dirty && note.value !== data.note) {
      note.value = data.note;
      if (!preview.hidden) preview.innerHTML = markdown(note.value);
    }
    if (data.focus && !main.hidden) note.focus();
  };
  port.postMessage({ kind: 'ready' });
}
function receive(event: MessageEvent) {
  void authorize(event).catch(() => undefined);
}
window.addEventListener('message', receive);
