// SPDX-License-Identifier: AGPL-3.0-or-later
import { v1ServerKey } from './v1-compat';
import { browser } from 'wxt/browser';
import { liveQuery } from 'dexie';
import { useEffect, useRef, useState } from 'preact/hooks';
import type PocketBase from 'pocketbase';
import type { RecordAuthResponse } from 'pocketbase';
import { db, getSetting, setSetting } from './db';
import { Groups } from './Groups';
import { Publishing } from './Publishing';
import { generateSecret, importSecret, validateServer } from './sync';
import { accountClient, connectVault } from './syncTransport';

const configured = (() => {
  const value=import.meta.env.WXT_GARI_SYNC_URL?.trim();
  try{return value?validateServer(value):''}catch{return ''}
})();
const loopback = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/;

async function previousServer() {
  const names = ['gari-server', v1ServerKey];
  const saved = await getSetting<string>('syncServer');
  const legacy = names.map(name => localStorage.getItem(name)).filter((value):value is string=>!!value);
  if (legacy.length) {
    const urls = [...new Set([...(saved?[saved]:[]),...legacy].map(validateServer))];
    if (urls.length !== 1) throw Error('Saved servers differ. Check your sync settings before connecting.');
    const endpoint = urls[0]!;
    await setSetting('syncServer', endpoint);
    if (await getSetting<string>('syncServer') !== endpoint) throw Error('Could not verify the saved server.');
    for(const key of names){
      const prior=localStorage.getItem(key);
      if(prior && validateServer(prior)===endpoint)localStorage.removeItem(key);
    }
    return endpoint;
  }
  return saved;
}

type Phase = 'local' | 'server' | 'login' | 'key' | 'active';
interface Session {id:string; label:string; current:boolean; seen:string}
type Sync = Awaited<ReturnType<typeof connectVault>>;

