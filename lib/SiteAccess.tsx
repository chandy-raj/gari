// SPDX-License-Identifier: AGPL-3.0-or-later
import {useEffect,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {ShieldOff,ShieldCheck,Glasses} from 'lucide-preact';
import {defaults,excludes} from './site-access';
function domains(input:string){
 return [...new Set(input.toLowerCase().split(/[\s,]+/).filter(Boolean).map(item=>{
  if(item.length>253||item.split('.').some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))throw Error('Use hostnames only, one per line.');
  return item;
 }))];
}
export function SiteAccess(){
 const [blocked,setBlocked]=useState<string[]>([]),[allowed,setAllowed]=useState<string[]>([]);
 const [blockText,block]=useState(''),[allowText,allow]=useState('');
 const [incognito,setIncognito]=useState(false),[permitted,permit]=useState(false),[ready,setReady]=useState(false);
 const [status,setStatus]=useState('');
 const available=browser.runtime.getManifest().incognito!=='not_allowed';
 useEffect(()=>{
  const check=()=>{if(available)void browser.extension.isAllowedIncognitoAccess().then(permit).catch(()=>permit(false))};
  check(); window.addEventListener('focus',check);
  void browser.storage.local.get(['excludedSites','trustedSites','privateWindows']).then(value=>{
   const blocks=(value.excludedSites as string[]||[]),exceptions=(value.trustedSites as string[]||[]);
   setBlocked(blocks);block(blocks.join('\n'));setAllowed(exceptions);allow(exceptions.join('\n'));setIncognito(value.privateWindows===true);setReady(true)
  }).catch(()=>setStatus('Could not load site preferences.'));
  return ()=>window.removeEventListener('focus',check);
 },[]);
 async function save(kind:'blocked'|'allowed'|'private',next=false){
   try{
     if(kind==='private'){
       if(next&&!permitted)return;
       await browser.storage.local.set({privateWindows:next});setIncognito(next);
     }else if(kind==='blocked'){
       const list=domains(blockText);
       await browser.storage.local.set({excludedSites:list});setBlocked(list);block(list.join('\n'));
     }else{
       const list=domains(allowText);
       for(const host of list.filter(host=>!allowed.includes(host))){
          if(!excludes(host,defaults))throw Error(host+' is outside the built-in exclusions.');
          if(excludes(host,blocked))throw Error(host+' is blocked by your custom exclusion.');
          if(!confirm('Allow Gari to read and annotate '+host+'? This site is normally excluded.'))return;
       }
       await browser.storage.local.set({trustedSites:list});setAllowed(list);allow(list.join('\n'));
     }
     setStatus('Site preferences saved. Reload open sites.')
   }catch(e){setStatus(e instanceof Error?e.message:'Could not save preferences.')}
 }
 return <div class="pref-group site-protection">
   <details><summary><ShieldOff class="p-icon red"/>Excluded sites<span class="p-value">{blocked.length?blocked.length+' added':'Defaults'}</span></summary>
    <div class="pref-inset">
    <p>Built-in exclusions cover known banking, health, email, sign-in and password sites. Add any others below.</p>
    <details><summary>Default exclusions ({defaults.length})</summary><p>{defaults.join(', ')}</p></details>
    <textarea aria-label="Excluded sites" spellcheck={false} value={blockText} onInput={e=>block(e.currentTarget.value)} placeholder="One domain per line"/>
    <button class="pref-primary" disabled={!ready} onClick={()=>void save('blocked')}>Save exclusions</button></div>
   </details>
   <details><summary><ShieldCheck class="p-icon blue"/>Exceptions<span class="p-value">{allowed.length}</span></summary>
    <div class="pref-inset"><p>Allow specific hosts from the built-in list. Custom exclusions always win.</p>
    <textarea aria-label="Exceptions" spellcheck={false} value={allowText} onInput={e=>allow(e.currentTarget.value)} placeholder="One exact host per line"/>
    <button class="pref-primary" disabled={!ready} onClick={()=>void save('allowed')}>Save exceptions</button></div>
   </details>
   <label class="p-row"><Glasses class="p-icon violet"/><span>Allow in private windows{!permitted&&<small>{available?'Off · Enable “Allow in Incognito” in Chrome’s extension details first.':'Unavailable in this build'}</small>}</span><input type="checkbox" role="switch" checked={permitted&&incognito} disabled={!permitted||!ready} onChange={e=>void save('private',e.currentTarget.checked)}/></label>
   {status&&<output role="status">{status}</output>}
 </div>
}
