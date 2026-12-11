// SPDX-License-Identifier: AGPL-3.0-or-later
const main = document.querySelector('main');
const state = document.querySelector('output');
const decode = encoded => Uint8Array.from(atob(encoded), value => value.charCodeAt(0));

function render(item) {
  const article = document.createElement('article');
  const title = document.createElement('h2');
  const link = document.createElement('a');
  if (/^https?:\/\//i.test(item.url)) link.href = item.url;
  link.textContent = item.title || item.url;
  link.rel = 'noreferrer';
  title.append(link);
  article.append(title);
  const highlight = document.createElement('mark');
  highlight.className = item.color;
  highlight.textContent = item.quote;
  const copy = document.createElement('p');
  const start = item.quote ? item.snapshot.indexOf(item.quote) : -1;
  if (start < 0) copy.append(highlight, item.snapshot ? '\n' + item.snapshot : '');
  else copy.append(item.snapshot.slice(0, start), highlight, item.snapshot.slice(start + item.quote.length));
  const note = document.createElement('p');
  note.textContent = item.note;
  article.append(copy, note);
  if (typeof item.image === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(item.image)) {
    const image = document.createElement('img');
    image.alt = 'Shared image';
    image.src = item.image;
    article.append(image);
  }
  if (Array.isArray(item.legend) && item.legend.length) {
    const key=document.createElement('aside');
    key.setAttribute('aria-label','Color key');
    key.textContent=item.legend.map(([symbol,meaning])=>symbol+' · '+meaning).join(' / ');
    article.append(key);
  }
  main.append(article);
}

async function open() {
  const [id, secret] = location.hash.slice(1).split('.');
  if (!/^[a-z0-9]{15}$/.test(id) || !secret) throw new Error();
  const response = await fetch('/api/collections/shares/records/' + id, {credentials: 'omit', cache: 'no-store'});
  if (!response.ok) throw new Error();
  const {payload} = await response.json();
  const key = await crypto.subtle.importKey('raw', decode(secret), 'AES-GCM', false, ['decrypt']);
  const bytes = decode(payload);
  const message = await crypto.subtle.decrypt({
    // Original authenticated bytes are required to read existing shared snapshots.
    name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode('larder-v1:share'),
  }, key, bytes.slice(12));
  JSON.parse(new TextDecoder().decode(message)).forEach(render);
  state.remove();
}
open().catch(() => { state.textContent = 'Link unavailable or invalid.'; });
window.addEventListener('hashchange', () => location.reload());
