// SPDX-License-Identifier: AGPL-3.0-or-later
import {groupReactions} from '../../lib/reactions';
import {AnnotatedPages} from '../../lib/AnnotatedPages';
import {QuickCreate} from '../../lib/QuickCreate';
import {LibraryAdd} from '../../lib/LibraryAdd';
import {BackupSettings} from '../../lib/BackupSettings';
import {FilterChips} from '../../lib/LibraryFilters';
import {annotatedPages,emptyFilters,hasFilters,matchesFilters,type FilterState} from '../../lib/library-view';
import {VaultGate} from '../../lib/AppLock';
import {PRODUCT_NAME} from '../../lib/brand';
import {bindTheme} from '../../lib/theme';
bindTheme();
import {Maintenance} from '../../lib/Maintenance';
import {sharedIds} from '../../lib/share-data';
import {NotesView} from '../../lib/Research';
import {Study} from '../../lib/Study';
import {Share} from '../../lib/Share';
import {Settings,SettingsNav,Coffee,categoryFor,hashFor,type Preference} from '../../lib/Settings';
import {Capture} from '../../lib/Capture';
import {Bookmarklet} from '../../lib/Bookmarklet';
import {browser as extensionApi} from 'wxt/browser';
import {Classroom} from '../../lib/Classroom';
import {Pdf} from '../../lib/Pdf';
import {Organize} from '../../lib/Organize';
import {Outline} from '../../lib/Outline';
import {Account,type ProfileStatus} from '../../lib/Account';
import {Companion} from '../../lib/Companion';
import {Readwise} from '../../lib/Readwise.tsx';
import {Sources} from '../../lib/Sources';
import {render} from 'preact';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'preact/hooks';
import {Settings as Gear,House,ChevronRight,PanelLeft,NotebookPen,ArrowLeft,BookOpen,FileText,Folder,Tags,List, Rows3, Grid2x2, Files, ListTree, GraduationCap, Highlighter, Clock3, Image, LibraryBig, CircleDashed} from 'lucide-preact';
import {ColorKeyEditor,PinnedSearches,QueryBar,useSearchSettings} from '../../lib/QueryBar';
import '@fontsource-variable/montserrat';
import '@fontsource-variable/nunito';
import './style.css';
import {makeIndex,type Annotation} from '../../lib/model';
import {db,getSetting} from '../../lib/db';
import {Card} from '../../lib/Card';
import {HighlightPage,highlightBlocks} from '../../lib/HighlightPage';
import {TransferSettings} from '../../lib/TransferSettings';
import {bindReadingStyle} from '../../lib/reading-style';
import '../../lib/preferences.css';
import './home.css';

