// SPDX-License-Identifier: AGPL-3.0-or-later
import {useEffect,useState,useRef} from 'preact/hooks';
import type {ComponentChildren} from 'preact';
import {browser} from 'wxt/browser';
import {Settings as Gear,SlidersHorizontal,Paintbrush,Highlighter,BookOpen,Cloud,Shield,Keyboard,ArrowDownUp,LayoutGrid,Users,Info,UserRound,Monitor,Search,RefreshCw,LockKeyhole,ChevronRight,Bot,Sun,Moon,SunMoon,Check,HardDrive} from 'lucide-preact';
import {AppLock} from './AppLock';
import {SiteAccess} from './SiteAccess';
import {Appearance} from './Appearance';
import {ReadingSites} from './ReadingSites';
import {Shortcuts} from './Shortcuts';
import {SyncOverview} from './BackupSettings';
import {AgentCount} from './Companion';
import type {ProfileStatus} from './Account';
import {themes,observeTheme,saveTheme,type Theme} from './theme';
import {PRODUCT_NAME} from './brand';
import {coffee} from './support';
import {version} from '../package.json';

const owner=import.meta.env.WXT_GITHUB_OWNER||'';
export function Coffee(){
 return coffee?<a rel="noreferrer" target="_blank" href={coffee}>☕ $4</a>:null;
}
const sections={
  General:[Gear,'settings'],Appearance:[Paintbrush,'appearance'],'Highlights & notes':[Highlighter,'highlights'],
  Dictionaries:[BookOpen,'dictionaries'],'Import & export notes':[ArrowDownUp,'transfer'],
  'Privacy & security':[Shield,'privacy'],'Backups & sync':[Cloud,'backups'],'Account & devices':[Users,'account'],
  Integrations:[LayoutGrid,'integrations'],Shortcuts:[Keyboard,'shortcuts'],Advanced:[Gear,'advanced'],About:[Info,'about']
} as const;
export type Preference=keyof typeof sections;
const extension=location.protocol.endsWith('-extension:');
const pilot=extension&&browser.runtime.getManifest().version_name?.endsWith(' pilot');
const connected=extension&&!pilot;
export const categories=(Object.keys(sections) as Preference[]).filter(name=>
 !(name==='Shortcuts'&&!extension)&&!(name==='Integrations'&&!connected)&&!(name==='Account & devices'&&pilot));
