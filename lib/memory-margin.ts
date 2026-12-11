// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';
import { contentId } from './content-id';
import type { Annotation } from './model';
import { validMemory, type MemoryImage } from './memory-data';

// The surrounding page can inspect the shell. Keep the pixels, identifiers
// and attribution out of its DOM, URLs and events, including while hovering.
function marker(shadow: ShadowRoot, image: MemoryImage, edit: () => void) {
  const frame = document.createElement('iframe');
  frame.title = 'Memory image';
  frame.referrerPolicy = 'no-referrer';
  const url = browser.runtime.getURL('/memory.html');
  const origin = browser.runtime.getURL('/').slice(0, -1);
  frame.src = url;
  Object.assign(frame.style, {
    inset: 'auto',
    zIndex: '2147483644',
    width: '30px',
    height: '30px',
    border: 'none',
    background: 'transparent',
  });
  // Some browsers omit pointerleave when crossing a process boundary.
  // A move in the surrounding document is also outside this child frame.
  function leave() {
    size(30);
  }
  function size(value: number) {
    frame.style.width = frame.style.height = value + 'px';
    if (value === 76) window.addEventListener('pointermove', leave, true);
    else window.removeEventListener('pointermove', leave, true);
  }

  const channel = new MessageChannel();
  channel.port1.onmessage = (e) => {
    if (!frame.isConnected || frame.src !== url) return;
    if (e.data === 'ready') channel.port1.postMessage(image);
    if (e.data === 'enter') size(76);
    if (e.data === 'leave') size(30);
    if (e.data === 'edit') edit();
  };
  async function grant() {
    const token = contentId();
    const key = 'memory:' + token;
    await browser.storage.local.set({ [key]: Date.now() + 5000 });
    setTimeout(() => {
      void browser.storage.local.remove(key).catch(() => undefined);
    }, 5000);
    if (frame.src === url && frame.isConnected)
      frame.contentWindow?.postMessage({ kind: 'gari-memory', token }, origin, [channel.port2]);
  }
  frame.addEventListener(
    'load',
    () => {
      void grant().catch(() => frame.remove());
    },
    { once: true },
  );
  shadow.append(frame);
  return {
    frame,
    image,
    remove() {
      window.removeEventListener('pointermove', leave, true);
      channel.port1.close();
      frame.remove();
    },
  };
}
export function memoryMarkers(shadow: ShadowRoot, edit: (id: string) => void) {
  const mounted = new Map<string, ReturnType<typeof marker>>();
  let points: { id: string; range: Range; image: MemoryImage }[] = [];
  let raf = 0;
  function paint() {
    raf = 0;
    const visible = new Set<string>();
    let lastTop = -64;
    const positioned = points
      .map((p) => ({ ...p, rect: p.range.getClientRects()[0] }))
      .filter((p) => p.rect && p.rect.bottom >= -64 && p.rect.top < innerHeight + 64)
      .sort((a, b) => a.rect!.top - b.rect!.top);
    for (const { id, rect, image, range } of positioned) {
      const col =
        range.startContainer.parentElement
          ?.closest('p,li,blockquote,dd,figcaption')
          ?.getBoundingClientRect() ?? rect!;
      const left = col.left >= 40 ? col.left - 38 : Math.min(innerWidth - 36, col.right + 8);
      const top = Math.max(lastTop + 33, rect!.top - 4);
      if (top >= innerHeight + 64) break;
      lastTop = top;
      visible.add(id);
      let m = mounted.get(id);
      if (!m || m.image.data !== image.data || m.image.source !== image.source || !m.frame.isConnected) {
        m?.remove();
        m = marker(shadow, image, () => edit(id));
        mounted.set(id, m);
      }
      m.frame.style.top = Math.round(top) + 'px';
      m.frame.style.left = Math.round(Math.max(2, left)) + 'px';
      if (left > innerWidth - 82 || col.left >= 86) {
        m.frame.style.left = 'auto';
        m.frame.style.right = Math.round(Math.max(6, innerWidth - left - 30)) + 'px';
      } else m.frame.style.right = 'auto';
    }
    for (const [id, m] of mounted)
      if (!visible.has(id)) {
        m.remove();
        mounted.delete(id);
      }
  }
  function schedule() {
    if (points.length && !raf) raf = requestAnimationFrame(paint);
  }
  document.addEventListener('scroll', schedule, { passive: true, capture: true });
  window.addEventListener('resize', schedule);
  const observer = new ResizeObserver(schedule);
  observer.observe(document.documentElement);
  return (rows: Annotation[], ranges: Map<string, Range>, visible: boolean) => {
    points = [];
    if (visible)
      for (const row of rows) {
        const range = ranges.get(row.id);
        if (range && validMemory(row.memory)) points.push({ id: row.id, range, image: row.memory });
      }
    if (raf) cancelAnimationFrame(raf);
    paint();
  };
}
