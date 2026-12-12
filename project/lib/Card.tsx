// SPDX-License-Identifier: AGPL-3.0-or-later
import {useState,useRef,useLayoutEffect} from 'preact/hooks';
import {db} from './db';
import {CardMenu,menuPoint,type MenuPoint} from './CardMenu';
import {annotationDay} from './library-view';
import {markedPassage,markTitle} from './marks';
import {ReactionBar} from './ReactionBar';
import {toggleStoredReaction} from './reactions-store';
import {markdown} from './markdown';
import {browser} from 'wxt/browser';
import {watchPermission} from './watch';
import type {Annotation} from './model';
import {MemoryCaption} from './MemoryCaption';
import {QuickOrganize} from './QuickOrganize';
import {Share} from './Share';
import {eligible} from './share-data';
import {Reflection} from './Reflection';
import {Check, Clock3, Ellipsis, NotebookPen,ArrowUpRight} from 'lucide-preact';

function ReadingCopy({row,rows}:{row:Annotation;rows:Annotation[]}) {
 const text=row.snapshot||'';
 const segments=rows.flatMap(item=>{
   if(item.url!==row.url||!item.anchor)return [];
   const {exact,prefix,suffix}=item.anchor.quote;
   if(!exact)return [];
   let best=-1,score=-Infinity;
   for(let offset=text.indexOf(exact);offset>=0;offset=text.indexOf(exact,offset+1)){
     const context=Number(text.slice(0,offset).endsWith(prefix))+Number(text.slice(offset+exact.length).startsWith(suffix));
     const weight=context*1e7-Math.abs(item.anchor.position.start-offset);
     if(weight>score){score=weight;best=offset}
   }
   return best<0?[]:[{start:best,end:best+exact.length,item}];
 });
 const edges=[...new Set([0,...segments.flatMap(s=>[s.start,s.end]),text.length])].sort((a,b)=>a-b);
 return <div class="snapshot">{edges.slice(1).map((end,index)=>{
   const start=edges[index]!;
   const hit=segments.find(s=>s.item.id===row.id&&s.start<=start&&s.end>=end)||segments.find(s=>s.start<=start&&s.end>=end);
   return hit?<mark key={start} class={hit.item.color}>{text.slice(start,end)}</mark>:text.slice(start,end)
 })}</div>;
}

function Excerpt({row}:{row:Annotation}) {
 const quote=useRef<HTMLQuoteElement>(null);
 const [open,expand]=useState(false);
 const [clipped,showToggle]=useState(false);
 useLayoutEffect(()=>{
   const node=quote.current;
   if(!node||open)return;
   const measure=()=>{if(node.clientHeight)showToggle(node.scrollHeight>node.clientHeight+1)};
   const observer=new ResizeObserver(measure);
   observer.observe(node);
   measure();
   return ()=>observer.disconnect();
 },[row.anchor,open]);
 return <>
   <blockquote class={open?'':'short-quote'} ref={quote}><mark class={row.color}>{markedPassage(row)}</mark></blockquote>
   {(clipped||open)&&<button class="expand-quote" aria-expanded={open} onClick={()=>expand(!open)}>
     {open?'Show less':'Show more'}
   </button>}
 </>;
}

