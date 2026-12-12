// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';
import { contentId } from '../../lib/content-id';
import { capture, restore, type Anchor } from '../../lib/anchor';
import { colors, pageUrl, type Annotation } from '../../lib/model';
import { request } from '../../lib/messages';
import { extractSnapshot } from '../../lib/privacy';

type Layout = NonNullable<Annotation['sticky']>;
type Point = { x: number; y: number };
type Shell = {
  frame: HTMLIFrameElement;
  port?: MessagePort;
  ready: boolean;
  drag?: { start: Layout; point: Point };
  focus: boolean;
};
type Hooks = {
  rows: () => Annotation[];
  refresh: () => Promise<void>;
  sidebar: () => void;
  report: (text: string) => void;
  fail: (error: unknown) => void;
};
const block = 'p, li, blockquote, pre, td, h1, h2, h3, h4, h5, h6, figcaption';
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
function at(range: Range) {
  const node = range.startContainer;
  const el = node instanceof Element ? node : node.parentElement;
  const box = (el?.closest(block) || el)?.getBoundingClientRect() || range.getBoundingClientRect();
  return { x: box.left + scrollX, y: box.top + scrollY, right: box.right + scrollX };
}
function position(layout: Layout, range?: Range | null) {
  const target = range ? at(range) : undefined;
  const x = target ? target.x + (layout.offsetX || 0) : layout.x;
  const y = target ? target.y + (layout.offsetY || 0) : layout.y;
  const width = layout.minimized ? 44 : Math.min(layout.width, Math.max(44, innerWidth - 16));
  const height = layout.minimized ? 44 : layout.height;
  return {
    x: Math.round(clamp(x, 4, document.documentElement.clientWidth - width - 4)),
    y: Math.max(4, Math.round(y)),
    width,
    height,
  };
}
function pin(layout: Layout, range: Range) {
  const paragraph = capture(document.body, range);
  const target = at(range);
  const x = clamp(target.right + 12, 8, innerWidth - layout.width - 12);
  return { ...layout, paragraph, offsetX: x - target.x, offsetY: 0, x, y: target.y };
}
function paragraphRange(anchor: Anchor) {
  try {
    return restore(document.body, anchor);
  } catch {
    return null;
  }
}
function allowed() {
  const manifest = browser.runtime.getManifest();
  const entries = manifest.web_accessible_resources || [];
  return entries.some((entry) => {
    if (typeof entry === 'string') return entry === 'sticky.html' || entry === '/sticky.html';
    if (!entry.resources?.some(name=>name==='sticky.html'||name==='/sticky.html')) return false;
    return entry.matches?.some(
      (pattern) =>
        pattern === '<all_urls>' ||
        pattern === location.protocol + '//*/*' ||
        pattern === location.origin + '/*',
    );
  });
}

