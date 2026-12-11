// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, type JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BookOpen, GraduationCap, Layers, Lightbulb, Plus, RotateCcw, Sigma, Trash2, X } from 'lucide-preact';
import { request } from './messages';
import { MemoryCaption } from './MemoryCaption';
import { validMemory, type MemoryImage } from './memory-data';
import { studyStickers } from './StudyStickers';
import { importStickers } from './sticker-packs';
import { changePacks, loadPacks, packName, type StickerPack } from './sticker-library';
import type { Annotation } from './model';
import './study-stickers.css';

const cues = [
  { title:'Key idea', label:'Key idea', slug:'lightbulb', icon:Lightbulb, ink:'#855400', paper:'#ffe5a1' },
  { title:'Definition', label:'Define', slug:'book-open', icon:BookOpen, ink:'#135970', paper:'#bceaf3' },
  { title:'Formula', label:'Formula', slug:'sigma', icon:Sigma, ink:'#5d408d', paper:'#dfd3ff' },
  { title:'Flashcard', label:'Card', slug:'layers', icon:Layers, ink:'#294d96', paper:'#ccddff' },
  { title:'Review again', label:'Review', slug:'rotate-ccw', icon:RotateCcw, ink:'#145f49', paper:'#b6ecd5' },
  { title:'On the exam', label:'Exam', slug:'graduation-cap', icon:GraduationCap, ink:'#953d52', paper:'#ffccd3' },
];

// Only bundled drawings take this path. Imported files are decoded as rasters.
async function draw(art:JSX.Element, paper?:string) {
  const host=document.createElement('div');
  render(art,host);
  const xml=new XMLSerializer().serializeToString(host.querySelector('svg')!);
  render(null,host);
  const image=new Image();
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=160;
  const ctx=canvas.getContext('2d')!;
  if(paper){
    ctx.fillStyle=paper;
    ctx.beginPath();
    ctx.roundRect(0,0,160,160,40);
    ctx.fill();
    ctx.drawImage(image,30,30,100,100);
  }else ctx.drawImage(image,0,0,160,160);
  return canvas.toDataURL('image/webp',0.94);
}

interface Options {
  row: Annotation;
  updated: (image: MemoryImage | undefined) => void;
  dismiss: () => void;
}
export function MemoryEditor({row,updated,dismiss}:Options) {
  const file=useRef<HTMLInputElement>(null);
  const [working,busy]=useState(false);
  const [status,report]=useState('');
  const [packs,show]=useState<StickerPack[]>([]);
  const [removing,confirm]=useState('');
  const current=row.memory;
  useEffect(()=>{
    let active=true;
    void loadPacks().then(value=>{if(active)show(value)}).catch(()=>{if(active)report('Could not open your packs.')});
    return ()=>{active=false};
  },[]);
  async function save(choice:MemoryImage|null|(()=>Promise<MemoryImage>)) {
    if(working)return;
    busy(true);
    try{
      const next=typeof choice==='function'?await choice():choice;
      if(next&&!validMemory(next))throw Error();
      await request({kind:'memory', id:row.id, memory:next});
      updated(next??undefined);
    }catch{report('Could not save. Reopen the panel and try again.')}
    finally{busy(false)}
  }
  async function upload(files:File[]) {
    if(!files.length||working)return;
    busy(true);report('Adding stickers…');
    try{
      const items=await importStickers(files);
      const next=await changePacks({id:crypto.randomUUID(),name:packName(files),items});
      show(next);report('');
      requestAnimationFrame(()=>file.current?.closest('.sticker-picker')?.querySelector<HTMLButtonElement>('.user-pack .sticker-tile')?.focus());
    }catch(e){report(e instanceof Error&&e.name==='Error'?e.message:'Could not add this pack.')}
    finally{busy(false)}
  }
  async function remove(id:string){
    busy(true);
    try{show(await changePacks(id));report('');confirm('')}
    catch{report('Could not remove the pack.')}
    finally{busy(false)}
  }
  return <div class="sticker-picker" aria-label="Study stickers" role="group" aria-busy={working}>
    {current&&<div class="sticker-current"><MemoryCaption image={current}/>
      <button disabled={working} onClick={()=>void save(null)} aria-label="Remove sticker" title="Remove sticker"><Trash2 size={14}/></button>
    </div>}
    <div class="sticker-heading"><strong>Study</strong>
      <button aria-label="Close sticker picker" title="Close" onClick={dismiss}><X size={15}/></button>
    </div>
    <div class="study-cues">
      {cues.map(({title,label,slug,icon:Icon,ink,paper})=>
        <button key={slug} type="button" class="study-cue" title={title} aria-label={title} disabled={working}
          aria-pressed={current?.kind==='icon'&&current.source.endsWith('/'+slug)}
          onClick={()=>void save(async()=>({kind:'icon',title,creator:'Lucide contributors',license:'ISC',
            source:'https://lucide.dev/icons/'+slug,data:await draw(<Icon size={120} color={ink} strokeWidth={2}/>,paper)}))}>
          <span style={{backgroundColor:paper,color:ink}}><Icon size={15} aria-hidden="true"/></span>{label}
        </button>)}
    </div>
    <div class="sticker-heading sticker-divider"><strong>Stickers</strong>
      <button type="button" class="sticker-add" disabled={working} onClick={()=>file.current?.click()}
        title="Choose a ZIP or up to 32 PNG, JPG or WebP images"><Plus size={13} aria-hidden="true"/>Add pack</button>
      <input ref={file} hidden type="file" multiple accept=".png,.jpg,.jpeg,.webp,.zip" aria-label="Choose sticker files"
        onChange={e=>{const input=e.currentTarget;const files=Array.from(input.files??[]);input.value='';void upload(files)}}/>
    </div>
    <div class="sticker-grid">
      {studyStickers.map(({title,art:Art})=><button key={title} type="button" class="sticker-tile"
        title={title} aria-label={title} disabled={working} aria-pressed={current?.creator==='Gari'&&current.title===title}
        onClick={()=>void save(async()=>({kind:'sticker',title,creator:'Gari',source:'',license:'AGPL-3.0-or-later',data:await draw(<Art/>)}))}>
        <Art/>
      </button>)}
    </div>
    {status&&<div class="sticker-status" role="status">{status}</div>}
    {packs.map(pack=><div key={pack.id} class="user-pack" role="group" aria-label={pack.name}>
      <div class="sticker-heading sticker-divider"><strong>{pack.name}</strong>
        <button type="button" disabled={working} aria-label="Remove pack" title="Remove pack" onClick={()=>confirm(pack.id)}><Trash2 size={13}/></button>
      </div>
      {removing===pack.id&&<div class="pack-confirm">Remove this pack? Stickers on highlights will stay.
        <div><button onClick={()=>confirm('')}>Cancel</button><button disabled={working} onClick={()=>void remove(pack.id)}>Remove</button></div>
      </div>}
      <div class="sticker-grid">{pack.items.map((sticker,index)=>
        <button class="sticker-tile" type="button" key={index} disabled={working} aria-label={sticker.title} title={sticker.title}
          aria-pressed={current?.data===sticker.data} onClick={()=>void save(sticker)}>
          <img src={sticker.data} alt="" width="24" height="24"/>
        </button>)}</div>
    </div>)}
  </div>
}
