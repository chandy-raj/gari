// SPDX-License-Identifier: AGPL-3.0-or-later
import {useEffect,useState,useRef} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {Search,ListFilter,Ellipsis,RotateCcw,Check,LockKeyhole,X} from 'lucide-preact';

const groups = [
 ['Annotate', [['h','Highlight'],['n','Add note'],['t','Sticky note'],['i','Stickers']]],
 ['Save', [['b','Save page'],['l','Read later']]],
 ['Navigate', [['s','Toggle panel'],['search','Search library'],['j','Next annotation'],['k','Previous annotation']]],
 ['Security', [['lock','Lock library']]]
] as const;
const commands=groups.flatMap(([,list])=>list.map(([id,title])=>({id:id as string,title})));
const mac=/Mac|iPhone|iPad/.test(navigator.platform);
const base=(id:string)=>id==='search'?'k':id==='lock'?'l':id;
type Keys=Record<string,string>;
const combo=(id:string,keys:Keys)=> (id==='lock'?(mac?'⌘ ⇧ ':'Ctrl + Shift + '):id==='search'?(mac?'⌘ ':'Ctrl + '):(mac?'⌥ ':'Alt + '))+(keys[id]||base(id)).toUpperCase();
const modified=(id:string,keys:Keys)=>!!keys[id]&&keys[id]!==base(id);
export function Shortcuts(){
 const [keys,setKeys]=useState<Keys>({}),[ready,setReady]=useState(false);
 const [chosen,choose]=useState(''),[editing,edit]=useState(false);
 const [query,search]=useState(''),[filter,custom]=useState(false),[menu,more]=useState(false);
 const [finding,find]=useState(false),[message,say]=useState(''),[busy,setBusy]=useState(false);
 const detail=useRef<HTMLDivElement>(null),capture=useRef<HTMLButtonElement>(null),searchBox=useRef<HTMLInputElement>(null);
 const current=commands.find(c=>c.id===chosen);
 useEffect(()=>{
   const read=()=>void browser.storage.local.get('shortcuts').then(value=>{setKeys((value.shortcuts||{}) as Keys);setReady(true)}).catch(()=>say('Could not read shortcuts.'));
   read();
   const changed=(changes:Record<string,unknown>)=>{if(changes.shortcuts)read()};
   browser.storage.onChanged.addListener(changed);return ()=>browser.storage.onChanged.removeListener(changed);
 },[]);
 useEffect(()=>{if(finding)searchBox.current?.focus()},[finding]);
 useEffect(()=>{if(editing)capture.current?.focus()},[editing]);
 async function commit(next:Keys){
   if(busy||!ready)return;
   setBusy(true);
   try{await browser.storage.local.set({shortcuts:next});setKeys(next);edit(false);say('Saved')}
   catch{say('Could not save. Try again.')}finally{setBusy(false)}
 }
 function replace(letter:string,reset=false){
   if(!chosen||chosen==='lock')return;
   const conflict=commands.find(c=>c.id!==chosen&&chosen!=='search'&&c.id!=='lock'&&c.id!=='search'&&(keys[c.id]||base(c.id))===letter);
   if(conflict){say('Already used by '+conflict.title+'.');return}
   if(!reset&&chosen==='search'&&'acdfghjlnoprstuvwxzyqbe'.includes(letter)&&letter!==base(chosen)){
      say('Reserved by the browser. Choose another key.');return;
   }
   const next={...keys};if(reset||letter===base(chosen))delete next[chosen];else next[chosen]=letter;
   void commit(next);
 }
 function select(id:string){
   choose(id);edit(false);say('');more(false);
   if(matchMedia('(max-width: 760px)').matches)requestAnimationFrame(()=>detail.current?.scrollIntoView({block:'nearest'}))
 }
 function cancel(){edit(false);say('');requestAnimationFrame(()=>detail.current?.querySelector<HTMLButtonElement>('[data-change]')?.focus())}
 const visible=(id:string,label:string)=>{
   const q=query.trim().toLowerCase().replace(/[+\s]/g,'');
   const text=(label+' '+combo(id,keys)+' '+combo(id,keys).replace('⌥','Option Alt').replace('⌘','Command Ctrl')).toLowerCase().replace(/[+\s]/g,'');
   return (!filter||modified(id,keys))&&text.includes(q)
 };
 return <div class="sc-page" onKeyDown={event=>{if(event.key==='Escape'&&(editing||menu||finding)){event.preventDefault();event.stopPropagation();if(editing)cancel();else if(menu)more(false);else if(finding){find(false);search('')}}}}>
  <div class="sc-tools">
   {finding&&<input ref={searchBox} type="search" aria-label="Find a shortcut" placeholder="Find a shortcut" value={query} onInput={e=>search(e.currentTarget.value)}/>}
   <button aria-label="Search shortcuts" title="Search shortcuts" aria-pressed={finding} onClick={()=>{if(finding)search('');find(!finding);more(false)}}>{finding?<X/>:<Search/>}</button>
   <label title="Filter shortcuts" class="sc-filter"><ListFilter/><select aria-label="Filter shortcuts" value={filter?'custom':'all'} onChange={e=>{custom(e.currentTarget.value==='custom');more(false)}}><option value="all">All</option><option value="custom">Customized</option></select></label>
   <button aria-label="More shortcuts" title="More" aria-expanded={menu} onClick={()=>more(!menu)}><Ellipsis/></button>
   {menu&&<div class="sc-pop"><button onClick={()=>{more(false);if(confirm('Reset all Gari shortcuts to their defaults?'))void commit({})}}><RotateCcw/>Reset all</button></div>}
  </div>
  <div class="sc-layout">
   <div class="sc-list" aria-label="Keyboard shortcuts">
    {groups.map(([group,list])=>{
      const items=list.filter(([id,title])=>visible(id,title));if(!items.length)return null;
      return <div key={group}><h3>{group}</h3>{items.map(([id,title])=><button key={id} aria-pressed={id===chosen} disabled={!ready} onClick={()=>select(id)}>
       <span>{title}{id==='lock'&&<LockKeyhole size={12}/>}</span><kbd>{combo(id,keys)}</kbd>
      </button>)}</div>
    })}
    {!commands.some(c=>visible(c.id,c.title))&&<p>{filter?'No matching custom shortcuts.':'No matching shortcuts.'}</p>}
   </div>
   <div class="sc-detail" ref={detail}>
   {!current?<p>Select a shortcut to edit.</p>:<>
     <h3>{current.title}</h3>
     <div class="sc-current"><kbd>{combo(chosen,keys)}</kbd></div>
     {chosen==='lock'?<p>Fixed shortcut · Requires App lock</p>:editing?<div>
       <button class="sc-capture" aria-label="Record shortcut" ref={capture} onKeyDown={e=>{
         if(e.key==='Tab')return;
         e.preventDefault();e.stopPropagation();
         if(e.key==='Escape'){cancel();return}
         if(['Shift','Control','Alt','Meta'].includes(e.key))return;
         const code=e.code.match(/^Key([A-Z])$/);
         if(!code||e.shiftKey||(chosen==='search'?e.altKey:e.ctrlKey||e.metaKey)){say('Use a letter with the displayed modifier.');return}
         if(!e.repeat)replace(code[1]!.toLowerCase())
       }}>{chosen==='search'?(mac?'⌘':'Ctrl'):(mac?'⌥':'Alt')} + Press a letter</button>
       <button onClick={cancel}>Cancel</button>
     </div>:<div class="sc-buttons"><button class="pref-primary" data-change onClick={()=>{edit(true);say('')}}>Change</button>
      <button disabled={!modified(chosen,keys)||busy} onClick={()=>replace(base(chosen),true)}>Reset</button></div>}
   </>}
   <output role="status">{message==='Saved'&&<Check size={14}/>}{message}</output>
   </div>
  </div>
 </div>
}
