// SPDX-License-Identifier: AGPL-3.0-or-later
import {reactionNames,reactionGlyphs} from './marks';
import MiniSearch from 'minisearch';
import {filterIndex,type ColorKey} from './query';
import type { Anchor } from './anchor';

export const colors = ['ochre', 'moss', 'fjord', 'clay'] as const;
export type Color = typeof colors[number];
export interface Annotation {
  id: string;
  url: string;
  title: string;
  note: string;
  tags: string[];
  color: Color;
  created: string;
  anchor?: Anchor;
  collection?: string;
  later?: boolean;
  snapshot?: string;
  source?: string;
  author?: string;
  location?: string;
  description?: string;
  collections?: string[];
  book?: string;
  cover?: string;
  kindleUrl?: string;
  parentId?: string;
  unread?: boolean;
  pdfPage?: number;
  pdfQuads?: number[][];
  image?: string;
  memory?: import('./memory-data').MemoryImage;
  pin?: number;
  private?: boolean;
  watch?: boolean;
  mark?: 'underline'|'box'|'circle'|'highlight'|'symbol'|'arrow';
  destination?: Anchor;
  arrowLabel?: string;
  symbol?: string;
  meaning?: string;
  reactions?: string[];
  orphaned?: boolean;
  shared?: boolean;
  reflection?: string;
  sticky?: {x:number;y:number;width:number;height:number;minimized:boolean;paragraph?:Anchor;offsetX?:number;offsetY?:number};
  updated?: string;
}

export function makeIndex(rows: Annotation[], key:ColorKey={}) {
  const filter=filterIndex(rows,key);
  const index = new MiniSearch({ fields: ['title', 'quote', 'note', 'tags', 'url', 'collection', 'snapshot', 'author', 'book', 'description', 'source','reflection','meaning','color','mark'] });
  index.addAll(rows.map(row => ({ ...row, tags: row.tags.join(' '), collection:[...(row.collections||[]),row.collection].join(' '), quote: row.destination?[row.anchor?.quote.exact,row.destination.quote.exact,row.arrowLabel].join(' '):row.anchor?.quote.exact,meaning:[key[row.color],key[row.symbol||''],row.meaning,...reactionNames(row),...reactionGlyphs(row).map(icon=>key[icon])].join(' ') })));
  const byId = new Map(rows.map(row => [row.id, row]));
  return (query: string) => {
    if (!query.trim()) return rows;
    if(/\p{Extended_Pictographic}/u.test(query)||/["]|(?:^|\s)(?:-|OR(?:\s|$)|[a-z]+:)/i.test(query))return filter(query);
    const results = index.search(query, { prefix: true, combineWith: 'AND' });
    return results.map(result => byId.get(result.id)!);
  };
}

export function searchAnnotations(rows: Annotation[], query: string, tag = '') {
  return makeIndex(rows)(query).filter(row => !tag || row.tags.includes(tag));
}

export function pageUrl(input: string) {
  const url = new URL(input);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('This page URL is unsupported.');
  // A heading fragment names a place inside an article. Hash-router paths
  // identify separate articles, and sometimes carry credentials after '?'.
  const route = url.hash.match(/^#!?(\/[^?#]*)/);
  url.hash = route && !/%3d|=|@/i.test(route[1]!) ? route[0] : '';
  url.username = '';
  url.password = '';
  const keys:string[]=[];
  url.searchParams.forEach((_,key)=>keys.push(key));
  for(const key of keys){
    if(/^(access_token|refresh_token|token|auth|authorization|api[_-]?key|session([_-]?id)?|password|utm_.*|fbclid|msclkid|gclid|dclid|mc_(cid|eid)|_ga|_gl|yclid|twclid|igshid|oauth_token|id_token|jwt|csrf|state|auth_token|secret|signature|sig|code|key|x-amz-.*|x-goog-.*)$/i.test(key))url.searchParams.delete(key);
  }
  return url.href;
}
