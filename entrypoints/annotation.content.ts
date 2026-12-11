// SPDX-License-Identifier: AGPL-3.0-or-later
import {groupReactions,isHighlight} from '../lib/reactions';
import {imageChanged,imageHelp,readImage,visibleImageBox,type ImageBox} from '../lib/image-clip';
import {colorName} from '../lib/palette';
import {singleWord} from '../lib/study-word';
import {markLayer} from '../lib/draw-marks';
import {glyphs,markNames,type MarkFields} from '../lib/marks';
import {memoryMarkers} from '../lib/memory-margin';
import {allowedSite} from '../lib/site-access';
import {contentId} from '../lib/content-id';
import {stickyFrames} from './sticky/frames';
import {bindTheme} from '../lib/theme';
import {PRODUCT_NAME} from '../lib/brand';
import { extractSnapshot } from '../lib/privacy';
import "../lib/highlights.css";
import { browser } from 'wxt/browser';
import {annotationIcons as icons} from '../lib/annotation-icons';
import { capture, passageIndex } from '../lib/anchor';
import { request } from '../lib/messages';
import { colors, pageUrl, type Annotation, type Color } from '../lib/model';
import styles from '../lib/page.css?inline';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  async main(){
    if(!await allowedSite().catch(()=>false)){
      browser.runtime.onMessage.addListener((message,sender,respond)=>{
        if(message?.action==='panel-data' && sender.id===browser.runtime.id &&
            sender.url?.split(/[?#]/)[0]===browser.runtime.getURL('/sidebar.html')){
          respond({blocked:browser.extension?.inIncognitoContext?'private':'excluded'});
        }
        return false;
      });
      return;
    }
    const host = document.createElement('div');
    bindTheme(host,true);
    host.dataset.gari = '';
    for (const name of ['Nunito','Montserrat'] as const) {
      const font = new FontFace('Gari'+name, 'url('+browser.runtime.getURL(name==='Nunito'?'/fonts/Nunito.woff2':'/fonts/Montserrat.woff2')+')',{weight:'200 900'});
      void font.load().then(face=>document.fonts.add(face)).catch(()=>undefined);
    }
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.role = 'toolbar';
    bar.ariaLabel = PRODUCT_NAME+' annotation tools';
    bar.hidden = true;
    let lastColor:Color='ochre';
    let saving=false;
    const status = document.createElement('output');
    status.className = 'status';
    status.hidden = true;
    shadow.append(style, bar, status);
    document.documentElement.append(host);

    let selection: Range | undefined;
    let selectedUrl = '';
    let activeMark = '';
    let queuedJump = '';
    let automatic = true;
    let autoOpened = '';
    let readingSites: Record<string, {show?: boolean;open?: boolean}> = {};
    const siteChoice = () => readingSites[location.hostname.toLowerCase()];
    function remember(range?: Range) {
      selection = range?.cloneRange();
      selectedUrl = selection ? pageUrl(location.href) : '';
    }
    function verifySelection(){
      if(selection && (selectedUrl !== pageUrl(location.href) || !selection.commonAncestorContainer.isConnected || selection.collapsed)){
        remember();bar.hidden=true;
      }
    }
    let rows: Annotation[] = [];
    let visible = true;
    const actions = ['h', 'n', 's', 'l', 'b', 't', 'i', 'j', 'k'];
    let bindings: Record<string, string> = {};
    function readShortcuts(value: unknown) {
      const saved = value && typeof value === 'object' ? value as Record<string, unknown> : {};
      bindings = {search:typeof saved.search==='string'&&/^[a-z]$/.test(saved.search)?saved.search:'k'};
      for (const action of actions) {
        const letter = saved[action];
        bindings[action] = typeof letter === 'string' && /^[a-z]$/.test(letter) ? letter : action;
      }
    }
    readShortcuts({});
    let contextId: string|undefined;
    let contextImage: HTMLImageElement|undefined;
    let pendingImage: {element:HTMLImageElement;source:string;url:string;token:string;box:ImageBox}|undefined;
    let lastTouch = 0;
    const pins = document.createElement('div');
    shadow.append(pins);
    function renderPins(){
      pins.replaceChildren();
      for(const row of rows){
        if(row.sticky || row.pin===undefined || !row.note)continue;
        const pin=button('Note',()=>sidebar('note', row.id));
        pin.className='pin';
        pin.style.top=Math.round(row.pin*Math.max(1,document.documentElement.scrollHeight))+'px';
        pins.append(pin);
      }
    }
    window.addEventListener('resize',renderPins);
    let contextPoint: {x:number;y:number;url:string} | undefined;
    document.addEventListener('contextmenu',event=>{
      if(!event.isTrusted)return;
      bar.hidden=true;
      pendingImage=undefined;
      contextPoint={x:event.clientX+scrollX,y:event.clientY+scrollY,url:location.href};
      contextImage=event.composedPath().find((target):target is HTMLImageElement=>target instanceof HTMLImageElement);
      contextId=[...results].find(([,range])=>[...range.getClientRects()].some(r=>event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom))?.[0];
      void browser.runtime.sendMessage({kind:'context',inside:!!contextId,word:!!singleWord(document.getSelection()?.toString()||'')});
    },true);
    let loadedUrl = '';
    let generation = 0;
    const results = new Map<string, Range>();
    let timer: number | undefined;
    const report = (message: string) => {
      clearTimeout(timer);
      if(message==='Saved'||message==='Saved to Images'||message==='Added to Later'||/^\d+ of \d+$/.test(message)) timer=window.setTimeout(()=>{status.hidden=true},2400);
      const label=document.createElement('span');label.textContent=message;status.replaceChildren(label);
      status.hidden = !message;
    };
    function disconnected() {
      try { return !browser.runtime.id; } catch { return true; }
    }
    const reconnect = 'Refresh this page to reconnect Gari.';
    const fail = (error: unknown) => {
      if(disconnected() || /extension context invalidated/i.test(String(error))){
        bar.hidden=true;
        report(reconnect);
        return;
      }
      if(error instanceof Error&&error.message==='Save failed')return;
      report(error instanceof Error ? error.message : 'Gari failed.');
    };
    const floating = stickyFrames(shadow,{rows:()=>rows,refresh,sidebar:updatePanel,report,fail});
    async function addSticky(point?: {x:number;y:number}){
      const live = document.getSelection();
      const range = live?.rangeCount && !live.isCollapsed && live.toString().trim() ? live.getRangeAt(0) : selection;
      try {
        await floating.add(!point && range && document.body.contains(range.commonAncestorContainer) ? range.cloneRange() : undefined,point);
      } catch (error) {
        if (disconnected() || /Unlock|unavailable on this page/.test(String(error))) throw error;
        report('Could not save. ');
        status.append(button('Retry',()=>{void addSticky(point).catch(fail)}));
        throw new Error('Save failed',{cause:error});
      }
      bar.hidden = true;
      selection = undefined;
      document.getSelection()?.removeAllRanges();
    }
    const button = (label: string, action: () => void) => {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.addEventListener('click', event => { if (event.isTrusted) { if(disconnected())fail(null);else action(); } });
      return control;
    };

    const drawMarks=markLayer(shadow);
    const renderMemories = memoryMarkers(shadow, id => sidebar('memory', id));
    function paint() {
      results.clear();
      renderPins();
      floating.render();
      if (!document.body) return;
      const resolve = rows.some(row=>row.anchor) ? passageIndex(document.body) : undefined;
      for (const color of colors) {
        const matches = rows.flatMap(row => {
          if (!row.anchor || row.color !== color) return [];
          const range = resolve?.(row.anchor);
          if (!range) return [];
          results.set(row.id, range);
          return !row.mark||row.mark==='highlight'?[range]:[];
        });
        if (globalThis.Highlight && CSS.highlights) CSS.highlights.set(`gari-${color}`, new Highlight(...(visible?matches:[])));
      }
      drawMarks(rows,results,visible);
      renderMemories(rows, results, visible);
      if(queuedJump && results.has(queuedJump)){
        const id=queuedJump;queuedJump='';
        requestAnimationFrame(()=>jump(id));
      }
    }

    type Focus='note'|'tag'|'memory'|'dictionary'|'anki'|'marks';
    let pendingFocus: Focus | undefined;
    const delivered = new Set<string>();
    let pendingId:string|undefined;
    let studyText='';
    let panelRevision=0;
    function updatePanel(){
      void browser.runtime.sendMessage({kind:'panel-update',revision:++panelRevision}).catch(()=>undefined);
    }
    function closePanel(){
      pendingFocus=undefined;pendingId=undefined;studyText='';
      void browser.runtime.sendMessage({kind:'panel-update',close:true}).catch(()=>undefined);
    }
    function sidebar(focus?: Focus,id?:string,text='',fromPanel=false){
      delivered.clear();
      pendingFocus=focus;pendingId=id;studyText=text;
      if(fromPanel){bar.hidden=true;return;}
      void browser.runtime.sendMessage({kind:'panel-open'}).then(reply=>{
        if(!reply?.ok)throw Error('Open Gari from the browser toolbar.');
        updatePanel();
      }).catch(fail);
      bar.hidden=true;
    }
    function panelData(consumer='native'){
      const fresh = !delivered.has(consumer);
      const study = pendingFocus==='dictionary'||pendingFocus==='anki';
      const state={
        url:pageUrl(location.href),title:document.title,text:studyText,kindle:location.hostname==='read.amazon.com'&&location.pathname.startsWith('/notebook'),
        rows:rows.map(row=>({...row,hasCopy:!!row.snapshot,hasImage:!!row.image,snapshot:undefined,image:undefined,cover:undefined})),
        located:[...results.keys()],highlights:visible,focus:fresh||study?pendingFocus:undefined,id:fresh||study?pendingId:undefined,revision:panelRevision,
      };
      if(!saving&&pendingFocus!=='dictionary'&&pendingFocus!=='anki'&&(!pendingId||rows.some(row=>row.id===pendingId))){
        delivered.add(consumer);
      }
      return state;
    }
    function jump(id:string){
      activeMark=id;
      const found=results.get(id);
      const rect=found?.getBoundingClientRect();
      if(rect)window.scrollBy({top:rect.top-innerHeight*.4,behavior:'instant'});
      else {const sticky=rows.find(item=>item.id===id)?.sticky;if(sticky)window.scrollTo(0,sticky.y)}
    }
    function step(direction:number){
      const ordered = [...results].sort((a,b)=>a[1].compareBoundaryPoints(Range.START_TO_START,b[1]));
      if(!ordered.length){report('No highlights on this page.');return;}
      const current=ordered.findIndex(([id])=>id===activeMark);
      const index=current<0?(direction===1?0:ordered.length-1):(current+direction+ordered.length)%ordered.length;
      jump(ordered[index]![0]);
      report((index+1)+' of '+ordered.length);
    }
    document.addEventListener('click',event=>{
      if(!event.isTrusted||event.altKey||event.ctrlKey||event.metaKey||event.defaultPrevented||event.composedPath().includes(host)||!document.getSelection()?.isCollapsed)return;
      if(event.target instanceof Element&&event.target.closest('a,button,input,select,textarea,[contenteditable]'))return;
      const found=[...results].find(([,range])=>[...range.getClientRects()].some(r=>event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom));
      if(found&&visible){activeMark=found[0];sidebar('note',found[0]);}
    });

    async function remove(row:Annotation){
      await request({kind:'remove',id:row.id});
      await refresh();
    }
    async function recolor(row:Annotation,color:Color){
      await request({kind:'edit',id:row.id,changes:{color}});
      await refresh();
    }
    async function refresh(updateEditor = true) {
      const current = ++generation;
      const url = pageUrl(location.href);
      if (loadedUrl !== url) {
        rows = [];
        activeMark='';queuedJump='';autoOpened='';
        if(loadedUrl){remember();bar.hidden=true;contextId=undefined;contextImage=undefined;pendingImage=undefined;report('');}
        if(loadedUrl){pendingFocus=undefined;pendingId=undefined;studyText=''}
        loadedUrl = url;
        cancelArrow();
        paint();
      }
      const found = await request({ kind: 'page', url }, id=>{if(current===generation)queuedJump=id});
      if (current !== generation) return;
      rows = groupReactions(found);
      paint();
      if(queuedJump && rows.some(r=>r.id===queuedJump && !r.anchor)){
        jump(queuedJump);queuedJump='';
      }
      if(rows.length && siteChoice()?.open && !document.hidden && autoOpened!==url){
        autoOpened=url;
        void browser.runtime.sendMessage({kind:'panel-auto'}).catch(()=>undefined);
      }
      syncLocations();
      if (updateEditor) updatePanel();
      if(!globalThis.Highlight&&results.size)report('Highlights available in sidebar · Alt+' + bindings.s!.toUpperCase());
    }
    function syncLocations() {
      if(globalThis.Highlight){
        const states=rows.filter(row=>row.anchor&&!!row.orphaned===results.has(row.id)).map(row=>({id:row.id,orphaned:!results.has(row.id)}));
        if(states.length){
          for(const row of rows)if(row.anchor)row.orphaned=!results.has(row.id);
          void browser.runtime.sendMessage({kind:'locations',states}).catch(()=>{});
        }
      }
      if(rows.some(row=>row.anchor&&!results.has(row.id)))report('Unlocated highlight · Alt+' + bindings.s!.toUpperCase());
      else if(status.textContent?.startsWith('Unlocated highlight'))report('');
    }

    async function toggleReaction(id:string,name:string){
      const [updated]=await request({kind:'reaction',id,name});
      await refresh();
      return updated!;
    }
    function matchingHighlight(anchor:NonNullable<Annotation['anchor']>){
        const matches=rows.filter(row=>{
          if(!isHighlight(row)||row.anchor!.quote.exact!==anchor.quote.exact)return false;
          const live=results.get(row.id);
          if(!live)return false;
          const current=capture(document.body,live);
          return current.position.start===anchor.position.start&&current.position.end===anchor.position.end;
        });
        return matches.length===1?matches[0]:undefined;
    }
    async function add(color: Color, focus?: 'note' | 'tag', later = false, bookmark = false, image?:string, fields:MarkFields={},fromPanel=false) {
      verifySelection();
      const anchor = !later && !bookmark && selection ? capture(document.body, selection) : undefined;
      if (!anchor && !focus && !later && !bookmark) throw new Error('Select text first.');
      if(anchor&&!focus&&!fields.mark&&!fields.destination&&!saving){
        // Keep the existing color, notes, tags and identity when reacting to an
        // already highlighted range. A later color choice works in reverse too.
        const match=matchingHighlight(anchor);
        const reaction=fields.reactions?.[0];
        if(match&&(reaction||match.reactions?.length)){
          saving=true;
          try{
            const result=reaction?await toggleReaction(match.id,reaction):await recolor(match,color).then(()=>({...match,color}));
            selection=undefined;bar.hidden=true;cancelArrow();document.getSelection()?.removeAllRanges();
            report('Saved');
            if(reaction)status.append(button('Undo',()=>void toggleReaction(match.id,reaction).then(()=>report('')).catch(fail)));
            return result;
          }finally{saving=false}
        }
      }
      const row: Annotation = {
        id: contentId(), url: pageUrl(location.href), title: document.title,
        created: new Date().toISOString(), color, note: '', tags: [], anchor, ...fields,
        later: later || undefined, unread:later, image,
        pin:!anchor && !bookmark && focus==='note' ? Math.min(.95,(scrollY+80)/Math.max(1,document.documentElement.scrollHeight)) : undefined,
        snapshot: extractSnapshot(document),
      };
      if(saving)throw Error('Still saving…');
      if(anchor&&focus==='note'&&selection){
        const bounds=selection.getBoundingClientRect();
        const block=selection.startContainer.parentElement?.closest('p,li,blockquote,h1,h2,h3,h4,td,div')?.getBoundingClientRect()||bounds;
        row.sticky={x:bounds.right+scrollX,y:bounds.top+scrollY,width:292,height:224,minimized:true,paragraph:anchor,offsetX:block.width+8,offsetY:0};
      }
      saving=true;
      if(focus||(bookmark&&!image))sidebar(focus,row.id,'',fromPanel);
      try{
        await request({kind:'add',row});
      }catch(error){
        pendingId=undefined;pendingFocus=undefined;
        if(disconnected()){fail(error);throw error;}
        report('Could not save. ');
        status.append(button('Retry',()=>{void add(color,focus,later,bookmark,image,fields,fromPanel).catch(fail)}));
        if(error instanceof Error&&error.message.includes('Unlock'))report(error.message);
        throw new Error('Save failed',{cause:error});
      }finally{saving=false}
      if(anchor&&!row.mark){
        lastColor=color;
        void browser.storage.local.set({lastColor:color}).catch(()=>undefined);
      }
      cancelArrow();
      bar.hidden=true;
      selection=undefined;
      document.getSelection()?.removeAllRanges();
      await refresh();
      report(image?'Saved to Images':later?'Added to Later':'Saved');
      if(image)status.append(button('View',()=>void browser.runtime.sendMessage({kind:'open',section:'Images'}).catch(fail)));
      if(image||(!focus&&!bookmark)){
        status.append(button('Undo',()=>{void remove(row).then(()=>report('')).catch(fail)}));
      }
      return row;
    }
    function toolbarIcon(d:string){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 24 24');
      svg.setAttribute('aria-hidden','true');
      const path=document.createElementNS(svg.namespaceURI,'path');
      path.setAttribute('d',d);
      svg.append(path);
      return svg;
    }
    function tool(label:string,icon:keyof typeof icons,action:()=>void){
      const node=button('',action);
      node.title=label;node.ariaLabel=label;node.className='tool';
      node.append(toolbarIcon(icons[icon]));bar.append(node);return node;
    }
    const highlighter=tool('Highlight','highlight',()=>{void add(lastColor).catch(fail)});
    for(const color of colors){
      const control=button('',()=>{void add(color).catch(fail)});
      control.className='dot '+color;
      control.title=control.ariaLabel=colorName(color);
      bar.append(control);
    }
    tool('Highlight + Sticky Note','sticky',()=>{void add(lastColor,'note').catch(fail)});
    const dictionary=tool('Dictionary','dictionary',()=>{void command({action:'dictionary'}).catch(fail)});
    tool('Google Search','google',()=>{void command({action:'google'}).catch(fail)});
    tool('Add to Anki','anki',()=>{void command({action:'anki'}).catch(fail)});
    let arrowStart:{url:string;anchor:ReturnType<typeof capture>}|undefined;
    const extra=document.createElement('div');
    extra.className='more-list';
    function showRepeat(name:unknown){
      for(const item of extra.querySelectorAll<HTMLButtonElement>('button')){
        item.toggleAttribute('data-recent',item.dataset.mark===name);
      }
    }
    void browser.storage.local.get('lastMark').then(settings=>showRepeat(settings.lastMark)).catch(()=>{});
    function placeBar(){
      if(!selection||bar.hidden)return;
      const rect=selection.getBoundingClientRect();
      const h=bar.offsetHeight;
      bar.style.left=Math.max(8,Math.min(rect.left,innerWidth-bar.offsetWidth-8))+'px';
      bar.style.top=Math.max(8,Math.min(innerHeight-h-8,rect.top>=h+10?rect.top-h-6:rect.bottom+8))+'px';
    }
    const more=button('',()=>{
      extra.hidden=!extra.hidden;
      more.setAttribute('aria-expanded',String(!extra.hidden));
      placeBar();
    });
    more.append(toolbarIcon('M5 9l7 7 7-7'));
    more.className='mark-picker';more.ariaLabel=more.title='More marks';
    const arrow=button('Arrow',()=>{void makeMark('Arrow').catch(fail)});
    arrow.className='arrow-action';
    function resetMore(){
      extra.hidden=true;
      more.setAttribute('aria-expanded','false');
      arrow.ariaLabel=arrowStart?'Finish connection':'Connect passages';
      arrow.title=arrowStart?'Finish connection':'Connect passages';
    }
    function cancelArrow(){arrowStart=undefined;resetMore()}
    async function makeMark(name:string){
      if(!selection)throw Error('Select text first.');
      const url=pageUrl(location.href);
      let fields:MarkFields;
      if(name==='Arrow'){
        const here=capture(document.body,selection);
        if(!arrowStart||arrowStart.url!==url){
          arrowStart={url,anchor:here};
          bar.hidden=true;
          selection=undefined;
          document.getSelection()?.removeAllRanges();
          resetMore();
          report('Select another passage, then Finish connection. Esc cancels.');
          return;
        }
        if(here.position.start===arrowStart.anchor.position.start&&here.position.end===arrowStart.anchor.position.end)throw Error('Select a different passage.');
        fields={mark:'arrow',anchor:arrowStart.anchor,destination:here};
      }else if(name==='Custom symbol'){
        fields={mark:'symbol',symbol:'◇',meaning:''};
      }else if(Object.hasOwn(glyphs,name)){
        fields={reactions:[name.toLowerCase()]};
      }else if(['Underline','Box','Circle'].includes(name)){
        fields={mark:name.toLowerCase() as Annotation['mark']};
      }else return;
      const saved=await add(fields.reactions?lastColor:'ochre',undefined,false,false,undefined,fields);
      showRepeat(name);
      void browser.storage.local.set({lastMark:name}).catch(()=>{});
      if(name==='Arrow'||name==='Custom symbol')sidebar('marks',saved.id);
    }
    const markIcons:Record<string,string>={
      Underline:'M6 4v7a6 6 0 0 0 12 0V4M4 21h16',
      Box:'M3 3h18v18H3z',
      Circle:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',
      Arrow:'M4 17h2a6 6 0 0 0 6-6 5 5 0 0 1 5-5h3m-4-4 4 4-4 4',
      Sticky:'M4 4h16v10l-6 6H4zM14 20v-6h6',
      Image:'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
      'Custom symbol':'M3 12h18M12 3v18',
    };
    const reactions=document.createElement('div');
    const tools=document.createElement('div');
    reactions.className='reactions';tools.className='mark-tools';
    reactions.setAttribute('role','group');reactions.ariaLabel='Reactions';
    tools.setAttribute('role','group');tools.ariaLabel='Drawing and notes';
    extra.append(reactions,tools);
    for(const name of [...markNames,'Sticky','Stickers']){
      const item=name==='Arrow'?arrow:button('',()=>{
        if(name==='Sticky')void addSticky().catch(fail);
        else if(name==='Stickers')void command({action:'memory'}).catch(fail);
        else void makeMark(name).catch(fail);
      });
      item.dataset.mark=name;
      item.onfocus=()=>{extra.dataset.hint=item.title;placeBar()};
      item.ariaLabel=item.title=name;
      if(Object.hasOwn(glyphs,name)){
        item.textContent=glyphs[name as keyof typeof glyphs];
      }else{
        item.replaceChildren(toolbarIcon(markIcons[name]!));
      }
      (Object.hasOwn(glyphs,name)||name==='Custom symbol'?reactions:tools).append(item);
    }
    resetMore();
    bar.append(more,extra);
    bar.addEventListener('keydown',event=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
      event.preventDefault();
      const controls=[...bar.querySelectorAll('button')].filter(b=>b.getClientRects().length);
      const index=controls.indexOf(shadow.activeElement as HTMLButtonElement);
      controls[event.key==='Home'?0:event.key==='End'?controls.length-1:(index+(event.key==='ArrowLeft'?-1:1)+controls.length)%controls.length]?.focus();
    });
    document.addEventListener('pointerdown',event=>{if(!event.composedPath().includes(host))bar.hidden=true},true);
    document.addEventListener('keydown',event=>{if(event.isTrusted&&event.key==='Tab'&&!event.shiftKey&&!bar.hidden&&!shadow.activeElement){event.preventDefault();highlighter.focus({preventScroll:true})}});
    window.addEventListener('resize',placeBar);
    window.addEventListener('scroll',placeBar,{passive:true});
    document.addEventListener('keydown',event=>{
      if(!event.isTrusted||event.key!=='Escape')return;
      if(arrowStart)report('');
      cancelArrow();
      bar.hidden=true;
    });
    bar.addEventListener('pointerdown', event => event.preventDefault());
    document.addEventListener('selectionchange', () => {
      const selected = document.getSelection();
      if(disconnected()){bar.hidden=true;return;}
      if(!selected?.rangeCount||selected.isCollapsed)selection=undefined;
      if (!selected?.rangeCount || selected.isCollapsed || !selected.toString().trim()) {
        bar.hidden = true;
        return;
      }
      const range = selected.getRangeAt(0);
      if (!document.body.contains(range.commonAncestorContainer)) return;
      if(range.commonAncestorContainer.parentElement?.closest('input,textarea,select,form,[contenteditable]'))return;
      dictionary.hidden=!singleWord(selected.toString());
      remember(range);
      resetMore();
      bar.hidden = false;
      placeBar();
    });
    document.addEventListener('keydown', event => {
      if (!event.isTrusted || event.defaultPrevented || event.isComposing) return;
      const target = event.composedPath()[0];
      if (target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === bindings.search) {
        if(disconnected()){fail(null);return;}
        event.preventDefault();
        void browser.runtime.sendMessage({kind:'open'});
        return;
      }
      if (!event.altKey || event.metaKey || event.ctrlKey || event.repeat) return;
      const letter = /^[a-z]$/.test(key) ? key : event.code.replace(/^Key/, '').toLowerCase();
      const action = actions.find(name => bindings[name] === letter);
      if (!action) return;
      event.preventDefault();
      if (disconnected()){fail(null);return;}
      if (action === 'j'||action==='k'){step(action==='j'?1:-1);return;}
      if (action === 't') { void addSticky().catch(fail); return; }
      // A keydown can precede the browser's asynchronous selectionchange event.
      if (action === 'h' || action === 'n' || action === 'i') {
        const current = document.getSelection();
        const range = current?.rangeCount && !current.isCollapsed && current.toString().trim()
          ? current.getRangeAt(0) : undefined;
        remember(range && document.body.contains(range.commonAncestorContainer) ? range : undefined);
      }
      if (action === 'i') {
        void command({action:'memory'}).catch(fail);
      } else if (action === 's') {
        void browser.runtime.sendMessage({kind:'panel-toggle'}).catch(fail);
      } else void add(lastColor, action === 'n' ? 'note' : undefined, action === 'l', action === 'b').catch(fail);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void refresh().catch(fail);
    });
    document.addEventListener('touchstart',()=>{lastTouch=Date.now()},{passive:true});
    document.addEventListener('touchend',()=>{
      if(Date.now()-lastTouch>360)document.dispatchEvent(new Event('selectionchange'));
    });
    async function saveImage(image:HTMLImageElement,menu=false){
      const source=image.currentSrc||image.src;
      const url=location.href;
      if(!image.complete)await image.decode().catch(()=>{throw Error('Wait for the image to load, then try again.')});
      if(!image.isConnected||url!==location.href||source!==(image.currentSrc||image.src))throw Error(imageChanged);
      const data=readImage(image);
      if(data){
        await add('ochre',undefined,false,true,data);
        return {ok:true};
      }
      if(!menu)throw Error('Right-click the image and choose Gari → Save image.');
      const box=visibleImageBox(image);
      pendingImage={element:image,source,url,token:contentId(),box};
      return {crop:box,token:pendingImage.token};
    }
    document.addEventListener('click',event=>{
      if(!event.isTrusted||!event.altKey)return;
      const image=event.composedPath().find((target):target is HTMLImageElement=>target instanceof HTMLImageElement);
      if(!image)return;
      event.preventDefault();
      void saveImage(image).catch(fail);
    },true);
    async function command(message:{action:string;id?:string;link?:string;image?:string;color?:string;text?:string;fromPanel?:boolean;consumer?:string}){
      const {action}=message;
      verifySelection();
      const row=rows.find(item=>item.id===(message.id||contextId));
      if(action==='panel-dismiss'){pendingFocus=undefined;pendingId=undefined;studyText='';return {ok:true}}
      if(action==='panel-data')return panelData(message.consumer);
      if(action==='panel-next'||action==='panel-previous'){step(action==='panel-next'?1:-1);return {ok:true}}
      if(action==='panel-refresh'){await refresh(false);return {ok:true}}
      if(action==='panel-jump'&&row){jump(row.id);return {ok:true}}
      if(action==='panel-show'){visible=true;paint();updatePanel();return {ok:true}}
      if(action==='panel-unpin'&&row?.sticky){floating.unpin(row.id);return {ok:true}}
      if(action==='panel-recover'&&row){
        if(!selection)throw Error('Select the replacement passage first.');
        await browser.runtime.sendMessage({kind:'reattach',id:row.id,anchor:capture(document.body,selection)}).then(reply=>{if(!reply?.ok)throw Error('Could not reattach.')});
        bar.hidden=true;document.getSelection()?.removeAllRanges();await refresh();return {ok:true};
      }
      if(action==='panel-reaction'&&row&&message.color){await toggleReaction(row.id,message.color);return {ok:true}}
      if(action==='panel-color'&&row&&colors.includes(message.color as Color)){await recolor(row,message.color as Color);return {ok:true}}
      if(action.startsWith('mark-')){await makeMark(action.slice(5));return {ok:true}}
      if(action==='info')return {ok:true,rows,kindle:location.hostname==='read.amazon.com'&&location.pathname.startsWith('/notebook')};
      if (action === 'kindle' && location.hostname === 'read.amazon.com' && location.pathname.startsWith('/notebook')) {
        const source = document.querySelector('#kp-notebook-annotations');
        if (!source) throw Error('Open a Kindle notebook first.');
        const clean = document.createElement('div');
        clean.id = 'kp-notebook-annotations';
        const title = document.createElement('h3');
        title.textContent = source.querySelector('h3, .bookTitle')?.textContent ?? '';
        const authors = document.createElement('p');
        authors.className = 'authors';
        authors.textContent = source.querySelector('.authors, .a-spacing-none')?.textContent ?? '';
        clean.append(title, authors);
        const asin = document.querySelector<HTMLInputElement>('#kp-notebook-annotations-asin, input[name="asin"]')?.value;
        if (asin && /^[A-Z0-9]{10}$/i.test(asin)) {
          const field = document.createElement('input');
          field.name = 'asin';
          field.setAttribute('value', asin);
          clean.append(field);
        }
        for (const entry of source.querySelectorAll('[id="highlight"], [id="note"]')) {
          const block = entry.closest('.a-spacing-base, .kp-notebook-row-separator') ?? entry.parentElement;
          const section = document.createElement('section');
          section.className = 'a-spacing-base';
          const heading = document.createElement('span');
          heading.id = 'annotationHighlightHeader';
          heading.textContent = block?.querySelector('[id="annotationHighlightHeader"], [id="annotationNoteHeader"]')?.textContent ?? '';
          const fragment = document.createElement('span');
          fragment.id = entry.id;
          fragment.textContent = entry.textContent;
          section.append(heading, fragment);
          clean.append(section);
        }
        return {ok:true,html:clean.outerHTML};
      }
      if(action==='jump'||action==='edit'){
        sidebar(row ? 'note' : undefined, row?.id);
        if(row){
          results.get(row.id)?.startContainer.parentElement?.scrollIntoView({block:'center'});
        }
      }else if(action==='remove'&&row)await remove(row);
      else if(action==='change'&&row)await recolor(row,colors[(colors.indexOf(row.color)+1)%colors.length]!);
      else if(action==='sidebar')sidebar();
      else if(action==='sticky')await addSticky();
      else if(action==='sticky-page'){
        const point=contextPoint?.url===location.href?contextPoint:undefined;
        contextPoint=undefined;
        await addSticky(point);
      }else if(action==='bookmark'){
        await refresh(false);
        const saved=rows.find(item=>!item.anchor&&!item.sticky&&!item.image&&!item.parentId&&!item.pdfPage);
        if(saved){
          report('Already saved. ');
          status.append(button('Open bookmark',()=>sidebar(undefined,saved.id)));
        }else await add('ochre',undefined,false,true);
      }
      else if(action==='memory'){
        if (selection) verifySelection();
        const match = selection && matchingHighlight(capture(document.body,selection));
        const saved = selection ? match ?? await add(lastColor) : row?.anchor ? row : undefined;
        if(match){selection=undefined;bar.hidden=true;document.getSelection()?.removeAllRanges()}
        if(!saved)throw Error('Select text first.');
        sidebar('memory',saved.id);
      }
      else if(action==='save'||action==='later')await add('ochre',undefined,action==='later',action==='save',undefined,{},message.fromPanel);
      else if(action==='link'||action==='linkLater'){
        const result=await browser.runtime.sendMessage({kind:'link',url:message.link,later:action==='linkLater'});
        if(!result?.ok)throw Error('Could not save link');
        report('Saved');
      }else if(action==='image'){
        const source=message.image;
        const target=contextImage;
        contextImage=undefined;
        pendingImage=undefined;
        if(!source)throw Error(imageHelp);
        if(target){
          if((target.currentSrc||target.src)!==source)throw Error(imageChanged);
          return saveImage(target,true);
        }
        // Some pages stop event propagation before Gari sees the right-click.
        // Use Chrome's exact source only when it identifies a single image.
        const candidates=Array.from(document.images).filter(img=>(img.currentSrc||img.src)===source);
        if(candidates.length!==1)throw Error(imageHelp);
        return saveImage(candidates[0]!,true);
      }else if(action==='image-finish'){
        const item=pendingImage;
        pendingImage=undefined;
        if(!item||item.token!==message.id||item.url!==location.href||item.source!==(item.element.currentSrc||item.element.src)||
           !message.image?.startsWith('data:image/png;base64,')||
           JSON.stringify(item.box)!==JSON.stringify(visibleImageBox(item.element)))throw Error(imageChanged);
        await add('ochre',undefined,false,true,message.image);
      }else if(action==='image-error'){
        pendingImage=undefined;
        throw Error(message.text||imageHelp);
      }else if(action==='capture'){
        const response=await browser.runtime.sendMessage({kind:'capture'});
        if(!response?.ok)throw Error(response?.error||'Capture unavailable');
      }else if(action==='reader'||action==='readwise'){
        if(browser.runtime.getManifest().version_name?.endsWith(' pilot'))throw Error('Command unavailable');
        const bookmark=action==='reader' ? rows.find(item=>!item.anchor&&!item.image&&!item.parentId) : undefined;
        if(bookmark?.private)throw Error('Private items stay local.');
        const saved=bookmark??await add('ochre',undefined,false,action==='reader');
        const result=await browser.runtime.sendMessage({kind:action,id:saved.id});
        if(!result?.ok)throw Error(result?.error||'Readwise unavailable.');
        report(result.pending?'Queued for sync':action==='reader'?'Saved to Reader':'Sent to Readwise');
      }else if(action==='dictionary'||action==='anki'||action==='google'){
        const text=(message.text||selection?.toString()||row?.anchor?.quote.exact||'').trim();
        if(!text)throw Error('Select text first.');
        if(action==='dictionary'&&!singleWord(text))throw Error('Choose a single word.');
        if(action==='google'){
          const send=()=>{
            void browser.runtime.sendMessage({kind:'google',text}).then(r=>{if(!r.ok)throw Error('Search unavailable.')}).catch(fail);
            void browser.storage.local.set({googleApproved:true}).catch(()=>undefined);
            bar.hidden=true;report('');
          };
          if((await browser.storage.local.get('googleApproved')).googleApproved)send();
          else{
            report('Send selected text to Google? ');
            status.append(button('Search',send),button('Cancel',()=>report('')));
          }
        }else sidebar(action,undefined,text);
      }else if(action==='note'||action==='highlight'||colors.includes(action as Color)){
        await add(colors.includes(action as Color)?action as Color:lastColor,action==='note'?'note':undefined,false,false,undefined,{},message.fromPanel);
      }else throw Error('Command unavailable');
      return {ok:true};
    }
    browser.runtime.onMessage.addListener((message,_sender,respond)=>{
      if(message?.kind==='refresh'){void refresh().catch(fail);return false}
      if(!message?.action)return false;
      void command(message).then(respond,error=>{fail(error);respond({ok:false,error:String(error)})});
      return true;
    });
    void browser.storage.local.get(['automatic','shortcuts','lastColor','readingSites']).then(settings=>{
      if(colors.includes(settings.lastColor as Color))lastColor=settings.lastColor as Color;
      readShortcuts(settings.shortcuts);
      readingSites=(settings.readingSites||{}) as typeof readingSites;
      automatic=settings.automatic!==false;
      visible=siteChoice()?.show??automatic;
      return refresh();
    }).catch(fail);
    browser.storage.onChanged.addListener(changes=>{
      if(changes.gariLocked){
        if(changes.gariLocked.newValue===true){
          generation++;rows=[];selection=undefined;cancelArrow();contextId=undefined;contextImage=undefined;pendingImage=undefined;
          closePanel();paint();bar.hidden=true;report('');
        }else void refresh().catch(fail);
      }
      if(colors.includes(changes.lastColor?.newValue as Color))lastColor=changes.lastColor!.newValue as Color;
      if(changes.shortcuts) readShortcuts(changes.shortcuts.newValue);
      if(changes.automatic||changes.readingSites){
        if(changes.automatic)automatic=changes.automatic.newValue!==false;
        if(changes.readingSites)readingSites=(changes.readingSites.newValue||{}) as typeof readingSites;
        visible=siteChoice()?.show??automatic;paint();
      }
    });
    let pending:number|undefined;
    function routeChanged(){
      if(pageUrl(location.href)!==loadedUrl)void refresh().catch(fail);
    }
    window.addEventListener('popstate',routeChanged);
    window.addEventListener('hashchange',routeChanged);
    window.addEventListener('pageshow',event=>{if(event.persisted)void refresh().catch(fail)});
    (window as Window & {navigation?:EventTarget}).navigation?.addEventListener('currententrychange',routeChanged);
    // Throttle, rather than continually postponing restoration on a busy page.
    const observer=new MutationObserver(()=>{
      if(pending!==undefined)return;
      pending=window.setTimeout(()=>{
        pending=undefined;
        if(disconnected()){observer.disconnect();return;}
        if(pageUrl(location.href)!==loadedUrl){routeChanged();return;}
        if(!rows.length)return;
        const previous=[...results.keys()];
        paint();
        if(previous.length!==results.size||previous.some(id=>!results.has(id))){
          syncLocations();updatePanel();
        }
      },180);
    });
    observer.observe(document.documentElement,{childList:true,characterData:true,subtree:true});
  },
});
