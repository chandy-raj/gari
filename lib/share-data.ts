// SPDX-License-Identifier: AGPL-3.0-or-later
import { db, getSetting } from './db';
import type { Annotation } from './model';
import type { ColorKey } from './query';
import { sharedUrl } from './privacy';

export const blank = {
  notes: false,
  stickies: false,
  images: false,
  source: false,
  page: false,
  legend: false,
};
export type Selection = typeof blank;
export type ShareTarget = 'group' | 'link' | 'publish';
export type ShareRequest = { mode: ShareTarget; ids: string[] };
export interface Copy {
  title: string;
  url: string;
  note: string;
  quote: string;
  color: string;
  snapshot: string;
  legend: [string, string][];
  image?: string;
}
export function eligible(rows: Annotation[]) {
  const hidden = new Set(rows.filter((row) => row.private).map((row) => row.id));
  let size: number;
  do {
    size = hidden.size;
    for (const row of rows) {
      const conflict = (row as Annotation & { conflictOf?: string }).conflictOf;
      if (hidden.has(row.parentId || '') || hidden.has(conflict || '')) hidden.add(row.id);
    }
  } while (size !== hidden.size);
  return rows.filter((row) => !hidden.has(row.id));
}
export const raster = (value?: string) =>
  value && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : undefined;
export function sourceTitle(title: string) {
  return title.replace(/https?:\/\/[^\s]+/gi, (value) => {
    try {
      return sharedUrl(value);
    } catch {
      return '';
    }
  });
}
// Every outward format receives only this allowlist, never a saved annotation.
export function project(rows: Annotation[], pick: Selection, key: ColorKey): Copy[] {
  return eligible(rows).flatMap((row) => {
    const sticky = row.pin !== undefined || !!row.sticky;
    const note = (sticky ? pick.stickies : pick.notes) ? row.note : '';
    const quote = row.anchor?.quote.exact || '';
    const image = pick.images ? raster(row.image) : undefined;
    const snapshot = pick.page ? row.snapshot || '' : '';
    if (!quote && !note && !image && !snapshot && (sticky || !pick.source)) return [];
    let url = '';
    if (pick.source)
      try {
        url = sharedUrl(row.url);
      } catch {
        /* Local file paths never travel. */
      }
    const title = pick.source ? sourceTitle(row.title) : '';
    const legend = pick.legend
      ? Object.entries(key).filter(([id]) => id === row.color || id === row.symbol)
      : [];
    return [{ title, url, quote, note, color: row.color, snapshot, legend, ...(image ? { image } : {}) }];
  });
}
export async function checked(rows: Annotation[], pick: Selection, key: ColorKey, preview: Copy[]) {
  const lookup = new Map(eligible(await db.annotations.toArray()).map((row) => [row.id, row]));
  const current = rows.flatMap((row) => lookup.get(row.id) ?? []);
  if (
    !preview.length ||
    current.length !== rows.length ||
    JSON.stringify(project(current, pick, key)) !== JSON.stringify(preview)
  )
    throw Error('Selection changed. Review the preview again.');
  return preview;
}
export function drafts(items: Copy[]) {
  const url = items.length === 1 ? items[0]?.url : '';
  const subject = items[0]?.title || 'Highlights';
  const message = items
    .map((item) => [item.title, item.url, item.quote, item.note].filter(Boolean).join('\n'))
    .join('\n\n');
  const text = encodeURIComponent(message);
  const links: Record<string, string> = {
    Email: 'mailto:?subject=' + encodeURIComponent(subject) + '&body=' + text,
    X: 'https://twitter.com/intent/tweet?text=' + text,
    Bluesky: 'https://bsky.app/intent/compose?text=' + text,
    Mastodon: 'https://mastodon.social/share?text=' + text,
    Threads: 'https://www.threads.net/intent/post?text=' + text,
  };
  if (url) links.LinkedIn = 'https://www.linkedin.com/sharing/share-offsite/?url=' + encodeURIComponent(url);
  return links;
}
const html = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export function standalone(items: Copy[]) {
  const palette: Record<string, string> = {
    ochre: '#e8cd87',
    fjord: '#c4daec',
    moss: '#c7d4a7',
    clay: '#e7bdb2',
  };
  const body = items
    .map((item) => {
      const title = html(item.title || item.url);
      const source = item.url
        ? '<a rel="noreferrer" href="' + html(sharedUrl(item.url)) + '">' + title + '</a>'
        : title;
      const mark = '<mark style="background:' + palette[item.color] + '">' + html(item.quote) + '</mark>';
      const start = item.quote ? item.snapshot.indexOf(item.quote) : -1;
      const copy =
        start < 0
          ? mark + html(item.snapshot)
          : html(item.snapshot.slice(0, start)) + mark + html(item.snapshot.slice(start + item.quote.length));
      const image = raster(item.image) ? '<img alt="Shared image" src="' + item.image + '">' : '';
      const legend = item.legend.map(([id, label]) => html(id) + ' · ' + html(label)).join(' / ');
      return (
        '<article><h2>' +
        source +
        '</h2><p>' +
        copy +
        '</p><p>' +
        html(item.note) +
        '</p>' +
        image +
        '<aside>' +
        legend +
        '</aside></article>'
      );
    })
    .join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow,noarchive"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gari · Shared</title><style>body{margin:3rem auto;padding:1rem;max-width:44rem;font:1.1rem/1.6 system-ui;overflow-wrap:anywhere}article{border-top:1px solid #888}p{white-space:pre-wrap}img{max-width:100%}</style><main><h1>Gari</h1>${body}</main></html>`;
}

export type Receipt = {
  server: string;
  owner: string;
  id: string;
  ids: string[];
  expires: string;
  secret?: string;
  group?: string;
};
const log = 'sharing-receipts-v2';
export async function history() {
  return (await getSetting<Receipt[]>(log)) || [];
}
export async function sharedIds() {
  return new Set(
    (await history()).filter((r) => !r.expires || Date.parse(r.expires) > Date.now()).flatMap((r) => r.ids),
  );
}
export async function receipt(item: Receipt, remove = false) {
  const store = db.table<{ id: string; value: Receipt[] }>('settings');
  await db.transaction('rw', store, async () => {
    const keep = ((await store.get(log))?.value || []).filter(
      (r) => r.server !== item.server || r.owner !== item.owner || r.id !== item.id,
    );
    await store.put({ id: log, value: remove ? keep : [item, ...keep] });
  });
  window.dispatchEvent(new Event('gari:shared'));
}