const params=new URLSearchParams(location.search);
if(params.has('q')){
 const clean=new URL(location.href);
 clean.searchParams.delete('q');
 history.replaceState(history.state,'',clean.href);
}
const extension=location.protocol.endsWith('-extension:');
const pilot=extension&&extensionApi.runtime.getManifest().version_name?.endsWith(' pilot');
const sections={Highlights:Highlighter,'Annotated pages':Files,All:LibraryBig,Notes:NotebookPen,Later:Clock3,Unread:CircleDashed,Images:Image,PDFs:FileText,Words:BookOpen};
type Section=keyof typeof sections;
function Library(){
 useEffect(()=>bindReadingStyle(),[]);
 const [rows,setRows]=useState<Annotation[]>([]);
 const [screen,setScreen]=useState<'library'|'preferences'|'PDF'|'Outlines'|'Organize'|'Classroom'>(params.has('kindle')||categoryFor(location.hash)?'preferences':params.get('open')==='pdf'?'PDF':'library');
 const [preference,setPreference]=useState<Preference>(params.has('kindle')?'Import & export notes':categoryFor(location.hash)||'General');
 const [profile,setProfile]=useState<ProfileStatus>({});
 const [imported,setImported]=useState<Set<string>>();
 const [prefError,preferenceError]=useState('');
 const [selected,setSelected]=useState<string[]>([]);
 const [selecting,selectMode]=useState(false);
 const [reading,read]=useState<Annotation>();
 const [study,showStudy]=useState(false);
 const [outlineSelection,setOutlineSelection]=useState<string[]>([]);
 const [opened,setOpened]=useState<string[]>([]);
 const [shared,setShared]=useState(new Set<string>());
 const [query,setQuery]=useState(params.get('q')||'');
 const [section,setSection]=useState<Section>(params.has('q')?'All':params.get('view')==='images'?'Images':'Highlights');
 const [view,setView]=useState(localStorage.getItem('view')||'list');
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const [limit,setLimit]=useState(48);
 const [filters,setFilters]=useState<FilterState>(emptyFilters);
 const [album,setAlbum]=useState('');
 const [automatic,setAutomatic]=useState(true);
 function filter(next:FilterState){setFilters(next);setLimit(48)}
 const search=useRef<HTMLInputElement>(null);
 const [browse,showBrowse]=useState(false);
 const browseButton=useRef<HTMLButtonElement>(null);
 const gear=useRef<HTMLButtonElement>(null);
 const home=useRef<HTMLButtonElement>(null);
 const libraryScroll=useRef(0);
 const returnToGear=useRef(false);
 const closeSettings=useCallback(()=>{
   returnToGear.current=true;
   history.replaceState(null,'',location.pathname);
   setScreen('library');
 },[]);
 useLayoutEffect(()=>{
   document.title=screen==='preferences'?'Settings · '+PRODUCT_NAME:PRODUCT_NAME;
   if(screen==='preferences'){
     home.current?.focus({preventScroll:true});
   }else if(screen==='library'&&returnToGear.current){
     returnToGear.current=false;
     window.scrollTo(0,libraryScroll.current);
     gear.current?.focus({preventScroll:true});
   }
   return ()=>{document.title=PRODUCT_NAME};
 },[screen]);
 useEffect(()=>{
   if(screen!=='preferences')return;
   function escape(event:KeyboardEvent){
     if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.repeat||
        event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
     if(document.querySelector('dialog[open],:popover-open,[role="dialog"]:not([hidden])'))return;
     const target=event.target;
     if(target instanceof HTMLElement&&target.closest('input,textarea,select,[contenteditable="true"],[role="combobox"],[role="menu"]'))return;
     event.preventDefault();
     closeSettings();
   }
   document.addEventListener('keydown',escape);
   return ()=>document.removeEventListener('keydown',escape);
 },[screen,closeSettings]);
 const reload=useCallback(()=>{
   void sharedIds().then(setShared).catch(()=>setShared(new Set()));
   void db.annotations.orderBy('created').reverse().toArray().then(result=>{setRows(groupReactions(result));setError('')},failure=>setError(String(failure))).finally(()=>setLoading(false));
 },[]);
 useEffect(()=>{
   reload();
   if(extension)void import('wxt/browser').then(async({browser})=>setAutomatic((await browser.storage.local.get('automatic')).automatic!==false));
   let shortcut='k';
   if(extension)void extensionApi.storage.local.get('shortcuts').then(saved=>{shortcut=(saved.shortcuts as Record<string,string>)?.search||'k'});
   const changed=(changes:Record<string,{newValue?:unknown}>)=>{if(changes.automatic)setAutomatic(changes.automatic.newValue!==false);if(changes.shortcuts)shortcut=(changes.shortcuts.newValue as Record<string,string>)?.search||'k'};
   if(extension)extensionApi.storage.onChanged.addListener(changed);
   const account=()=>{
     preferences('Account & devices');
     const details=document.querySelector<HTMLDetailsElement>('#account');if(details)details.open=true;
     window.scrollTo(0,0);
   };
   const restoreView=()=>{const target=categoryFor(location.hash);if(target){setPreference(target);setScreen('preferences')}else setScreen('library')};
   window.addEventListener('popstate',restoreView);
   window.addEventListener('hashchange',restoreView);
   const library=()=>{if(categoryFor(location.hash))history.replaceState(null,'',location.pathname);setScreen('library');requestAnimationFrame(()=>search.current?.focus())};
   window.addEventListener('gari:open-library',library);
   const pdf=()=>setScreen('PDF');
   window.addEventListener('gari:open-pdf',pdf);
   window.addEventListener('gari:open-shared',account);
   const keyboard=(event:KeyboardEvent)=>{
     if(!event.defaultPrevented&&!event.shiftKey&&!event.altKey&&(event.metaKey||event.ctrlKey)&&event.key.toLowerCase()===shortcut){event.preventDefault();library()}

   };
   const libraryChanged=(message:{kind?:string})=>{if(message?.kind==='library-change')reload()};
   if(extension)extensionApi.runtime.onMessage.addListener(libraryChanged);
   window.addEventListener('focus',reload);
   window.addEventListener('gari:shared',reload);
   document.addEventListener('keydown',keyboard);
   return ()=>{if(extension)extensionApi.runtime.onMessage.removeListener(libraryChanged);window.removeEventListener('popstate',restoreView);window.removeEventListener('hashchange',restoreView);window.removeEventListener('gari:open-library',library);if(extension)extensionApi.storage.onChanged.removeListener(changed);window.removeEventListener('gari:open-shared',account);window.removeEventListener('gari:open-pdf',pdf);window.removeEventListener('focus',reload);window.removeEventListener('gari:shared',reload);document.removeEventListener('keydown',keyboard)};
 },[reload]);
 const settings=useSearchSettings();
 const find=useMemo(()=>makeIndex(shared.size?rows.map(row=>shared.has(row.id)?{...row,shared:true}:row):rows,settings.key),[rows,settings.key,shared]);
 const narrowed=hasFilters(filters);
 const grouped=section==='Annotated pages';
 const matches=useMemo(()=>find(query).filter(row=>{
   if(imported&&!imported.has(row.id))return false;
   if(!query&&section==='Highlights'&&!row.anchor&&!row.note)return false;
   if(section==='Notes'&&!row.note||section==='PDFs'&&row.source!=='pdf')return false;
   if(section==='Later'&&!row.later||section==='Unread'&&!row.unread||section==='Images'&&!row.image)return false;
   if(section==='Images'&&album&&!(row.collections||[row.collection]).includes(album))return false;
   return !narrowed||matchesFilters(row,filters);
 }),[find,section,query,filters,narrowed,album,imported]);
 const pages=useMemo(()=>grouped?annotatedPages(matches):[],[grouped,matches]);
 const total=grouped?pages.length:matches.length;
 const blocks=useMemo(()=>grouped||section==='Words'?[]:highlightBlocks(matches),[matches,grouped,section]);
 const grid=section==='Images'||view==='grid';
 const card=(row:Annotation,insidePage=false)=><Card key={row.id} grid={grid} insidePage={insidePage}
   row={row} rows={rows} reload={reload} reading={()=>read(row)}
   select={selecting?(checked=>setSelected(old=>checked?[...new Set([...old,row.id])]:old.filter(id=>id!==row.id))):undefined}
   selected={selected.includes(row.id)}/>;
 function choose(next:Section){if(browse)browseButton.current?.focus();showBrowse(false);setImported(undefined);if(categoryFor(location.hash))history.replaceState(null,'',location.pathname);setScreen('library');setSelected([]);selectMode(false);showStudy(false);setSection(next);setAlbum('');setLimit(48);setQuery('');setFilters(emptyFilters())}
 function preferences(category:Preference){
   showBrowse(false);
   if(!categoryFor(location.hash))libraryScroll.current=window.scrollY;
   if(hashFor(category)!==location.hash)history.pushState(null,'',hashFor(category));
   setPreference(category);setScreen('preferences');window.scrollTo(0,0);
 }
 function workspace(next:'PDF'|'Classroom'|'Outlines'|'Organize',selectedIds:string[]=[]){
   showBrowse(false);
   if(next==='Outlines')setOutlineSelection(selectedIds);
   setOpened(prior=>prior.includes(next)?prior:[...prior,next]);
   setScreen(next);window.scrollTo(0,0);
   requestAnimationFrame(()=>{const details=document.querySelector<HTMLDetailsElement>('.workspace:not([hidden]) > details');if(details)details.open=true});
 }
 const [names,setNames]=useState({tags:[] as string[],collections:[] as string[]});
 useEffect(()=>{
  let active=true;
  void Promise.all([getSetting<string[]>('collections'),getSetting<string[]>('library-tags')]).then(([collections,tags])=>{
   if(active)setNames({collections:collections||[],tags:tags||[]});
  }).catch(()=>setError('Unable to load saved tags and collections.'));
  return ()=>{active=false};
 },[screen,rows]);
 const paths=useMemo(()=>[...new Set([...names.collections,...rows.flatMap(r=>r.collections||[r.collection||'']).filter(Boolean)])],[rows,names]);
 const available=useMemo(()=>[...new Set([...names.tags,...rows.flatMap(row=>row.tags)])].sort(),[rows,names]);
 const outlineRows=useMemo(()=>outlineSelection.length?rows.filter(row=>outlineSelection.includes(row.id)):rows,[rows,outlineSelection]);

 const extras=useMemo(()=><>
   <div hidden={screen!=='PDF'} class="workspace"><Pdf reload={reload} onFile={()=>workspace('PDF')}/></div>
   <div hidden={screen!=='Outlines'} class="workspace">{opened.includes('Outlines')&&<Outline rows={outlineRows} selection={!!outlineSelection.length}/>}</div>
   <div hidden={screen!=='Organize'} class="workspace">{screen==='Organize'&&<Organize rows={rows} reload={reload}/>}</div>
   <div hidden={screen!=='Classroom'} class="workspace">{opened.includes('Classroom')&&<Classroom rows={rows}/>}</div>
   <div class="preference-area" hidden={screen!=='preferences'}>
     <SettingsNav category={preference} go={preferences}/>
     <section class="preference-content" aria-label={preference}>
       <h2>{preference}</h2>
       {prefError&&<output role="alert">{prefError}</output>}
       {screen==='preferences'&&<Settings category={preference} go={preferences} profile={profile}
        automatic={automatic} changeAutomatic={value=>{
           setAutomatic(value);preferenceError('');
           void extensionApi.storage.local.set({automatic:value}).catch(()=>{setAutomatic(!value);preferenceError('Could not update highlight display.')});
        }} colorKey={<ColorKeyEditor rows={rows} settings={settings}/>}/>}
       <div hidden={preference!=='Import & export notes'}>
         <TransferSettings rows={rows} selected={selected} onChange={reload} viewImported={ids=>{choose('All');setImported(new Set(ids));reload()}}/>
         {!extension&&<Bookmarklet reload={reload}/>}
       </div>
       <div hidden={preference!=='Backups & sync'}><BackupSettings reload={reload} active={screen==='preferences'&&preference==='Backups & sync'}/></div>
       {preference==='Dictionaries'&&<Study mode="dictionaries"/>}
       <div class="connection-settings" hidden={preference!=='Account & devices'}>{!pilot&&<Account reload={reload} onProfile={setProfile}/>}</div>
       {extension&&!pilot&&<div class="connection-settings" hidden={preference!=='Integrations'}>
         {screen==='preferences'&&preference==='Integrations'&&<Study mode="anki-settings"/>}
         {screen==='preferences'&&preference==='Integrations'&&<Companion rows={rows} reload={reload}/>}
         <Readwise reload={reload}/><Sources reload={reload}/><Maintenance rows={rows} reload={reload}/>
       </div>}
     </section>
   </div>
 </>,[screen,preference,rows,reload,automatic,settings.key,settings.ready,settings.status,settings.error,opened,outlineRows,outlineSelection,profile,selected,prefError]);
 const selectedRows=rows.filter(row=>selected.includes(row.id));
 if(reading)return <main class="library-app"><NotesView rows={rows} row={reading} close={()=>read(undefined)}/></main>;
 return <main class={'library-app'+(screen==='preferences'?' settings-open':screen==='library'?' library-home':'')} onKeyDown={event=>{
   if(browse&&event.key==='Escape'&&!event.defaultPrevented&&!event.isComposing&&!(event.target instanceof HTMLInputElement)){
     showBrowse(false);browseButton.current?.focus();event.preventDefault();
   }
 }}>
  <header class="masthead">
   {screen==='preferences'?<div class="settings-path">
    <button ref={home} type="button" class="settings-home" aria-label="Home — Back to library" aria-keyshortcuts="Escape" title="Back to library (Esc)" onClick={closeSettings}>
     <House aria-hidden="true" size={16} strokeWidth={1.9}/>Home
    </button>
    <ChevronRight class="path-divider" aria-hidden="true" size={14}/>
    <h1>Settings</h1>
   </div>:<>
   {screen==='library'&&<button class="browse-library" ref={browseButton} aria-label="Browse library" title="Browse library" aria-controls="shelf" aria-expanded={browse} onClick={()=>showBrowse(!browse)}><PanelLeft/></button>}
   <a class="brand" href="./library.html" onClick={e=>{e.preventDefault();choose('Highlights')}}><img class="quill" alt="" src="./quill.svg"/>{PRODUCT_NAME}</a>
   {screen==='library'?<>
    <div class="quick-search"><QueryBar rows={rows} query={query} input={search} settings={settings} filters={filters} change={next=>{if(section==='Words')setSection('All');filter(next)}} update={value=>{setImported(undefined);setQuery(value);setLimit(48);if(value&&!grouped)setSection('All')}}/></div>
    <LibraryAdd show={url=>{choose('All');filter({...emptyFilters(),criteria:{page:url}});reload()}}
      upload={()=>document.querySelector<HTMLInputElement>('.pdf-viewer input[type=file]')?.click()}/>
    <button ref={gear} class="open-preferences" title="Settings" aria-label="Settings" onClick={()=>preferences('General')}><Gear/></button>
   </>:<button onClick={()=>{setScreen('library');if(location.hash)history.replaceState(null,'',location.pathname)}}><ArrowLeft/>Back to library</button>}
   </>}
  </header>
  {extras}
  <div class="library-layout" hidden={screen!=='library'}>
  <nav id="shelf" class="shelf" aria-label="Library" data-open={browse?'true':'false'}>
   <div class="shelf-label">Library</div>
   {(Object.keys(sections) as Section[]).filter(name=>(name!=='Images'||rows.some(r=>r.image))&&(name!=='PDFs'||rows.some(r=>r.source==='pdf'))).map(name=>{
     const Icon=sections[name];
     return <button key={name} aria-pressed={section===name} onClick={()=>choose(name)}><Icon aria-hidden="true"/>{name==='All'?'All saves':name==='Later'?'Read later':name}</button>
   })}
   <div class="shelf-label">Organize</div>
   <details><summary><Folder/>Collections</summary>
     {paths.map(path=><button key={path} onClick={()=>{choose('All');filter({...emptyFilters(),criteria:{collection:path}})}}>{path}</button>)}
     <QuickCreate kind="collection" reload={reload}/>
     <button onClick={()=>workspace('Organize')}>Manage collections</button>
   </details>
   <details><summary><Tags/>Tags</summary>
     {available.map(tag=><button key={tag} onClick={()=>{choose('All');filter({...emptyFilters(),tags:[tag]})}}>{tag}</button>)}
     <QuickCreate kind="tag" reload={reload}/>
     <button onClick={()=>workspace('Organize')}>Manage tags</button>
   </details>
   <button onClick={()=>workspace('Outlines')}><ListTree/>Outlines</button>
   <button onClick={()=>workspace('Classroom')}><GraduationCap/>Classroom</button>
   <PinnedSearches settings={settings} open={value=>{choose('All');setQuery(value)}}/>
  </nav>
  <div class="library-feed">
  {extension&&!pilot&&<Capture reload={reload}/>}
  <div class="title"><div class="view-heading"><h1>{section==='All'?'All saves':section==='Later'?'Read later':section}</h1>
    {section!=='Words'&&!loading&&!error&&total>0&&<span class="count" role="status">{total.toLocaleString()+' '+(grouped?'page':'annotation')+(total===1?'':'s')}</span>}</div>
    {section!=='Words'&&!grouped&&<button class="choose-items" onClick={()=>{selectMode(!selecting);setSelected([]);showStudy(false)}}>{selecting?'Cancel':'Select'}</button>}
    {!grouped&&section!=='Words'&&<div class="views">{Object.entries({list:List,compact:Rows3,grid:Grid2x2}).map(([name,Icon])=>
     <button key={name} title={name[0]!.toUpperCase()+name.slice(1)+' view'} aria-label={name+' view'} aria-pressed={view===name} onClick={()=>{setView(name);localStorage.setItem('view',name)}}><Icon/></button>)}</div>}
  </div>
  {section==='Words'?<Study mode="words" onSettings={()=>preferences('Dictionaries')}/>:<>
  {imported&&<button onClick={()=>setImported(undefined)}>Imported notes · Show all saves</button>}
  <div class="controls feed-controls">
   {selecting&&<><span>{selected.length} selected</span>
    {!!selected.length&&<><Share rows={rows} selectedIds={selected}/><button onClick={()=>workspace('Outlines',selected)}>Outline or bibliography</button><button onClick={()=>showStudy(!study)}>Anki</button></>}
   </>}
   {section==='Images'&&<select aria-label="Image album" value={album} onChange={e=>setAlbum(e.currentTarget.value)}>
     <option value="">All images</option>
     {[...new Set(rows.filter(row=>row.image).flatMap(row=>row.collections||[row.collection]).filter(Boolean))].map(name=><option key={name}>{name}</option>)}
   </select>}
  </div>
  {study&&selected.length>0&&<Study mode="anki" rows={selectedRows} onClose={()=>showStudy(false)}/>}
  {narrowed&&<FilterChips filters={filters} change={filter}/>}
  {error?<p role="alert">{error}</p>:loading?<p role="status">Loading…</p>:!total&&
   <div class="home-empty">
    <div class="empty-symbol" aria-hidden="true"><Highlighter/></div>
    <p class="count" role="status">{query||narrowed?'No matches':grouped?'No annotated pages':'No annotations'}</p>
    {narrowed?<button onClick={()=>filter(emptyFilters())}>Clear filters</button>:
     query?<button onClick={()=>{setQuery('');search.current?.focus()}}>Clear search</button>:
     rows.length?<button onClick={()=>choose('All')}>Show all saves</button>:
     <p>Select text on a page and choose a color to save your first highlight.</p>}
   </div>}
  {grouped?<AnnotatedPages pages={pages.slice(0,limit)} filter={domain=>filter({...filters,criteria:{...filters.criteria,domain}})}/>:
    <div class={'results '+(section==='Images'?'grid':view)}>
      {blocks.slice(0,limit).map(block=>block.items.length===1?card(block.items[0]!):
        <HighlightPage key={block.key} items={block.items} grid={grid} reload={reload} passage={row=>card(row,true)}/>)}
    </div>}
  {(grouped?total:blocks.length)>limit&&<button onClick={()=>setLimit(limit+48)}>More</button>}
  </>}
  <Coffee/>
  </div></div>
 </main>;
}
render(<VaultGate><Library/></VaultGate>,document.getElementById('app')!);
if(!extension&&'serviceWorker' in navigator){
 void navigator.serviceWorker.register('./sw.js').catch(error=>console.error('Offline cache failed',error));
}