export function Card({row,rows,reload,select,selected,reading,grid=false,insidePage=false}:{insidePage?:boolean;grid?:boolean;reading?:()=>void;row:Annotation;rows:Annotation[];reload:()=>void;select?:(checked:boolean)=>void;selected?:boolean}){
 const [editing,setEditing]=useState(false);
 const [menu,setMenu]=useState<MenuPoint>();
 const [offline,setOffline]=useState(!insidePage&&location.hash==='#copy-'+row.id);
 const [sharing,setSharing]=useState(false);
 const trigger=useRef<HTMLButtonElement>(null);
 const input=useRef<HTMLTextAreaElement>(null);
 const summary=useRef<HTMLElement>(null);
 const dismiss=(focus=true)=>{setMenu(undefined);if(focus)trigger.current?.focus({preventScroll:true})};
 // Focus as the editor mounts. A delayed focus can steal the first
 // keystroke from someone who has already moved to Tags or Collection.
 useLayoutEffect(()=>{if(editing)input.current?.focus()},[editing]);
 function startEdit(){
  if(editing){input.current?.focus();return}
  setNote(row.note);
  setEditing(true);
 }
 function finishEditing(){
  reload();setEditing(false);
  requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
 }

 const [restriction,setRestriction]=useState<boolean|undefined>();
 async function restrict(value:boolean){
   setRestriction(value);
   await save({private:value},true);
   setRestriction(undefined);
 }
 const [status,setStatus]=useState('');
 const [note,setNote]=useState(row.note);
 const revision=useRef(0);
 async function save(changes:Partial<Annotation>,refresh=false){
   const current=++revision.current;
   setStatus('Saving…');
   try{
     if(changes.private&&location.protocol.endsWith('-extension:')){
       const {suppressPrivate}=await import('./companion-client');
       await suppressPrivate(row.id).catch(()=>{throw Error('Reconnect the companion to withdraw this item first.')});
     }
     if(!await db.annotations.update(row.id,{...changes,updated:new Date().toISOString()}))throw Error('Item unavailable');
     if(current===revision.current)setStatus('Saved');
     if(refresh)reload();
   }catch(error){setStatus(String(error))}
 }
 const release=row.source==='GitHub'&&/^github-star-\d+$/.test(row.id);
 const origin=watchPermission(row.url);
 const canWatch=location.protocol.endsWith('-extension:')&&!browser.runtime.getManifest().version_name?.endsWith(' pilot')&&!row.private&&row.source!=='pdf'&&(release||origin);
 async function watch(value:boolean){
   try{
     if(value&&!release&&(!origin||!await browser.permissions.request({origins:[origin]}))){
       setStatus('Site access declined. Watching is off.');return;
     }
     if(value)await browser.storage.local.set({checkLinks:true});
     await save({watch:value},true);
   }catch{setStatus('Could not change site access.')}
 }
 const minutes=Math.max(1,Math.ceil((row.snapshot||'').split(/\s+/).length/220));
 const source=<a class={insidePage?'open-passage':'source'} aria-label={insidePage?'Open passage':undefined} title={insidePage?'Open passage':undefined} onClick={event=>{
    if(row.source==='pdf'){
      event.preventDefault();
      window.dispatchEvent(new CustomEvent('gari:open-pdf',{detail:row.url}));
    }
  }} href={row.source==='pdf'?'#pdf':row.kindleUrl||(row.anchor&&!row.url.includes('#')?row.url+'#:~:text='+encodeURIComponent(row.anchor.quote.exact).replaceAll('-','%2D'):row.url)} target="_blank" rel="noreferrer">{insidePage?<ArrowUpRight size={15} aria-hidden="true"/>:row.title||row.url}</a>;
 const canShare=(menu||sharing)&&!row.private&&restriction===undefined&&eligible(rows).some(item=>item.id===row.id);
 function openShare(){
  setSharing(true);
  requestAnimationFrame(()=>trigger.current?.closest('article')?.querySelector<HTMLSelectElement>('[aria-label="Share selection"] select')?.focus());
 }
 function openCopy(){
  setOffline(true);
  requestAnimationFrame(()=>summary.current?.focus());
 }
 const toggleRead=()=>void save({unread:!row.unread,later:row.unread?false:row.later},true);
 return <article class={row.color+(insidePage?' passage-row':'')} onContextMenu={e=>{
  if(window.getSelection()?.toString()||!(e.target instanceof Element)||e.target.closest('a,button,textarea,input,select,label,summary,[role=menu],[contenteditable]'))return;
  e.preventDefault();
  setMenu({x:e.clientX,y:e.clientY});
 }} draggable={!grid} onDragStart={grid?undefined:event=>event.dataTransfer?.setData('text/plain',row.id)}>
  {insidePage?(select&&<input class="choose-passage" type="checkbox" aria-label={'Select '+(row.anchor?.quote.exact||row.title).slice(0,100)} checked={selected} onChange={e=>select(e.currentTarget.checked)}/>):(
    <div class="meta">{select&&<input type="checkbox" aria-label={'Select '+row.title} checked={selected} onChange={e=>select(e.currentTarget.checked)}/>}<span>{row.source==='pdf'?(row.pdfPage?'PDF · page '+row.pdfPage:'PDF'):row.book||row.author||new URL(row.url).hostname}</span><span>{annotationDay(row.created)}</span></div>
  )}
  {row.image&&/^data:image\/(png|jpeg|webp);base64,/.test(row.image)&&<img loading="lazy" src={row.image} alt={row.title}/>}
  {row.memory&&<MemoryCaption image={row.memory}/>}
  {row.mark&&row.mark!=='highlight'&&markTitle(row)&&<strong>{markTitle(row)}</strong>}
  {row.anchor&&(insidePage?<Excerpt row={row}/>:<blockquote><mark class={row.color}>{markedPassage(row)}</mark></blockquote>)}
  <ReactionBar row={row} toggle={async name=>{await toggleStoredReaction(row.id,name);reload()}}/>
  {row.description&&<p>{row.description}</p>}
  {!editing&&row.note&&<div class="note" dangerouslySetInnerHTML={{__html:markdown(row.note)}}/>}
  {editing&&<div class="editor">
    <label><input type="checkbox" disabled={restriction!==undefined} checked={restriction??!!row.private} onChange={event=>void restrict(event.currentTarget.checked)}/> Always private</label>
    {canWatch&&<label><input type="checkbox" checked={!!row.watch} onChange={event=>void watch(event.currentTarget.checked)}/> {release?'Watch GitHub releases weekly while connected':'Watch this page weekly'}</label>}
    {canWatch&&!release&&<small>Allow this site so the weekly digest can compare the saved copy without cookies.</small>}
    <textarea ref={input} aria-label="Note"  value={note} onInput={event=>{setNote(event.currentTarget.value);void save({note:event.currentTarget.value})}}/>
    <QuickOrganize row={row} rows={rows} save={changes=>void save(changes)}/>
    <button onClick={finishEditing}><Check/>Done</button>
  </div>}
  <div class="details">
   {row.tags.map(tag=><span key={tag}>#{tag}</span>)}
   <span>{row.collections?.join(' · ')||row.collection}</span>
   {row.later&&<span><Clock3 size={14}/> {minutes} min</span>}
   <output role="status">{status}</output>
  </div>
  <div class="card-source">
   {source}
   {!editing&&<button class="quick-note" title={row.note?'Edit note':'Add note'} aria-label={row.note?'Edit note':'Add note'} onClick={startEdit}><NotebookPen/></button>}
   <button data-card-trigger class="more-actions" ref={trigger} aria-label="More actions" aria-haspopup="menu" aria-expanded={!!menu} onClick={e=>menu?dismiss():setMenu(menuPoint(e.currentTarget))}><Ellipsis/></button>
   {menu&&<CardMenu point={menu} close={dismiss} hasNote={!!row.note} unread={!!row.unread} edit={startEdit} toggle={toggleRead} notes={reading}
    copy={!insidePage&&row.snapshot?openCopy:undefined} share={canShare?openShare:undefined}/>}
  </div>
  {sharing&&canShare&&<Share row={row} rows={rows} onDismiss={()=>{setSharing(false);trigger.current?.focus({preventScroll:true})}}/>}
  {row.snapshot&&offline&&<details open id={'copy-'+row.id} onToggle={event=>{
    if(!event.currentTarget.open){
      setOffline(false);
      trigger.current?.focus({preventScroll:true});
    }
  }}>
   <summary ref={summary}>Offline copy</summary>
   <ReadingCopy row={row} rows={rows}/><Reflection row={row} reload={reload}/>
  </details>}
 </article>;
}