export type ProfileStatus = {name?:string; email?:string; sync?:string};
export function Account({reload,onProfile}:{reload:()=>void;onProfile?:(value:ProfileStatus)=>void}) {
  const [server, setServer] = useState<string>(configured);
  const [loaded,setLoaded]=useState(!!configured);
  const [phase, setPhase] = useState<Phase>('local');
  const [challenge, setChallenge] = useState('');
  const [digits, setDigits] = useState('');
  const [passwordMode, setPasswordMode] = useState(false);
  const [passwordAvailable,setPasswordAvailable] = useState<boolean>();
  const hosted = !!configured && server === configured;
  const [fixture,setFixture]=useState(false);
  const legacy = !hosted && loopback.test(server) && fixture;
  const usePassword = legacy || passwordMode;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [devices, setDevices] = useState<Session[]>([]);
  const [codeId, setCodeId] = useState('');
  const [providers, setProviders] = useState<string[]>([]);
  const [secret, setSecret] = useState('');
  const [newVault, setNewVault] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const client = useRef<PocketBase | null>(null);
  const vault = useRef<CryptoKey | null>(null);
  const sync = useRef<Sync | null>(null);
  const trigger = useRef<() => void>(() => {});
  const refresh = useRef(reload);
  refresh.current = reload;
  const [syncLabel,setSyncLabel]=useState('');
  useEffect(()=>{
    const record=client.current?.authStore.record;
    if(!record||!['key','active'].includes(phase)){onProfile?.({});return}
    onProfile?.({name:typeof record.name==='string'?record.name:undefined,email:typeof record.email==='string'?record.email:undefined,sync:phase==='key'?'Paused':syncLabel||'Connecting…'});
  },[phase,syncLabel,onProfile]);
  const users = () => client.current!.collection('users');

  useEffect(() => {
    let alive=true;
    void previousServer().then(saved=>{
      if(alive&&!configured&&saved){setServer(validateServer(saved));setPhase('server')}
    }).catch(()=>{
      if(!alive)return;
      setStatus('Could not migrate the saved server. The original setting was kept.');
      if(!configured)setServer('');
    }).finally(()=>{if(alive)setLoaded(true)});
    return ()=>{alive=false};
  },[]);

  useEffect(()=>{
    if(!challenge)return;
    const timeout=window.setTimeout(()=>{setDigits('');setStatus('Code expired. Request another code.')},600000);
    return ()=>clearTimeout(timeout);
  },[challenge]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try { await action(); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Account request failed.'); }
    finally { setBusy(false); }
  }

  async function connect() {
    const pb = accountClient(server.trim());
    const methods = await pb.collection('users').listAuthMethods();
    const fixture=loopback.test(server)&&await pb.send<{fixture?:boolean}>('/api/gari/account-options',{method:'GET'}).then(data=>data.fixture===true).catch(()=>false);
    setServer(pb.baseURL);
    setFixture(fixture);setPasswordMode(false);
    setPasswordAvailable(methods.password.enabled && methods.password.identityFields.includes('email'));
    setProviders(methods.oauth2.providers.map(provider => provider.name)
      .filter(name => ['google', 'github', 'apple'].includes(name)));
    await setSetting('syncServer',pb.baseURL);
    client.current = pb;
    setPhase('login');
  }

  function activeClient(){
    return client.current ??= accountClient(server);
  }

  function localOnly(){
    disconnect();
    setServer(configured);
    setPhase('local');
    window.dispatchEvent(new Event('gari:open-library'));
  }
  async function showPassword() {
    setPassword('');
    if(passwordMode) { setPasswordMode(false);return; }
    if(passwordAvailable===undefined) {
      const methods=await activeClient().collection('users').listAuthMethods().catch(()=>null);
      if(!methods)return setStatus('Could not reach the account service. Try again later.');
      const enabled=methods.password.enabled && methods.password.identityFields.includes('email');
      setPasswordAvailable(enabled);
      if(!enabled) {
        setPhase('login');
        return setStatus('This server uses email codes. Enter your email to sign in.');
      }
    }
    setPhase('login');
    setPasswordMode(true);
  }

  async function discover(){
    const methods=await activeClient().collection('users').listAuthMethods();
    const available=methods.oauth2.providers.map(p=>p.name).filter(n=>['google','github','apple'].includes(n));
    setProviders(available);
    if(!available.length)setStatus('This server has no connected sign-in providers.');
  }

  async function sendCode(){
    const address=email.trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))throw Error('Check your email address.');
    const pb=activeClient();
    try{
      const response=await pb.send<{challenge:string}>('/api/gari/email/request',{method:'POST',body:{email:address}});
      if(!/^[a-zA-Z0-9]{32}$/.test(response.challenge))throw Error();
      setEmail(address);
      setPassword('');
      setDigits('');
      setChallenge(response.challenge);
      setStatus('Check your email. The code expires in 10 minutes.');
    }catch(error){
      const status=error && typeof error==='object' && 'status' in error ? error.status : 0;
      if(status===429)return setStatus('Too many requests. Try again in 15 minutes.');
      if(status===400)return setStatus('Check your email address.');
      return setStatus('Could not send the email. Check your connection and try again.');
    }
  }

  async function verifyCode(){
    const pb=activeClient();
    try{
      const result=await pb.send<RecordAuthResponse>('/api/gari/email/verify',{
        method:'POST',body:{email,challenge,code:digits},
      });
      if(!result.record?.id||!result.token)throw Error();
      pb.authStore.save(result.token,result.record);
    }catch(error){
      const status=error && typeof error==='object' && 'status' in error ? error.status : 0;
      if(status===429)return setStatus('Too many attempts. Try again later.');
      if(status===400){setDigits('');return setStatus('Incorrect or expired code.')}
      return setStatus('Could not verify the code. Check your connection and try again.');
    }
    setChallenge('');
    setDigits('');
    await unlock();
  }

  async function unlock() {
    setPassword('');
    setCodeId('');
    const first = !(await client.current!.collection('vaults').getFullList()).length;
    setNewVault(first);
    setSecret(first ? generateSecret() : '');
    setPhase('key');
  }

  async function emailSignIn(input: string) {
    const url = new URL(input);
    const match = /^#gari-login=([a-zA-Z0-9]+)\.(\d{8})$/.exec(url.hash);
    if (url.origin + url.pathname !== client.current!.baseURL + '/signin.html' || !match ||
      !codeId || match[1] !== codeId) throw new Error('Use the link from this sign-in request.');
    await users().authWithOTP(codeId, match[2]!);
    await unlock();
  }

  useEffect(() => {
    if (!codeId || !location.protocol.endsWith('-extension:')) return;
    function message(port: ReturnType<typeof browser.runtime.connect>) {
      const sender = port.sender;
      if (!sender?.url || sender.id !== browser.runtime.id || sender.frameId !== 0 || port.name !== 'gari-email') return;
      const url = new URL(sender.url);
      if (url.origin + url.pathname !== client.current?.baseURL + '/signin.html') return;
      port.onMessage.addListener(link => { if (typeof link === 'string') void run(() => emailSignIn(link)); });
      port.postMessage('confirm');
    }
    browser.runtime.onConnect.addListener(message);
    return () => browser.runtime.onConnect.removeListener(message);
  }, [codeId, busy]);

  async function sessions() {
    setDevices(await client.current!.send<Session[]>('/api/gari/devices',{method:'GET'}));
  }

  async function signIn(create: boolean) {
    activeClient();
    if (codeId) return emailSignIn(password);
    else {
      if (create) await users().create({ email, password, passwordConfirm: password });
      try {
        await users().authWithPassword(email.trim().toLowerCase(), password);
      } catch(error) {
        const status=error && typeof error==='object' && 'status' in error ? error.status : 0;
        if(status===429)return setStatus('Too many attempts. Try again later.');
        if(status===400||status===401)return setStatus('Check your email and password, or use an email code.');
        return setStatus('Could not sign in. Check your connection and try again.');
      }
    }
    await unlock();
  }

  async function enable() {
    vault.current = (await importSecret(secret)).key;
    sync.current = await connectVault(client.current!, secret, db);
    setSecret('');
    setSyncLabel('Connecting…');
    setPhase('active');
  }

  function disconnect() {
    const pb = client.current;
    setDevices([]);
    setProviders([]);
    setFixture(false);
    sync.current = null;
    vault.current = null;
    client.current = null;
    pb?.cancelAllRequests();
    pb?.authStore.clear();
    setPhase(hosted ? 'login' : 'server');
    setPasswordAvailable(undefined);
    setSyncLabel('');
    setPasswordMode(false);
    setChallenge('');
    setDigits('');
    setEmail('');
    setCodeId('');
    setSecret('');
    setPassword('');
    setNewEmail('');
    setStatus('');
  }

  useEffect(() => {
    if (phase !== 'active') return;
    const pb = client.current!;
    const synchronize = sync.current!;
    let disposed = false;
    let working = false;
    let scheduled = false;
    let timer: number;
    async function perform() {
      if (disposed) return;
      if (working) { scheduled = true; return; }
      working = true;
      try {
        const result = await synchronize();
        if (disposed) return;
        setSyncLabel('Synced '+new Date().toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
        setStatus(result.count + ' synced');
        if (result.changed) refresh.current();
      } catch (error) {
        if (!disposed && error instanceof Error && 'status' in error && error.status === 401) {
          disconnect();
          setStatus('Session ended.');
          return;
        }
        if (!disposed) setSyncLabel(navigator.onLine?'Failed':'Paused · Offline');
        if (!disposed) setStatus(navigator.onLine && error instanceof Error ? error.message : 'Offline');
      } finally {
        working = false;
        if (scheduled && !disposed) { scheduled = false; schedule(); }
      }
    }
    function schedule() {
      clearTimeout(timer);
      timer = window.setTimeout(() => void perform(), 400);
    }
    trigger.current = schedule;
    const local = liveQuery(() => db.annotations.toArray()).subscribe({next: schedule,
      error: () => setStatus('Local monitoring failed.')});
    const changes = pb.collection('changes');
    void changes.subscribe('*', schedule).catch(() => {
      if (!disposed) setStatus('Live updates unavailable. Sync retries automatically.');
    });
    window.addEventListener('online', schedule);
    const poll = window.setInterval(schedule, 60000);
    const token = window.setInterval(() => {
      void pb.collection('users').authRefresh().catch(() => {
        if (!disposed) setStatus('Session renewal failed. Sign in again.');
      });
    }, 30 * 60 * 1000);
    return () => {
      disposed = true;
      local.unsubscribe();
      void changes.unsubscribe('*').catch(() => {});
      clearInterval(poll);
      clearInterval(token);
      clearTimeout(timer);
      window.removeEventListener('online', schedule);
    };
  }, [phase]);

  function navigate(section: 'library' | 'groups' | 'network') {
    const groups = document.getElementById('shared-groups') as HTMLDetailsElement | null;
    const network = document.querySelector<HTMLDetailsElement>('#my-network > details');
    if (groups) groups.open = section === 'groups';
    if (network) network.open = section === 'network';
    if (section === 'library') window.dispatchEvent(new Event('gari:open-library'));
    else (section === 'groups' ? groups : network)?.scrollIntoView({block:'nearest'});
  }

  return <details id="account" open>
    <summary>Account</summary>
    {phase === 'active' && <nav aria-label="Workspace">
      <button onClick={() => navigate('library')}>My Library</button>
      <button onClick={() => navigate('network')}>My Network</button>
      <button onClick={() => navigate('groups')}>My Groups</button>
    </nav>}
    {phase==='local'&&loaded&&<section aria-label="Optional sign-in">
      <p>{configured ? 'Sign in to sync across devices. Your library stays local until you start sync.' :
        'Your library is on this device. Online sign-in isn’t set up in this build.'}</p>
      <div class="controls">
        {configured&&<>
          <button class="pref-primary" disabled={busy} onClick={()=>{setStatus('');setPhase('login')}}>Sign in by email</button>
          <button disabled={busy} onClick={()=>void run(showPassword)}>Use password</button>
        </>}
        <button disabled={busy} onClick={localOnly}>Stay on this device</button>
        <button disabled={busy} onClick={()=>{disconnect();setServer('');setPhase('server')}}>Use custom server</button>
      </div>
      {configured&&<small>Account service · {new URL(configured).host}</small>}
    </section>}
    {phase==='server'&&<p>Enter the address of a Gari server you trust.</p>}
    {phase==='login'&&<p>{challenge ? 'Code sent to '+email : new URL(server).host+' · Email cannot recover your sync key.'}</p>}
    <div class="controls">
      {phase === 'server' && loaded && <>
        <input aria-label="Sync server" type="url" placeholder="https://sync.example.org" disabled={busy} value={server} onInput={event => setServer(event.currentTarget.value)}/>
        <button class="pref-primary" disabled={busy||!server.trim()} onClick={() => void run(connect)}>Connect</button>
        {configured&&<button disabled={busy} onClick={()=>{disconnect();setServer(configured);setPhase('local')}}>Back</button>}
      </>}
      {phase === 'login' && challenge && <form class="controls" onSubmit={event=>{event.preventDefault();void run(verifyCode)}}>
        <input aria-label="Email code" placeholder="8-digit code" type="text" autoComplete="one-time-code"
          inputMode="numeric" pattern="[0-9]{8}" maxLength={8} disabled={busy} required value={digits}
          onInput={event=>setDigits(event.currentTarget.value.replace(/[^0-9]/g,''))}/>
        <button class="pref-primary" disabled={busy||digits.length!==8} type="submit">Verify code</button>
        <button type="button" disabled={busy} onClick={()=>void run(sendCode)}>Resend code</button>
        <button type="button" disabled={busy} onClick={()=>{setChallenge('');setDigits('');setStatus('')}}>Change email</button>
      </form>}
      {phase === 'login' && !challenge && <>
        <form class="controls" style={{width:'100%'}} onSubmit={event=>{
          event.preventDefault();void run(usePassword?()=>signIn(false):sendCode);
        }}>
        <input required aria-label="Account email" placeholder="Email" type="email" autoComplete="username" value={email}
          disabled={busy||!!codeId} onInput={event => setEmail(event.currentTarget.value)}
          />
        {(!usePassword||legacy)&&!codeId&&<button type={legacy?'button':'submit'} class="pref-primary" disabled={busy||!email.trim()} onClick={legacy?()=>void run(sendCode):undefined}>Send code</button>}
        {usePassword&&<>
          <input required disabled={busy} aria-label="Account password" type="password" placeholder={codeId ? 'Paste sign-in link' : 'Password'}
            autoComplete={codeId ? 'off' : 'current-password'} value={password}
            onInput={event => setPassword(event.currentTarget.value)}/>
          <button type="submit" class="pref-primary" disabled={busy||!email.trim()||!password}>Sign in</button>
        </>}
        {!legacy&&passwordAvailable!==false&&<button type="button" disabled={busy} onClick={()=>void run(showPassword)}>
          {passwordMode?'Use email code':'Use password'}</button>}
        </form>
        {!legacy&&!usePassword&&<small>New here? A code creates your account. Your email goes to this service and its mail provider.</small>}
        {usePassword&&<>
          {legacy&&!codeId && <button disabled={busy} onClick={() => void run(() => signIn(true))}>Create account</button>}
          {legacy&&<button disabled={busy} onClick={() => void run(async () => {
            const result = await users().requestOTP(email);
            setCodeId(result.otpId);
            setPassword('');
            setStatus('Check your email.');
          })}>Email link</button>}
          <button disabled={busy||!email.trim()} onClick={() => void run(async () => {
            await activeClient().collection('users').requestPasswordReset(email.trim().toLowerCase());
            setStatus('If you have an account, check your email for a password link.');
          })}>{legacy?'Reset password':'Set or reset password'}</button>
        </>}
        {hosted&&!providers.length&&<details><summary>Other options</summary><button disabled={busy} onClick={()=>void run(discover)}>Check sign-in providers</button></details>}
        {!!providers.length&&<p>Choosing a provider opens its sign-in page. The provider learns you are signing in here and can share your account ID, email and profile with this server.</p>}
        {providers.map(provider => <button key={provider} disabled={busy} onClick={() => void run(async () => {
          await users().authWithOAuth2({provider});
          await unlock();
        })}>{({apple: 'Apple', google: 'Google', github: 'GitHub'})[provider as 'apple' | 'google' | 'github']}</button>)}
        <button disabled={busy} onClick={()=>{disconnect();if(hosted)setPhase('local')}}>Back</button>
      </>}
      {(phase==='server'||phase==='login')&&<button disabled={busy} onClick={localOnly}>Stay on this device</button>}
      {phase === 'key' && <>
        <p>Signed in. Only your sync key unlocks your encrypted library.</p>
        <p>{newVault ? 'Save this key. You’ll need it on each device.' : 'Enter your saved sync key.'} Sync merges this device’s annotations with your account.</p>
        {newVault ? <input aria-label="Sync key" readOnly autoComplete="off" value={secret}/> :
          <input aria-label="Sync key" type="password" autoComplete="off" value={secret}
            onInput={event => setSecret(event.currentTarget.value)}/>}
        {newVault && <button onClick={() => void run(async () => {
          await navigator.clipboard.writeText(secret);
          setStatus('Copied');
        })}>Copy key</button>}
        <button disabled={busy || !secret} onClick={() => void run(enable)}>Start sync</button>
      </>}
      {phase === 'active' && <>
        <button onClick={() => trigger.current()}>Sync now</button>
        <button disabled={busy} onClick={() => void run(async () => {
          await users().requestVerification(client.current!.authStore.record!.email);
          setStatus('Check your email.');
        })}>Verify email</button>
        <input aria-label="New email" placeholder="New email" value={newEmail} type="email"
          onInput={event => setNewEmail(event.currentTarget.value)}/>
        <button disabled={busy || !newEmail} onClick={() => void run(async () => {
          await users().requestEmailChange(newEmail);
          setStatus('Check your email.');
        })}>Change email</button>
        <button disabled={busy} onClick={() => void run(async () => {
          await client.current!.send('/api/gari/revoke', {method: 'POST'});
          disconnect();
        })}>Sign out everywhere</button>
      </>}
      {(phase === 'active' || phase === 'key') && <>
        <button disabled={busy} onClick={() => void run(sessions)}>Devices</button>
        <button disabled={busy} onClick={() => void run(async () => {
          try { await client.current!.send('/api/gari/devices/current', {method:'DELETE'}); }
          finally { disconnect(); }
        })}>Sign out</button>
        <button disabled={busy} onClick={() => void run(async () => {
          if (!confirm('Permanently delete this account and all server copies? Local annotations stay on this device.')) return;
          const pb = client.current!;
          const owner = pb.authStore.record!.id;
          await users().delete(owner);
          disconnect();
          await db.transaction('rw', db.syncState, async () => {
            if ((await db.syncState.get('library'))?.owner === pb.baseURL + '/' + owner) await db.syncState.delete('library');
          });
        })}>Delete account</button>
      </>}
    </div>
    {devices.length > 0 && <section aria-label="Active devices">
      {devices.map(device => <div class="controls" key={device.id}>
        <span>{device.label} · {new Date(device.seen.replace(' ','T')).toLocaleString()}</span>
        {device.current ? <span>This device</span> : <button disabled={busy} onClick={() => void run(async () => {
          await client.current!.send('/api/gari/devices/' + device.id, {method:'DELETE'});
          await sessions();
        })}>Revoke device</button>}
      </div>)}
    </section>}
    <output role="status">{status}</output>
    {phase === 'active' && client.current && vault.current && <Groups client={client.current} vault={vault.current}/>}
    {phase === 'active' && client.current && <div id="my-network"><Publishing client={client.current}/></div>}
  </details>;
}
