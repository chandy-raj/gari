// SPDX-License-Identifier: AGPL-3.0-or-later
import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import { db, getSetting, setSetting, deleteSetting } from './db';
import type { Annotation } from './model';

const digestKey = 'watch:digest';
const keptKey = 'watch:kept';
const maximum = 2 * 1024 * 1024;
export function watchPermission(raw: string) {
  try {
    const url = new URL(raw);
    if (
      url.protocol !== 'https:' ||
      url.search ||
      url.port ||
      url.hash ||
      url.username ||
      url.password ||
      !url.hostname.includes('.') ||
      !/^[a-z0-9.-]+$/.test(url.hostname) ||
      /^(?:[\d.]+)$|\.$|\.(?:localhost|local|home|internal|invalid|test|lan|onion)$|(?:^|\.)(?:readwise\.io|api\.github\.com)$/i.test(
        url.hostname,
      )
    )
      return;
    return url.origin + '/*';
  } catch {
    return;
  }
}

const skip = new Set([
  'input',
  'textarea',
  'form',
  'button',
  'select',
  'script',
  'template',
  'noscript',
  'style',
  'iframe',
  'svg',
  'canvas',
  'object',
  'embed',
  'head',
]);
function hidden(node: Tree.Element) {
  return (
    skip.has(node.tagName) ||
    node.attrs.some(
      ({ name, value }) =>
        ['hidden', 'contenteditable', 'data-gari', 'inert'].includes(name) ||
        (name === 'aria-hidden' && value.toLowerCase() === 'true') ||
        (name === 'style' &&
          /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\D|$))/i.test(value)),
    )
  );
}
// parse5 builds an inert tree without loading scripts, images, stylesheets or frames.
export function checkedText(html: string) {
  const doc = parse(html);
  const stack: Tree.Node[] = [doc];
  let root: Tree.Element | undefined;
  while (stack.length) {
    const node = stack.pop()!;
    if ('tagName' in node) {
      if (hidden(node)) continue;
      if (node.tagName === 'main' || node.tagName === 'article') {
        root = node;
        break;
      }
      if (node.tagName === 'body') root = node;
    }
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!);
  }
  if (!root) return '';
  stack.length = 0;
  stack.push(root);
  const parts: string[] = [];
  while (stack.length) {
    const node = stack.pop()!;
    if ('tagName' in node) {
      if (hidden(node)) continue;
      if (/^(p|div|li|section|br|h[1-6]|blockquote|pre)$/.test(node.tagName)) parts.push('\n');
    }
    if ('value' in node && node.nodeName === '#text') parts.push(node.value);
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!);
  }
  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const shorten = (s: string) => (s.length > 240 ? s.slice(0, 120) + '…' + s.slice(-118) : s);
function difference(before: string, after: string) {
  const a = before.split(/(\s+)/),
    b = after.split(/(\s+)/);
  let start = 0,
    end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - end - 1] === b[b.length - end - 1]
  )
    end++;
  const prefix = a.slice(0, start).join('');
  const suffix = a.slice(a.length - end).join('');
  return {
    prefix,
    suffix,
    removed: a.slice(start, a.length - end).join(''),
    added: b.slice(start, b.length - end).join(''),
  };
}
export function diffText(before: string, after: string) {
  const { prefix, suffix, added, removed } = difference(before, after);
  return {
    prefix: prefix.slice(-55),
    suffix: suffix.slice(0, 55),
    added: shorten(added),
    removed: shorten(removed),
  };
}
function unique(text: string, fragment: string) {
  if (!fragment.trim()) return false;
  const at = text.indexOf(fragment);
  return at >= 0 && text.indexOf(fragment, at + 1) === -1;
}
function suggest(before: string, after: string, exact: string) {
  if (!unique(before, exact)) return '';
  const { prefix, suffix, added } = difference(before, after);
  const start = before.indexOf(exact);
  const end = start + exact.length;
  if (prefix.length < start || before.length - suffix.length > end || !added.trim()) return '';
  const next = after.slice(start, end + after.length - before.length).trim();
  return next.length <= Math.max(exact.length * 3, 200) && !next.includes('\n') && unique(after, next)
    ? next
    : '';
}
const hash = async (value: string) => {
  const data = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(data)));
};
type Result = { url: string; status: number; text?: string; version?: string };
type Digest = { checked: string; pages: Result[]; unavailable: number };
export type Change = {
  id: string;
  title: string;
  url: string;
  version: string;
  previous: string;
  exact: string;
  missing: boolean;
  suggestion: string;
  diff: ReturnType<typeof diffText>;
};
const read = async () =>
  (await getSetting<Digest>(digestKey)) ?? { checked: '', pages: [], unavailable: 0 };
const kept = async () => (await getSetting<Record<string, string>>(keptKey)) ?? {};
type CanCheck = (url: string) => Promise<boolean>;

