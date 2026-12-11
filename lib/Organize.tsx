// SPDX-License-Identifier: AGPL-3.0-or-later
import {useState,useEffect} from 'preact/hooks';
import {db,getSetting,setSetting} from './db';
import type {Annotation} from './model';

function paths(row:Annotation){return row.collections|| (row.collection?[row.collection]:[])}
export function Organize({rows,reload}:{rows:Annotation[];reload:()=>void}){
 const [tag,setTag]=useState('');
 const [name,setName]=useState('');
 const [path,setPath]=useState('');
 const [target,setTarget]=useState('');
 const [error,setError]=useState('');
 const [saved,setSaved]=useState<string[]>([]);
 const [savedTags,setSavedTags]=useState<string[]>([]);
 useEffect(()=>{void (async()=>{
   setSavedTags((await getSetting<string[]>('library-tags'))||[]);
   const legacy=localStorage.getItem('collections');
   const known=await getSetting<string[]>('collections')??[];
   if(!legacy){setSaved(known);return}
   const combined=[...new Set([...known,...JSON.parse(legacy)])];
   await setSetting('collections',combined);
   if(JSON.stringify(await getSetting('collections'))===JSON.stringify(combined))localStorage.removeItem('collections');
   setSaved(combined);
 })().catch(()=>setError('Collections could not be restored.'))},[]);
 const lists=[...new Set([...saved,...rows.flatMap(paths)])];
 const tags=[...new Set([...savedTags,...rows.flatMap(row=>row.tags)])].sort();
 function persist(values:string[]){
   const unique=[...new Set(values.filter(Boolean))];
   setSaved(unique);void setSetting('collections',unique).catch(()=>setError('Collections could not be saved.'));
 }
 function move(delta:number){
   const index=lists.indexOf(path);
   const other=index+delta;
   if(index<0||other<0||other>=lists.length)return;
   lists.splice(index,1);lists.splice(other,0,path);persist(lists);
 }
 async function change(field:'tags'|'collections',before:string,after:string){
   const convert=(item:string)=>item===before||(field==='collections'&&item.startsWith(before+'/'))?
     (after?after+item.slice(before.length):''):item;
   try{
     await db.transaction('rw',db.annotations,async()=>{
       await db.annotations.toCollection().modify(row=>{
         const values=field==='tags'?row.tags:paths(row);
         if(!values.some(item=>convert(item)!==item))return false;
         const next=[...new Set(values.map(convert).filter(Boolean))];
         row[field]=next;
         if(field==='collections') row.collection=next[0];
         row.updated=new Date().toISOString();
       });
     });
     if(field==='collections'){persist(lists.map(convert));setPath('');setTarget('')}
     else {
       const next=[...new Set(savedTags.map(convert).filter(Boolean))];
       if(savedTags.includes(before)){await setSetting('library-tags',next);setSavedTags(next)}
       setName('');setTag('')
     }
     setError('');reload();
   }catch(failure){setError(String(failure))}
 }
 return <details><summary>Organize</summary>
  <div class="controls">
   <select aria-label="Manage tag" value={tag} onChange={e=>setTag(e.currentTarget.value)}>
    <option value="">Tags</option>{tags.map(t=><option key={t}>{t}</option>)}
   </select>
   <input aria-label="Tag name" placeholder="Tag name" value={name} onInput={e=>setName(e.currentTarget.value)}/>
   <button disabled={!tag||!name.trim()} onClick={()=>change('tags',tag,name.trim())}>Rename tag</button>
   <button disabled={!tag} onClick={()=>change('tags',tag,'')}>Delete tag</button>
  </div>
  <div class="controls">
   <select aria-label="Manage collection" value={path} onChange={e=>setPath(e.currentTarget.value)}>
    <option value="">Collections</option>{lists.map(item=><option key={item}>{item}</option>)}
   </select>
   <input aria-label="Collection name" placeholder="Parent / Collection" value={target} onInput={e=>setTarget(e.currentTarget.value)}/>
   <button disabled={!target.trim()} onClick={()=>{persist([...lists,target.trim()]);setTarget('')}}>Create collection</button>
   <button disabled={!path||!target.trim()} onClick={()=>change('collections',path,target.trim())}>Rename collection</button>
   <button disabled={!path} onClick={()=>change('collections',path,'')}>Delete collection</button>
   <button disabled={!path} onClick={()=>move(-1)}>Move up</button>
   <button disabled={!path} onClick={()=>move(1)}>Move down</button>
  </div>
  {error&&<p role="alert">{error}</p>}
 </details>;
}
