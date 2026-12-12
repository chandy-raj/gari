// SPDX-License-Identifier: AGPL-3.0-or-later
import {GroupMembers, makeInvite, memberCredit, openMembership, postContext, verifyKeys, type Group} from './GroupKeys';
import {GroupLens} from './Research';
import {ShareEditor,PrivateLinks} from './ShareEditor';
import {eligible,receipt,type Copy} from './share-data';
import {RecipientCopy} from './ShareReview';
import { useEffect, useState } from 'preact/hooks';
import { liveQuery } from 'dexie';
import type PocketBase from 'pocketbase';
import {db} from './db';
import type { Annotation } from './model';
import { decrypt, encrypt, generateSecret, importSecret } from './sync';

interface Post {
  id: string;
  author: string;
  credit: string;
  text: string;
  parent?: string;
  response?:string;
  items?: Copy[];
}

const encode = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));
async function decode(key: CryptoKey, context: string, payload: string) {
  return JSON.parse(new TextDecoder().decode(await decrypt(key, context, payload)));
}
export function Groups({client, vault}: {client: PocketBase; vault: CryptoKey}) {
  const [rows, setRows] = useState<Annotation[]>([]);
  const [name, setName] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState('');
  const [role, setRole] = useState('viewer');
  const [incoming, setIncoming] = useState('');
  const [outgoing, setOutgoing] = useState('');
  const [notice, setNotice] = useState('');
  const [posts, setPosts] = useState<Post[]>([]);
  const [response,respond]=useState('');
  const starters={Expand:'This makes me think about…',Deepen:'I can connect this to…',Challenge:'I wonder why…'};
  const [passage,choosePassage]=useState('');
  const [reply, setReply] = useState('');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const owner = client.authStore.record!.id;
  const group = groups.find(entry => entry.id === groupId);
  const membershipKey = 'membership:' + owner;
  function fail(error: unknown) {
    setStatus(error instanceof Error ? error.message : 'Sharing failed.');
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try { await action(); } catch (error) { fail(error); }
    finally { setBusy(false); }
  }
  async function loadGroups(current = '') {
    const [owned, joined] = await Promise.all(['circles', 'memberships'].map(table => client.collection(table).getFullList()));
    const result: Group[] = [];
    for (const record of owned ?? []) {
      const details = await decode(vault, membershipKey, record.payload);
      result.push({...details,...verifyKeys(details,record.epoch||0), role:'owner', id:record.id});
    }
    for (const record of joined ?? []) {
      const details = await decode(vault, membershipKey, record.payload);
      if (details.id !== record.circle) throw new Error('Invitation mismatch.');
      result.push(await openMembership(details,{slot:record.slot,epoch:record.epoch,packet:record.packet}));
    }
    setOutgoing('');
    setGroups(result);
    setGroupId(result.some(entry=>entry.id===current)?current:result[0]?.id||'');
  }
  useEffect(() => {
    const observer = liveQuery(() => db.annotations.toArray()).subscribe({next:incoming=>setRows(eligible(incoming)), error:fail});
    void loadGroups().catch(fail);
    const showGroups = (event:Event) => {
      if((event as CustomEvent).detail?.mode!=='group')return;
      const panel=document.querySelector<HTMLDetailsElement>('#shared-groups');
      if(panel)panel.open=true;
    };
    window.addEventListener('gari:open-shared',showGroups);
    return () => {observer.unsubscribe();window.removeEventListener('gari:open-shared',showGroups)};
  }, [client, vault]);

  useEffect(() => {
    choosePassage('');respond('');setReply('');setText('');
  },[group?.id]);

  useEffect(() => {
    setPosts([]);
    if (!group) return;
    let disposed = false;
    let iteration = 0;
    let known: Set<string> | undefined;
    const circle = group;
    const table = client.collection('posts');
    async function load() {
      const called = ++iteration;
      const keys=await Promise.all([...circle.past,circle.secret].map(importSecret));
      const records = await table.getFullList({filter:client.filter('circle = {:id}', {id:circle.id}), sort:'created,id',requestKey:null});
      if(records.some(row=>row.epoch>=keys.length)){
        if(!disposed&&called===iteration)await loadGroups(circle.id);
        return;
      }
      const credits = new Map([...new Set(records.map(r=>String(r.author)))].map(id=>[id,memberCredit(circle.id,id)]));
      const messages = await Promise.all(records.map(async record => ({
        ...await decode(keys[record.epoch||0]!.key,postContext(circle.id,record.author,record.epoch||0),record.payload), id:record.id, author:record.author,credit:await credits.get(record.author),
      } as Post)));
      if (!disposed && called === iteration) {
        if (known && messages.some(message => !known!.has(message.id) && message.author !== owner && message.parent)) {
          setNotice('New reply in ' + circle.name);
        }
        known = new Set(messages.map(message => message.id));
        setPosts(messages);
      }
    }
    const unsubscribe = table.subscribe('*', () => { void load().catch(fail); })
      .then(cancel => { if (!disposed) void load().catch(fail); return cancel; }).catch(fail);
    void load().catch(fail);
    const reconnect=()=>{if(!disposed)void loadGroups(circle.id).catch(fail)};
    window.addEventListener('online',reconnect);
    return () => {
      window.removeEventListener('online',reconnect);
      disposed = true;
      void unsubscribe.then(cancel => cancel?.()).catch(fail);
    };
  }, [group]);

  async function createGroup() {
    const payload = await encrypt(vault, membershipKey, encode({name:name.trim(), secret:generateSecret()}));
    const record = await client.collection('circles').create({owner, payload});
    setName('');
    await loadGroups(record.id);
  }
  async function invite() {
    if (!group) return;
    setOutgoing(await makeInvite(client,vault,group,role));
  }
  async function join() {
    const url = new URL(incoming);
    if (url.origin + url.pathname !== client.baseURL + '/join.html') throw new Error('Check the invitation server.');
    const params = new URLSearchParams(url.hash.slice(1));
    const {token, id, name, secret, role} = Object.fromEntries(params);
    if (!token || !id || !name || !secret || !['editor', 'viewer'].includes(role ?? '')) throw new Error('Invalid invitation.');
    await importSecret(secret);
    const slot=params.get('v')==='2'?token:undefined;
    const envelope = await encrypt(vault, membershipKey, encode({id,name,secret,role,slot}));
    await client.send('/api/gari/join', {method:'POST',body:{token,envelope,slot,circle:id}});
    setIncoming('');
    await loadGroups(id);
  }
  async function post(share?: {items:Copy[];ids:string[]},lens?:string) {
    if (!group || group.role==='viewer') return;
    const {key}=await importSecret(group.secret);
    const message=share?{items:share.items,text:''}:lens?{text:lens}:{text:text.trim(),parent:reply,response:reply?response:''};
    const epoch=group.past.length;
    const payload=await encrypt(key,postContext(group.id,owner,epoch),encode(message));
    const record=await client.send<{id:string}>('/api/gari/groups/'+group.id+'/post',{method:'POST',body:{epoch,payload}});
    if(share){
      try{await receipt({id:record.id,server:client.baseURL,owner,ids:share.ids,group:group.id,expires:''})}
      catch{setStatus('Sent. Could not save a receipt on this device.');return}
      setStatus('Sent');
    }else if(!lens){setReply('');respond('');setText('')}
  }
  function thread(parent: string, depth = 0): preact.JSX.Element[] {
    return posts.filter(post => (post.parent || '') === parent).map(post =>
      <article key={post.id} style={{marginInlineStart: depth < 5 && depth ? 16 : 0}}>
        <strong>{post.author === owner ? 'You' : post.credit}</strong>
        {post.response&&<span> · {post.response}</span>}
        {post.text && <p>{post.text}</p>}
        {post.items&&<RecipientCopy items={post.items}/>}
        {group?.role !== 'viewer' && <button onClick={() => {respond('');setReply(post.id)}}>Reply</button>}
        {thread(post.id, depth + 1)}
      </article>);
  }
  return <>
    <PrivateLinks rows={rows} client={client}/>
    {notice && <div class="controls"><output role="status">{notice}</output>
      <button onClick={() => setNotice('')}>Dismiss</button></div>}
    <details id="shared-groups"><summary>Groups</summary>
      <div class="controls">
        <button disabled={busy} onClick={()=>void run(()=>loadGroups(groupId))}>Refresh groups</button>
        <input aria-label="Group name" placeholder="Group name" value={name} onInput={event => setName(event.currentTarget.value)}/>
        <button disabled={busy || !name.trim()} onClick={() => void run(createGroup)}>Create group</button>
        <input aria-label="Invitation" placeholder="Invitation" value={incoming} onInput={event => setIncoming(event.currentTarget.value)}/>
        <button disabled={busy || !incoming} onClick={() => void run(join)}>Join</button>
      </div>
      {group && <>
        <div class="controls">
          <select aria-label="Group" value={groupId} onChange={event => {setOutgoing(''); setGroupId(event.currentTarget.value);}}>
            {groups.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
          <span>{{owner:'Owner', viewer:'Viewer', editor:'Editor'}[group.role]}</span>
          {group.role === 'owner' && <>
            <select aria-label="Invite role" value={role} onChange={event => {setOutgoing(''); setRole(event.currentTarget.value);}}>
              <option value="viewer">Viewer</option><option value="editor">Editor</option>
            </select>
            <span>Anyone with this invitation can join {group.name} as {role} within seven days.</span>
            <button disabled={busy} onClick={() => void run(invite)}>Invite</button>
            {outgoing && <>
              <input aria-label="Invite link" value={outgoing} readOnly/>
              <a href={'mailto:?subject=' + encodeURIComponent(group.name) + '&body=' + encodeURIComponent(outgoing)}>Email invitation</a>
            </>}
          </>}
        </div>
        {group.role==='owner'&&<GroupMembers key={group.id+':'+group.past.length} group={group} client={client} vault={vault} refresh={async()=>{
          setOutgoing('');await loadGroups(group.id);setStatus('Member removed. Group key rotated.');
        }}/>}
        <details class="gallery"><summary>Gallery</summary>
          <select aria-label="Gallery passage" value={passage} onChange={e=>choosePassage(e.currentTarget.value)}>
           <option value="">Choose a passage</option>
           {[...new Set(posts.flatMap(p=>(p.items||[]).map(i=>i.quote).filter(Boolean)))].map(quote=><option key={quote} value={quote}>{quote.slice(0,90)}</option>)}
          </select>
          {passage&&posts.filter(p=>p.items?.some(i=>i.quote===passage)).map(p=><div key={p.id}>
            <strong>{p.author===owner?'You · '+p.credit:p.credit}</strong>
            {p.items?.filter(i=>i.quote===passage).map((item,i)=><div key={i}><blockquote>{item.quote}</blockquote><p>{item.note}</p>{item.url&&<p>{item.url}</p>}
              <button onClick={()=>void run(async()=>{await navigator.clipboard.writeText([item.quote,item.note,'Shared by '+p.credit,item.url].filter(Boolean).join('\n'));setStatus('Copied with credit')})}>Copy with credit</button></div>)}
            {posts.filter(child=>child.parent===p.id).map(child=><p key={child.id}>{child.credit} · {child.response} {child.text}</p>)}
          </div>)}
        </details>
        {thread('')}
        {group.role!=='viewer'&&<GroupLens key={group.id} share={lens=>post(undefined,[lens.name,...lens.questions.map(([label,q])=>label+' · '+q)].join('\n'))}/>}
        {group.role !== 'viewer' && <div class="controls">
          <ShareEditor key={group.id} rows={rows} mode="group" recipient={'Group · '+group.name} submit={post}/>
          {reply&&<>
            <select aria-label="Response type" value={response} onChange={e=>respond(e.currentTarget.value)}>
              <option value="">Reply</option>{Object.keys(starters).map(key=><option key={key}>{key}</option>)}
            </select>
            {response&&!text&&<button onClick={()=>setText(starters[response as keyof typeof starters])}>Use starter</button>}
          </>}
          <input placeholder={reply ? 'Reply' : 'Topic'} aria-label={reply ? 'Reply text' : 'Topic'}
            value={text} onInput={event => setText(event.currentTarget.value)}/>
          {text.trim()&&<p>To everyone in {group.name} · {text.trim()}</p>}
          <button disabled={busy || !text.trim()} onClick={() => void run(() => post())}>Post</button>
          {reply && <button onClick={() => {setReply('');respond('');setText('')}}>Cancel reply</button>}
        </div>}
      </>}
    </details>
    <output role="status">{status}</output>
  </>;
}