export const hashFor=(name:Preference)=>'#'+sections[name][1];
export const categoryFor=(hash:string)=>categories.find(name=>hashFor(name)===hash);
type Navigate=(name:Preference)=>void;
export function SettingsNav({category,go}:{category:Preference;go:Navigate}){
 const rail=useRef<HTMLElement>(null);
 useEffect(()=>{rail.current?.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest'})},[category]);
 return <>
  <nav class="pref-rail" ref={rail} aria-label="Settings">
   {categories.map(name=>{const Icon=sections[name][0];return <button key={name} aria-current={category===name?'page':undefined} aria-pressed={category===name} onClick={()=>go(name)}><Icon size={16} strokeWidth={1.7}/>{name}</button>})}
  </nav>
  <select class="pref-picker" value={category} aria-label="Settings category" onChange={e=>go(e.currentTarget.value as Preference)}>
   {categories.map(name=><option key={name}>{name}</option>)}
  </select>
 </>
}
function Themes({go}:{go:Navigate}){
 const [theme,change]=useState<Theme>('dark'),[error,say]=useState('');
 useEffect(()=>observeTheme(change),[]);
 const set=(value:Theme)=>void saveTheme(value).then(()=>say('')).catch(()=>say('Could not change theme.'));
 return <>
  <h3>Theme</h3><div class="pref-group theme-previews">
   {themes.map(value=>{
    const Icon=value==='light'?Sun:value==='system'?SunMoon:Moon;
    return <button key={value} aria-pressed={theme===value} onClick={()=>set(value)}>
     <div class={'theme-sample '+value} aria-hidden="true"><div/><div><b/><i/><i/><i/></div>{theme===value&&<Check size={14}/>}</div>
     <span><Icon size={15}/>{value[0]!.toUpperCase()+value.slice(1)}</span>
    </button>
   })}
  </div>
  <h3>Reading</h3><div class="pref-group">
   <div class="p-row"><Monitor class="p-icon blue"/>Theme<select aria-label="Theme" value={theme} onChange={e=>set(e.currentTarget.value as Theme)}>{themes.map(t=><option value={t} key={t}>{t[0]!.toUpperCase()+t.slice(1)}</option>)}</select></div>
   <button class="p-row" onClick={()=>go('Advanced')}><SlidersHorizontal class="p-icon gray"/>Custom CSS<ChevronRight class="go"/></button>
  </div>{error&&<output role="alert">{error}</output>}
 </>
}
export function Settings({category,go,automatic,changeAutomatic,profile,colorKey}:{
 category:Preference;go:Navigate;automatic:boolean;changeAutomatic:(value:boolean)=>void;profile:ProfileStatus;colorKey:ComponentChildren
}){
 const [matches,setMatches]=useState(false);
 const [preview,setPreview]=useState('');
 const [error,say]=useState('');
 useEffect(()=>{
   if(!connected)return;
   const read=()=>void browser.storage.local.get('webMatches').then(v=>setMatches(v.webMatches===true)).catch(()=>say('Search preference unavailable.'));
   const listen=(changes:Record<string,unknown>)=>{if(changes.webMatches)read()};
   read();browser.storage.onChanged.addListener(listen);return ()=>browser.storage.onChanged.removeListener(listen);
 },[]);
 const show=extension&&<label class="p-row"><Highlighter class="p-icon amber"/>Show highlights<input type="checkbox" role="switch" aria-label="Show highlights automatically" checked={automatic} onChange={event=>changeAutomatic(event.currentTarget.checked)}/></label>;
 const report=()=>{
    const engine=navigator.userAgent.match(/(Firefox|Edg|Chrome|Version)\/\d+/)?.[0]||'Unknown browser';
    setPreview([PRODUCT_NAME+' '+version,engine,'Local backups '+(localStorage.getItem('backups')==='off'?'off':'on')].join('\n'));
 };
 const diagnostics=<div class="pref-group">
   <div class="p-row"><HardDrive class="p-icon gray"/>Diagnostics<button onClick={report}>Report</button></div>
   {preview&&<div class="pref-inset"><pre>{preview}</pre>
    {owner&&<a rel="noreferrer" target="_blank" href={'https://github.com/'+owner+'/gari/issues/new?body='+encodeURIComponent(preview)}>Open issue</a>}
    <button onClick={()=>void navigator.clipboard.writeText(preview).catch(()=>say('Select the report and copy it manually.'))}>Copy diagnostics</button>
   </div>}
 </div>;
 switch(category){
 case 'General':return <>
   <h3>Account</h3>
   <div class="pref-group">
     {profile.name&&<div class="p-row">Name<span class="p-value">{profile.name}</span></div>}
     {profile.email?<button class="p-row" onClick={()=>go('Account & devices')}>Email<span class="p-value">{profile.email}</span><ChevronRight class="go"/></button>:
      <div class="p-row"><UserRound class="p-icon gray"/>Local profile<span class="p-value">This device</span></div>}
   </div>
   {extension&&<><h3>Reading</h3><div class="pref-group">
    {show}
    {connected&&<label class="p-row"><Search class="p-icon blue"/>Library matches in search<input aria-label="Show library matches on search engines" role="switch" type="checkbox" checked={matches} onChange={e=>{
     const webMatches=e.currentTarget.checked;setMatches(webMatches);
     void browser.storage.local.set({webMatches}).catch(()=>{setMatches(!webMatches);say('Could not save this preference.')});
    }}/></label>}
   </div></>}
   <h3>Sync</h3><div class="pref-group">
    <div class="p-row"><RefreshCw class="p-icon violet"/>Status<span class="p-value">{profile.sync||<SyncOverview/>}</span></div>
    <button class="p-row" onClick={()=>go('Backups & sync')}><Cloud class="p-icon teal"/>Backups & sync<ChevronRight class="go"/></button>
   </div>
   {error&&<output role="alert">{error}</output>}
 </>;
 case 'Appearance':return <Themes go={go}/>;
 case 'Highlights & notes':return extension?<ReadingSites automatic={show} colorKey={colorKey}/>:<>{colorKey}</>;
 case 'Shortcuts':return <Shortcuts/>;
 case 'Privacy & security':return <>
  {extension&&<><h3>Site access</h3><SiteAccess/></>}
  <h3>Library</h3><div class="pref-group">
    <div class="p-row"><LockKeyhole class="p-icon green"/>New saves<span class="p-value">Private</span></div>
    <AppLock/>
  </div>
  {connected&&<><h3>Access</h3><div class="pref-group"><button class="p-row" onClick={()=>{
   go('Integrations');requestAnimationFrame(()=>window.dispatchEvent(new Event('gari:open-agents')));
  }}><Bot class="p-icon blue"/>Agent access<span class="p-value"><AgentCount/></span><ChevronRight class="go"/></button></div></>}
 </>;
 case 'Advanced':return <><h3>Reading</h3><div class="pref-group"><Appearance/></div><h3>Support</h3>{diagnostics}</>;
 case 'About':return <><div class="pref-group"><div class="p-row"><img class="quill" src="./quill.svg" alt=""/>Gari<span class="p-value">Version {version}</span><Coffee/></div></div><h3>Support</h3>{diagnostics}</>;
 default:return null;
 }
}
