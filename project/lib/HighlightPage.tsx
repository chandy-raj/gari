// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { BookOpen, ChevronRight, ArrowUpRight } from 'lucide-preact';
import { pageUrl, type Annotation } from './model';
import { annotationDay } from './library-view';
import { OfflineReader } from './OfflineReader';
import './highlight-page.css';

export type Block = {key:string; items:Annotation[]};

// Preserve the order of search results and the newest-first order of pages.
// Within a page, put excerpts in reading order, including after pagination.
export function highlightBlocks(matches: Annotation[]) {
  const pages = new Map<string,Block>();
  for (const row of matches) {
    const groupable = row.anchor && !row.image && row.source!=='pdf' && !row.kindleUrl && !row.book;
    const key = groupable ? 'page:'+pageUrl(row.url) : 'item:'+row.id;
    const page = pages.get(key);
    if (page) page.items.push(row);
    else pages.set(key,{key,items:[row]});
  }
  return Array.from(pages.values());
}

type PageProps = {
  items: Annotation[];
  passage:(item:Annotation)=>ComponentChildren;
  grid:boolean;
  reload:()=>void;
};

export function HighlightPage({items, passage, grid, reload}:PageProps) {
  const id=useId();
  const [closed, collapse]=useState(false);
  const [more, expand]=useState(false);
  const [reading, read]=useState(()=>items.some(item=>location.hash==='#copy-'+item.id&&item.snapshot));
  const newest=items.reduce((a,b)=>a.created>=b.created?a:b);
  const url=pageUrl(newest.url);
  const domain=new URL(url).hostname.replace(/^www\./,'');
  const title=newest.title||domain;
  const snapshots=items.filter(row=>row.snapshot?.trim());
  const copy=snapshots.find(row=>location.hash==='#copy-'+row.id) ??
    snapshots.reduce<Annotation|undefined>((best,row)=>!best||row.created>best.created?row:best,undefined);
  const ordered=[...items].sort((a,b)=>(a.anchor?.position.start??Infinity)-(b.anchor?.position.start??Infinity));
  const count=grid?4:12;
  const clipped=!more&&items.length>count;
  return (
    <section class="highlight-page" aria-labelledby={id+'-heading'}>
      <header class="highlight-heading">
        <button type="button" class="page-disclosure" aria-label={(closed?'Expand ':'Collapse ')+title}
          aria-expanded={!closed} aria-controls={id} onClick={()=>collapse(!closed)}>
          <ChevronRight size={16} aria-hidden="true"/>
        </button>
        <div class="page-info">
          <div class="page-byline">
            <span>{domain}</span><span>{items.length} highlights</span>
            <time dateTime={newest.created}>{annotationDay(newest.created)}</time>
          </div>
          <h2 id={id+'-heading'}><a href={url} target="_blank" rel="noopener noreferrer">{title}<ArrowUpRight size={14} aria-hidden="true"/></a></h2>
        </div>
        {copy&&<button type="button" class="open-page-copy" aria-label="Open offline copy" title="Open offline copy"
          onClick={()=>read(true)}><BookOpen size={15} aria-hidden="true"/><span>Offline copy</span></button>}
      </header>
      <div class="page-passages" id={id} hidden={closed}>
        {(clipped?ordered.slice(0,count):ordered).map(passage)}
        {items.length>count&&<button type="button" class="more-passages" aria-expanded={more} onClick={()=>expand(!more)}>
          {more?'Show fewer':`Show ${items.length-count} more`}
        </button>}
      </div>
      {reading&&copy&&<OfflineReader row={copy} rows={ordered} reload={reload} onClose={()=>read(false)}/>}
    </section>
  );
}