export function stickyFrames(root: ShadowRoot, hooks: Hooks) {
  const shells = new Map<string, Shell>();
  const enabled = allowed();
  const src = new URL('sticky.html', browser.runtime.getURL('/')).href;
  const origin = browser.runtime.getURL('/').slice(0, -1);
  let editing: string | undefined;
  let picking: string | undefined;
  const find = (id: string) =>
    hooks.rows().find((item) => item.id === id && item.sticky && item.url === pageUrl(location.href));
  const pending = new Map<string, Promise<void>>();
  // Serialize text, color and placement so slow writes cannot replace a newer edit.
  function enqueue(id: string, write: () => Promise<void>, onError = hooks.fail) {
    const previous = pending.get(id) || Promise.resolve();
    const task = previous
      .then(async () => {
        if (find(id)) await write();
      })
      .catch(onError)
      .finally(() => {
        if (pending.get(id) === task) pending.delete(id);
      });
    pending.set(id, task);
  }
  function store(row: Annotation) {
    const message = {
      kind: 'sticky-layout' as const,
      id: row.id,
      layout: { ...row.sticky! },
      orphaned: !!row.orphaned,
    };
    enqueue(row.id, async () => {
      await request(message);
    });
  }
  function draw(shell: Shell, layout: Layout, range?: Range | null) {
    const box = position(layout, range);
    Object.assign(shell.frame.style, {
      left: box.x + 'px',
      top: box.y + 'px',
      width: box.width + 'px',
      height: box.height + 'px',
    });
  }
  function sendView(shell: Shell, row: Annotation) {
    if (!shell.ready) return;
    shell.port?.postMessage({
      kind: 'show',
      note: row.note,
      color: row.color,
      pinned: !!row.sticky!.paragraph,
      minimized: row.sticky!.minimized,
      focus: shell.focus,
    });
    shell.focus = false;
  }
  function unpin(id: string) {
    const row = find(id);
    if (!row?.sticky) return;
    const s = row.sticky;
    const point = row.orphaned
      ? { x: Math.max(8, innerWidth - s.width - 24), y: scrollY + 80 }
      : position(s, s.paragraph ? paragraphRange(s.paragraph) : null);
    row.sticky = {
      ...s,
      minimized: row.orphaned ? false : s.minimized,
      x: point.x,
      y: point.y,
      paragraph: undefined,
      offsetX: undefined,
      offsetY: undefined,
    };
    row.orphaned = false;
    store(row);
    render();
    hooks.sidebar();
  }
  function choose(id: string) {
    picking = id;
    hooks.report('Choose a paragraph · Escape cancels');
  }
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.isTrusted && event.key === 'Escape' && picking) {
        picking = undefined;
        hooks.report('');
      }
    },
    true,
  );
  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !picking || !(event.target instanceof Element)) return;
      const paragraph = event.target.closest(block);
      if (
        !paragraph ||
        !paragraph.textContent?.trim() ||
        paragraph.closest('form,[contenteditable],button,textarea,select,[hidden]')
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const row = find(picking);
      picking = undefined;
      hooks.report('');
      if (!row?.sticky) return;
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      try {
        row.sticky = pin(row.sticky, range);
        row.orphaned = false;
        store(row);
        render();
        hooks.sidebar();
      } catch {
        hooks.report('Choose a readable paragraph.');
      }
    },
    true,
  );
  function move(
    shell: Shell,
    row: Annotation,
    data: { kind: string; dx: number; dy: number; resize?: boolean },
  ) {
    const layout = row.sticky!;
    const range = layout.paragraph ? paragraphRange(layout.paragraph) : null;
    if (data.kind === 'start') {
      shell.drag = { start: { ...layout }, point: position(layout, range) };
      return;
    }
    const gesture = shell.drag;
    if (!gesture || !Number.isFinite(data.dx) || !Number.isFinite(data.dy)) return;
    const { start, point } = gesture;
    if (data.resize) {
      layout.width = Math.round(clamp(start.width + data.dx, 248, Math.min(720, innerWidth - point.x - 8)));
      layout.height = Math.round(clamp(start.height + data.dy, 172, 900));
    } else {
      layout.x = Math.round(clamp(point.x + data.dx, 4, innerWidth - layout.width - 4));
      layout.y = Math.max(4, Math.round(point.y + data.dy));
      if (range) {
        const target = at(range);
        layout.offsetX = layout.x - target.x;
        layout.offsetY = layout.y - target.y;
      }
    }
    draw(shell, layout, range);
    if (data.kind === 'end') {
      shell.drag = undefined;
      store(row);
    }
  }
  async function connect(id: string, shell: Shell) {
    const target = shell.frame.contentWindow;
    if (!target || shell.frame.src !== src || shells.get(id) !== shell || !find(id)) return;
    shell.port?.close();
    shell.ready = false;
    const channel = new MessageChannel();
    const port = (shell.port = channel.port1);
    port.onmessage = (event) => {
      if (shells.get(id) !== shell || port !== shell.port) return;
      const row = find(id);
      if (!row?.sticky) return;
      const data = event.data;
      if (data.kind === 'ready') {
        shell.ready = true;
        sendView(shell, row);
        return;
      }
      if (!shell.ready) return;
      if (data.kind === 'note' && typeof data.note === 'string') {
        row.note = data.note;
        enqueue(
          id,
          async () => {
            if (row.note !== data.note) return;
            await request({ kind: 'edit', id, changes: { note: data.note } });
            port.postMessage({ kind: 'saved', revision: data.revision });
            if (row.note === data.note) hooks.sidebar();
          },
          (error) => {
            port.postMessage({ kind: 'failed', revision: data.revision });
            hooks.fail(/context invalidated/i.test(String(error)) ? error : Error('Could not save the sticky note.'));
          },
        );
      } else if (data.kind === 'color' && colors.includes(data.color)) {
        row.color = data.color;
        sendView(shell, row);
        enqueue(id, async () => {
          await request({ kind: 'edit', id, changes: { color: data.color } });
          hooks.sidebar();
        });
      } else if (data.kind === 'toggle') {
        row.sticky.minimized = !row.sticky.minimized;
        store(row);
        render();
      } else if (data.kind === 'remove') {
        enqueue(id, async () => {
          await request({ kind: 'remove', id });
          await hooks.refresh();
        });
      } else if (data.kind === 'pin') {
        if (row.sticky.paragraph) unpin(id);
        else choose(id);
      } else if (['start', 'move', 'end'].includes(data.kind)) move(shell, row, data);
    };
    const token = contentId();
    const grant = 'sticky:' + token;
    await browser.storage.local.set({ [grant]: Date.now() + 5000 });
    window.setTimeout(() => {
      void browser.storage.local.remove(grant);
    }, 5000);
    if (shells.get(id) !== shell || !find(id) || shell.port !== port || shell.frame.src !== src) return;
    target.postMessage({ kind: 'gari-sticky', token }, origin, [channel.port2]);
  }
  function create(row: Annotation) {
    const frame = document.createElement('iframe');
    frame.className = 'sticky';
    frame.title = 'Sticky note';
    frame.referrerPolicy = 'no-referrer';
    const shell: Shell = { frame, ready: false, focus: editing === row.id };
    shells.set(row.id, shell);
    frame.addEventListener('load', () => void connect(row.id, shell).catch(hooks.fail));
    frame.src = src;
    root.append(frame);
    return shell;
  }
  function render() {
    if (!enabled) return;
    const active = new Set<string>();
    let locationsChanged = false;
    for (const row of hooks.rows()) {
      const layout = row.sticky;
      if (!layout || row.url !== pageUrl(location.href)) continue;
      const range = layout.paragraph ? paragraphRange(layout.paragraph) : null;
      const orphaned = !!layout.paragraph && !range;
      if (!!row.orphaned !== orphaned) {
        row.orphaned = orphaned;
        store(row);
        locationsChanged = true;
      }
      if (orphaned) continue;
      active.add(row.id);
      const shell = shells.get(row.id) || create(row);
      if (!shell.drag) draw(shell, layout, range);
      sendView(shell, row);
    }
    for (const [id, shell] of shells) {
      if (active.has(id)) continue;
      shell.port?.close();
      shell.frame.remove();
      shells.delete(id);
    }
    if (picking && !find(picking)) picking = undefined;
    if (locationsChanged) hooks.sidebar();
  }
  async function add(selection?: Range, point?: {x:number;y:number}) {
    if (!enabled) throw Error('Stickies are unavailable on this page.');
    const width = 292,
      height = 224;
    const count = shells.size % 5;
    const start: Layout = {
      x: point ? Math.max(scrollX + 8, Math.min(point.x, scrollX + innerWidth - width - 8)) : Math.max(8, innerWidth - width - 48 - 24 * count),
      y: point ? Math.max(scrollY + 8, Math.min(point.y, scrollY + innerHeight - height - 8)) : scrollY + 80 + 24 * count,
      width,
      height,
      minimized: false,
    };
    const sticky = selection ? pin(start, selection) : start;
    const row: Annotation = {
      id: contentId(),
      url: pageUrl(location.href),
      title: document.title,
      note: '',
      tags: [],
      created: new Date().toISOString(),
      color: 'ochre',
      sticky,
      pin: Math.min(0.95, sticky.y / Math.max(1, document.documentElement.scrollHeight)),
      snapshot: extractSnapshot(document),
    };
    await request({ kind: 'add', row });
    editing = row.id;
    try {
      await hooks.refresh();
    } finally {
      editing = undefined;
    }
  }
  window.addEventListener('resize', render);
  window.visualViewport?.addEventListener('resize', render);
  if (document.body)
    new ResizeObserver(() => {
      if (shells.size) render();
    }).observe(document.body);
  return { add, render, unpin, enabled };
}
