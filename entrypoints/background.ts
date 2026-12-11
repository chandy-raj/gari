// SPDX-License-Identifier: AGPL-3.0-or-later
import {toggleStoredReaction} from '../lib/reactions-store';
import {coffee,recordHighlight} from '../lib/support';
import {inspectWatches,watchPermission} from '../lib/watch';
import {defaults,excludes} from '../lib/site-access';
import {trimSymbol} from '../lib/symbol-text';
import {openPanel,closePanel} from '../lib/native-panel';
import {backup} from '../lib/backup';
import {saveBoxedWord} from '../lib/study-storage';
import {suppressPrivate} from '../lib/companion-client';
import {menus} from '../lib/menu';
import {syncStars,checkStarReleases} from '../lib/github-stars';
import {readwiseTick,saveToReader,sendToReadwise} from '../lib/readwise.ts';
import { browser } from 'wxt/browser';
import { db, isVaultLocked, onVaultLock } from '../lib/db';
import type { Request } from '../lib/messages';
import {validMemory} from '../lib/memory-data';
import { colors, pageUrl } from '../lib/model';

async function handle(message: Request, sender: { url?: string }) {
  if(await isVaultLocked())throw Error('Unlock Gari in the library.');
  const local = sender.url?.startsWith(browser.runtime.getURL('/'));
  const url = !local && sender.url ? pageUrl(sender.url) : undefined;
  if (message.kind === 'list') {
    if (!local) throw new Error('Open the library to see all annotations.');
    return db.annotations.orderBy('created').reverse().toArray();
  }
  if (message.kind === 'page') {
    const requested = pageUrl(message.url);
    if (url && url !== requested) throw new Error('Page mismatch.');
    return db.annotations.where('url').equals(requested).sortBy('created');
  }
  if (message.kind === 'reaction') {
    if(!url)throw Error('Open the page to react.');
    return [await toggleStoredReaction(message.id,message.name,url)];
  }
  if (message.kind === 'add') {
    const row = message.row;
    if (row.memory !== undefined || pageUrl(row.url) !== row.url || (url && url !== row.url) || !colors.includes(row.color)) {
      throw new Error('Invalid annotation.');
    }
    await db.annotations.add(row);
    if(row.mark==='box')await saveBoxedWord(row).catch(()=>undefined);
    if (coffee && row.anchor && !browser.runtime.getManifest().version_name?.endsWith(' pilot')) {
      // Optional support state must never turn a successful save into an error.
      await recordHighlight().catch(() => undefined);
    }
    return [row];
  }
  if (message.kind === 'memory') {
    if (sender.url?.split('?')[0] !== browser.runtime.getURL('/sidebar.html') || (message.memory !== null && !validMemory(message.memory))) {
      throw Error('Invalid memory image.');
    }
    return db.transaction('rw', db.annotations, async () => {
      const row = await db.annotations.get(message.id);
      if (!row?.anchor || (row.private && message.memory?.kind === 'openverse')) throw Error('Image unavailable.');
      if (message.memory) row.memory = message.memory;
      else delete row.memory;
      row.updated = new Date().toISOString();
      await db.annotations.put(row);
      return [row];
    });
  }
  if(message.kind==='sticky-layout'){
    const layout=message.layout;
    if(!url||!layout||![layout.x,layout.y,layout.width,layout.height,layout.offsetX??0,layout.offsetY??0].every(Number.isFinite)
      ||layout.width<248||layout.width>720||layout.height<172||layout.height>900||typeof layout.minimized!=='boolean'
      ||typeof message.orphaned!=='boolean'||(layout.paragraph&&typeof layout.paragraph.quote?.exact!=='string'))throw Error('Invalid sticky position.');
    return db.transaction('rw',db.annotations,async()=>{
      const row=await db.annotations.get(message.id);
      if(!row?.sticky||row.url!==url)throw Error('Sticky unavailable.');
      row.sticky=layout;
      row.orphaned=message.orphaned;
      row.updated=new Date().toISOString();
      await db.annotations.put(row);
      return [row];
    });
  }
  if (message.kind !== 'edit' && message.kind !== 'remove') throw new Error('Unknown request.');
  if(message.kind==='edit' && message.changes.private===true){
    if(!local)throw Error('Use the sidebar or library to change privacy.');
    await suppressPrivate(message.id).catch(()=>{throw Error('Reconnect the companion to withdraw this item first.');});
  }
  return db.transaction('rw', db.annotations, async () => {
    const row = await db.annotations.get(message.id);
    if (!row || (url && url !== row.url)) throw new Error('Annotation unavailable.');
    if (message.kind === 'remove') {
      await db.annotations.delete(row.id);
      return [];
    }
    const { note, tags, collection, title, description, color, later, unread } = message.changes;
    if(typeof message.changes.private==='boolean')row.private=message.changes.private;
    if(!url&&row.mark==='arrow'&&typeof message.changes.arrowLabel==='string')row.arrowLabel=message.changes.arrowLabel.slice(0,200);
    if(!url&&row.mark==='symbol'){
      if(typeof message.changes.symbol==='string')row.symbol=trimSymbol(message.changes.symbol);
      if(typeof message.changes.meaning==='string')row.meaning=message.changes.meaning.slice(0,80);
    }
    if(title !== undefined) row.title=title;
    if(description !== undefined) row.description=description;
    if(color && colors.includes(color)) row.color=color;
    if(later !== undefined) row.later=later;
    if(unread !== undefined) row.unread=unread;
    row.updated=new Date().toISOString();
    if (note !== undefined) row.note = note;
    if (tags !== undefined) row.tags = tags;
    if (collection !== undefined) row.collection = collection;
    if (message.changes.collections !== undefined) row.collections = message.changes.collections;
    await db.annotations.put(row);
    return [row];
  });
}