async function readText(response: Response) {
  if (Number(response.headers.get('content-length')) > maximum || !response.body)
    throw Error('Page too large or empty.');
  const type = response.headers.get('content-type')?.split(';')[0]?.toLowerCase().trim();
  if (type !== 'text/html' && type !== 'text/plain') throw Error('This page is not text.');
  const stream = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    text = '';
  try {
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      size += value.length;
      if (size > maximum) throw Error('Page too large.');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await stream.cancel();
  }
  text += decoder.decode();
  return type === 'text/html' ? checkedText(text) : text.trim();
}
function isWatched(row: Annotation) {
  return (
    row.watch &&
    !row.private &&
    row.source !== 'GitHub' &&
    row.source !== 'pdf' &&
    !!watchPermission(row.url)
  );
}
async function stillWatched(url: string) {
  return (await db.annotations.where('url').equals(url).toArray()).some(isWatched);
}
export async function inspectWatches(enabled: boolean, allow: CanCheck, probe: typeof fetch = fetch) {
  if (!enabled) return;
  const urls = new Set((await db.annotations.toArray()).filter(isWatched).map((row) => row.url));
  const pages: Result[] = [];
  let unavailable = 0,
    requests = 0;
  const prior = await read();
  for (const url of urls) {
    if (requests) await new Promise((resolve) => setTimeout(resolve, 500));
    if (!(await stillWatched(url)) || !(await allow(url))) continue;
    try {
      requests++;
      const response = await probe(url, {
        method: 'GET',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (response.status === 404 || response.status === 410) {
        pages.push({ url, status: response.status });
        continue;
      }
      if (!response.ok) throw Error('Unavailable.');
      const text = await readText(response);
      if (!text) throw Error('No readable text.');
      if (!(await stillWatched(url)) || !(await allow(url))) continue;
      const rows = await db.annotations.where('url').equals(url).toArray();
      for (const row of rows.filter(isWatched))
        if (!row.snapshot) {
          await db.annotations.atomic(async () => {
            const current = await db.annotations.get(row.id);
            if (current && !current.snapshot && isWatched(current) && current.url === url)
              await db.annotations.update(current.id, { snapshot: text });
          });
        }
      pages.push({ url, status: response.status, text, version: await hash(text) });
    } catch {
      unavailable++;
      const priorPage = prior.pages.find((page) => page.url === url);
      if (priorPage) pages.push(priorPage);
    }
  }
  await setSetting<Digest>(digestKey, { checked: new Date().toISOString(), pages, unavailable });
}
export async function clearWatchDigest() {
  await deleteSetting(digestKey);
  await deleteSetting(keptKey);
}
export async function watchDigest() {
  const digest = await read();
  const dismissed = await kept();
  const changes: Change[] = [];
  const broken: { url: string; status: number }[] = [];
  for (const page of digest.pages) {
    const records = await db.annotations.where('url').equals(page.url).toArray();
    if (!records.some(isWatched)) continue;
    if (!page.text || !page.version) {
      broken.push({ url: page.url, status: page.status });
      continue;
    }
    for (const row of records) {
      const before = row.snapshot;
      if (row.private || !before || (!row.watch && !row.anchor) || before === page.text) continue;
      const exact = row.anchor?.quote.exact ?? '';
      const missing = !!exact && !page.text.includes(exact);
      if (!row.watch && !missing) continue;
      const previous = await hash(before);
      if (dismissed['row-' + row.id] === previous + page.version) continue;
      changes.push({
        id: row.id,
        title: row.title,
        url: page.url,
        previous,
        version: page.version,
        exact,
        missing,
        suggestion: missing ? suggest(before, page.text, exact) : '',
        diff: diffText(before, page.text),
      });
    }
  }
  return { checked: digest.checked, unavailable: digest.unavailable, changes, broken };
}

export async function resolveChange(
  change: Change,
  decision: 'keep' | 'reanchor' | 'update',
  replacement = change.suggestion,
) {
  const digest = await read();
  const page = digest.pages.find((entry) => entry.url === change.url && entry.version === change.version);
  const row = await db.annotations.get(change.id);
  if (
    !page?.text ||
    !row ||
    row.private ||
    row.url !== change.url ||
    !row.snapshot ||
    (await hash(row.snapshot)) !== change.previous ||
    (row.anchor?.quote.exact ?? '') !== change.exact ||
    !(await stillWatched(change.url))
  )
    throw Error('This item changed. Refresh the digest first.');
  if (decision === 'keep') {
    const seen = await kept();
    seen['row-' + row.id] = change.previous + change.version;
    await setSetting(keptKey, seen);
    return;
  }
  const text = page.text;
  const update: Partial<Annotation> = { snapshot: text, updated: new Date().toISOString() };
  if (decision === 'reanchor') {
    const exact = replacement.trim();
    if (!row.anchor || !unique(text, exact)) throw Error('Choose one unique passage from the new copy.');
    const start = text.indexOf(exact);
    update.anchor = {
      quote: {
        type: 'TextQuoteSelector',
        exact,
        prefix: text.slice(Math.max(0, start - 32), start),
        suffix: text.slice(start + exact.length, start + exact.length + 32),
      },
      position: { type: 'TextPositionSelector', start, end: start + exact.length },
    };
    update.orphaned = false;
  } else if (change.exact && !text.includes(change.exact))
    throw Error('Choose a new passage before replacing the copy.');
  await db.annotations.atomic(async () => {
    const current = await db.annotations.get(row.id);
    if (
      !current ||
      current.private ||
      current.url !== row.url ||
      current.snapshot !== row.snapshot ||
      current.watch !== row.watch ||
      current.anchor?.quote.exact !== row.anchor?.quote.exact
    )
      throw Error('This item was edited. Refresh the digest.');
    await db.annotations.update(row.id, update);
  });
}
