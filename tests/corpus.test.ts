// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-or-later
import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {capture,restore} from '../lib/anchor';
const pages = JSON.parse(readFileSync('tests/corpus.json','utf8')) as {url:string;html:string}[];
it('contains 50 unique site fixtures',()=>expect(new Set(pages.map(p=>p.url)).size).toBe(50));
it.each(pages.map(p=>[p.url,p.html] as const))('reattaches after edits on %s',(_,html)=>{
  document.body.innerHTML=html;
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  let node=walker.nextNode();
  while(node && (node.textContent!.trim().length<10 || node.parentElement?.closest('textarea, form, input, select, button, [contenteditable], [hidden], [aria-hidden=true]'))) node=walker.nextNode();
  expect(node).toBeTruthy();
  const selection=new Range();
  selection.selectNodeContents(node!);
  const anchor=capture(document.body,selection);
  const quote=selection.toString();
  document.body.prepend('Inserted before the quote.');
  node!.parentNode!.insertBefore(document.createElement('span'),node);
  expect(restore(document.body,anchor)?.toString()).toEqual(quote);
});