let pendingWatch:Promise<void>|undefined;
async function checkWatched(){
  if(pendingWatch)return pendingWatch;
  pendingWatch=(async()=>{
    if(await isVaultLocked()||(await browser.storage.local.get('checkLinks')).checkLinks!==true)throw Error('Checks paused.');
    const permitted=async(raw:string)=>{
      const permission=watchPermission(raw);
      if(!permission||await isVaultLocked())return false;
      const settings=await browser.storage.local.get(['excludedSites','trustedSites','checkLinks']);
      const host=new URL(raw).hostname;
      if(settings.checkLinks!==true||excludes(host,Array.isArray(settings.excludedSites)?settings.excludedSites:[]))return false;
      if(excludes(host,defaults)&&!(Array.isArray(settings.trustedSites)&&settings.trustedSites.includes(host)))return false;
      return browser.permissions.contains({origins:[permission]});
    };
    await inspectWatches(true,permitted);
    if(!await isVaultLocked()&&(await browser.storage.local.get('checkLinks')).checkLinks===true)await checkStarReleases(true);
  })().finally(()=>{pendingWatch=undefined});
  return pendingWatch;
}

export default defineBackground(() => {
  // Chrome must dispatch the action click to grant activeTab for a user-requested
  // screenshot. The automatic side panel toggle consumes that click instead.
  const openWindows = new Set<number>();
  const togglePanel=(tabId:number,windowId:number)=>
    openWindows.has(windowId)&&typeof browser.sidePanel?.close==='function'
      ?closePanel(windowId):openPanel(tabId,windowId);
  browser.action?.onClicked.addListener(tab=>{
    if(tab.id !== undefined) void togglePanel(tab.id,tab.windowId).catch(()=>undefined);
  });
  void browser.sidePanel?.setPanelBehavior?.({openPanelOnActionClick:false}).catch(()=>undefined);
  const panels = browser.sidePanel as unknown as {
    onOpened?: {addListener:(cb:(data:{windowId:number})=>void)=>void};
    onClosed?: {addListener:(cb:(data:{windowId:number})=>void)=>void};
  } | undefined;
  panels?.onOpened?.addListener(({windowId})=>openWindows.add(windowId));
  panels?.onClosed?.addListener(({windowId})=>openWindows.delete(windowId));
  void browser.runtime.getContexts?.({}).then(contexts=>{
    for (const ctx of contexts) if(ctx.contextType==='SIDE_PANEL')openWindows.add(ctx.windowId);
  }).catch(()=>undefined);
  const jumps = new Map<number,{id:string;url:string;expires:number}>();
  browser.tabs.onRemoved.addListener(tabId=>jumps.delete(tabId));
  const vaultChange=(locked:boolean)=>{
    if(locked) jumps.clear();
    void browser.storage.local.set({gariLocked:locked});
    if(locked)void browser.tabs.query({}).then(tabs=>Promise.all(tabs.map(tab=>tab.id&&browser.action?.setBadgeText({tabId:tab.id,text:''}))));
  };
  onVaultLock(vaultChange);
  void isVaultLocked().then(vaultChange);
  const pilot=browser.runtime.getManifest().version_name?.endsWith(' pilot');
  menus();
  const dailyBackup=async()=>{
    if(!await isVaultLocked()&&(await browser.storage.local.get('dailyBackups')).dailyBackups!==false)await backup();
  };
  if(browser.alarms){
    const scheduleBackup=async()=>{
      if(!await browser.alarms.get('daily-backup'))await browser.alarms.create('daily-backup',{periodInMinutes:1440});
      await dailyBackup();
    };
    browser.runtime.onStartup.addListener(()=>void scheduleBackup().catch(()=>undefined));
    browser.runtime.onInstalled.addListener(()=>void scheduleBackup().catch(()=>undefined));
    browser.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='daily-backup')void dailyBackup().catch(()=>undefined)});
  }
  if(!pilot){
    const resumeSources=async()=>{
      if(!await browser.alarms.get('readwise-sync'))await browser.alarms.create('readwise-sync',{periodInMinutes:1});
      await Promise.allSettled([readwiseTick(),syncStars()]);
    };
    browser.runtime.onInstalled.addListener(()=>void resumeSources().catch(()=>undefined));
    browser.runtime.onStartup.addListener(()=>void resumeSources().catch(()=>undefined));
    browser.alarms.onAlarm.addListener(alarm=>{
      if(alarm.name==='readwise-sync')void Promise.allSettled([readwiseTick(),syncStars()]);
    });
    const schedule=async()=>{
      const settings=await browser.storage.local.get('checkLinks');
      if(settings.checkLinks===true){
        if(!await browser.alarms.get('weekly-links'))await browser.alarms.create('weekly-links',{periodInMinutes:7*24*60});
      }else await browser.alarms.clear('weekly-links');
    };
    browser.storage.onChanged.addListener(changes=>{if(changes.checkLinks)void schedule()});
    browser.runtime.onStartup.addListener(()=>void schedule());
    browser.alarms.onAlarm.addListener(async alarm=>{
      if(alarm.name==='weekly-links')await checkWatched().catch(()=>undefined);
    });
  }
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== browser.runtime.id || !sender.url) return false;
    // Chrome keeps the injection-time sender URL on same-document navigation.
    // Use only the browser-reported top tab, and never cross an origin or frame.
    if (sender.frameId === 0 && sender.tab?.url &&
        /^https?:/.test(sender.url) && new URL(sender.tab.url).origin === new URL(sender.url).origin) {
      sender.url = sender.tab.url;
    }
    if(message?.kind==='open-annotation' && sender.url.split(/[?#]/)[0] === browser.runtime.getURL('/library.html')){
      void (async()=>{
        if(await isVaultLocked())throw Error('Unlock the library first.');
        const row=await db.annotations.get(message.id);
        if(!row)throw Error('This annotation is unavailable.');
        const url=pageUrl(row.url);
        // Keep all private identifiers out of navigation, history and referrers.
        const tab=await browser.tabs.create({url:'about:blank'});
        if(tab.id===undefined)throw Error('Could not open a new tab.');
        jumps.set(tab.id,{id:row.id,url,expires:Date.now()+30000});
        await browser.tabs.update(tab.id,{url});
      })().then(()=>respond({ok:true}),()=>respond({ok:false,error:'Could not open the saved page.'}));
      return true;
    }
    if(!pilot&&message?.kind==='checkWatched'&&sender.url.split(/[?#]/)[0]===browser.runtime.getURL('/library.html')){
      void checkWatched().then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }
    if(message?.kind==='reattach'&&sender.tab?.id){
      const url=pageUrl(sender.url);
      void db.transaction('rw',db.annotations,async()=>{
        const row=await db.annotations.get(message.id);
        const anchor=message.anchor;
        if(!row?.anchor||row.url!==url||!anchor?.quote?.exact||!Number.isInteger(anchor.position?.start))throw Error('Invalid passage');
        row.anchor=anchor;row.orphaned=false;row.updated=new Date().toISOString();
        if(row.sticky?.paragraph)row.sticky.paragraph=anchor;
        await db.annotations.put(row);
      }).then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }
    if(message?.kind==='locations'&&sender.tab?.id&&Array.isArray(message.states)){
      const url=pageUrl(sender.url);
      void db.transaction('rw',db.annotations,async()=>{
        for(const item of message.states){
          const row=await db.annotations.get(item.id);
          if(row?.url===url&&row.anchor&&typeof item.orphaned==='boolean'&&!!row.orphaned!==item.orphaned)
            await db.annotations.update(row.id,{orphaned:item.orphaned});
        }
      }).then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }
    if(message?.kind==='capture'&&sender.tab?.id){
      const tab=sender.tab;
      const url=pageUrl(sender.url);
      void (async()=>{
        const active=async()=> (await browser.tabs.query({active:true,windowId:tab.windowId}))[0]?.id===tab.id;
        if(!await active())throw Error('Return to the original tab.');
        const image=await browser.tabs.captureVisibleTab(tab.windowId,{format:'png'});
        if(!await active())throw Error('Capture discarded after tab switch.');
        const id=crypto.randomUUID();
        await db.captures.where('created').below(Date.now()-3600000).delete();
        await db.captures.add({id,url,title:tab.title||url,image,created:Date.now()});
        try{await browser.tabs.create({url:browser.runtime.getURL('/library.html')+'?capture='+id})}
        catch(error){await db.captures.delete(id);throw error}
      })().then(()=>respond({ok:true}),error=>respond({ok:false,error:String(error)}));
      return true;
    }
    if(!pilot&&(message?.kind==='reader'||message?.kind==='readwise')&&sender.tab?.id){
      const source=sender.url;
      void (async()=>{
        const row=await db.annotations.get(message.id);
        if(!row||row.private||pageUrl(source)!==row.url)throw Error('Choose a non-private item on this page.');
        return message.kind==='reader'?saveToReader(row.id):sendToReadwise(row.id);
      })().then(result=>respond({ok:true,...result}),error=>respond({ok:false,error:error instanceof Error?error.message:'Readwise unavailable.'}));
      return true;
    }
    if(message?.kind==='panel-auto' && sender.tab?.id){
      // The browser may require a gesture. Never steal focus with a tab fallback.
      if(!browser.sidePanel?.open)return false;
      const tab = sender.tab;
      void (async()=>{
        if(!tab.active || await isVaultLocked())return;
        const host = new URL(sender.url!).hostname;
        const state = await browser.storage.local.get('readingSites');
        if(!(state.readingSites as Record<string,{open:boolean}>|undefined)?.[host]?.open)return;
        if(!(await db.annotations.where('url').equals(pageUrl(sender.url!)).toArray()).length)return;
        await browser.sidePanel.open({windowId:tab.windowId});
      })().then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }
    if(message?.kind==='panel-toggle'&&sender.tab?.id){
      const {windowId,id}=sender.tab;
      void togglePanel(id,windowId).then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }
    if(message?.kind==='panel-open'&&sender.tab?.id){
      void openPanel(sender.tab.id,sender.tab.windowId).then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }
    if(message?.kind==='panel-update')return false;
    if(message?.kind==='google'&&sender.tab?.id&&typeof message.text==='string'&&message.text.trim()){
      void browser.tabs.create({url:'https://www.google.com/search?q='+encodeURIComponent(message.text)}).then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }
    if(message?.kind==='context'){
      void browser.contextMenus?.update('dictionary',{visible:!!message.word}).catch(()=>undefined);
      for(const id of ['edit','change','remove']) void browser.contextMenus?.update(id,{visible:!!message.inside});
      return false;
    }
    if(message?.kind==='open'){
      void browser.tabs.create({url:browser.runtime.getURL('/library.html')+(message.section==='Images'?'?view=images':'?q='+encodeURIComponent(message.query||''))});
      return false;
    }
    if(message?.kind==='link' && sender.tab?.id){
      const url=pageUrl(message.url);
      void db.annotations.add({id:crypto.randomUUID(),url,title:url,note:'',tags:[],color:'ochre',created:new Date().toISOString(),later:message.later,unread:true}).then(()=>respond({ok:true}),()=>respond({ok:false}));
      return true;
    }

    void handle(message, sender).then(
      rows => {
        const tabId = sender.tab?.id;
        const pending = tabId && message.kind==='page' ? jumps.get(tabId) : undefined;
        if(tabId && pending)jumps.delete(tabId);
        const jumpId = pending && pending.expires > Date.now() && rows.some(row=>row.id===pending.id && row.url===pending.url) ? pending.id : undefined;
        respond({ok:true,rows,jumpId});
        if((message.kind==='add' && (message.row.image||message.row.reactions)) || message.kind==='remove' || message.kind==='reaction'){
          void browser.runtime.sendMessage({kind:'library-change'}).catch(()=>undefined);
        }
        if(sender.tab?.id && message.kind==='page'){
          const tabId=sender.tab.id;
          const count=rows.filter(row=>row.anchor).length;
          void browser.action?.setBadgeText({tabId,text:count?String(count):rows.length?'✓':''});
          void browser.action?.setBadgeBackgroundColor({tabId,color:'#456044'});
        }
      },
      (error: unknown) => respond({ ok: false, error: error instanceof Error ? error.message : 'Storage failed.' }),
    );
    return true;
  });
});
