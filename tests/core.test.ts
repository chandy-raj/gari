// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { capture, restore } from '../lib/anchor';
import { searchAnnotations, type Annotation } from '../lib/model';

describe('anchors', () => {
  it('restores a quote spanning nodes after text is inserted', () => {
    document.body.innerHTML = '<p>Before <em>selected</em> text after.</p>';
    const range = new Range();
    range.setStart(document.querySelector('em')!.firstChild!, 0);
    range.setEnd(document.querySelector('p')!.lastChild!, 5);
    const anchor = capture(document.body, range);
    document.body.prepend('New introduction. ');
    expect(restore(document.body, anchor)?.toString()).toBe('selected text');
  });
  it('leaves ambiguous matches unresolved rather than choosing a copy', () => {
    document.body.innerHTML = '<p>match</p>';
    const range = new Range();
    range.selectNodeContents(document.querySelector('p')!);
    const anchor = capture(document.body, range);
    document.body.innerHTML = '<p>!match match!</p>';
    expect(restore(document.body, anchor)).toBeNull();
  });
});
it('combines text and exact tag filters', () => {
  const row: Annotation = { id: 'one', url: 'https://example.test/', title: 'Field notes',
    note: 'Observations about moss', tags: ['plants'], color: 'moss', created: '2026-01-01' };
  expect(searchAnnotations([row], 'obs', 'plants')).toEqual([row]);
  expect(searchAnnotations([row], 'obs', 'plant')).toEqual([]);
});
it('requires a consistent XPath and position for equal-context repeated passages',()=>{
  const sentence='a'.repeat(40)+'unique'+'z'.repeat(40);
  document.body.innerHTML='<p>'+sentence+'</p><p>'+sentence+'</p>';
  const range=new Range();
  const node=document.body.lastElementChild!.firstChild!;
  range.setStart(node,40);range.setEnd(node,46);
  const anchor=capture(document.body,range);
  expect(restore(document.body,anchor)?.startContainer).toBe(node);
  expect(restore(document.body,{...anchor,path:undefined})).toBeNull();
  expect(restore(document.body,{...anchor,path:{...anchor.path!,value:'./node()[8]'}})).toBeNull();
  expect(restore(document.body,{...anchor,path:{...anchor.path!,value:'//script'}})).toBeNull();
  expect(restore(document.body,{...anchor,quote:{...anchor.quote,exact:''}})).toBeNull();
  expect(restore(document.body,{...anchor,quote:{...anchor.quote,exact:'absent'}})).toBeNull();
});
it('rejects collapsed and non-content selections',()=>{
  document.body.innerHTML='<script>ignore</script><textarea>hidden</textarea><p>included</p>';
  const range=new Range();
  range.selectNodeContents(document.body.firstElementChild!);
  expect(()=>capture(document.body,range)).toThrow();
  range.selectNodeContents(document.querySelector('p')!.firstChild!);
  range.collapse();
  expect(()=>capture(document.body,range)).toThrow();
});
