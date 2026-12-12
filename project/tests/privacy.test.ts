// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-or-later
import {it,expect} from 'vitest';
import {extractSnapshot,sharedUrl} from '../lib/privacy';
import {pageUrl} from '../lib/model';
import {markdown} from '../lib/markdown';
it('excludes form values, hidden content and editable regions from offline captures',()=>{
 document.body.innerHTML='<main><p>Readable text</p><p hidden>secret</p><span style="display:none">secret</span><div contenteditable>secret</div><form>secret<input value="secret"></form><script>secret</script><textarea>secret</textarea></main>';
 expect(extractSnapshot(document)).toBe('Readable text');
});
it('removes credentials and sensitive parameters from storage and all query fields from public links',()=>{
 const url='https://user:pass@example.org/page?id=33&access_token=secret&Signature=private#key';
 expect(pageUrl(url)).toBe('https://example.org/page?id=33');
 expect(sharedUrl(url)).toBe('https://example.org/page');
 expect(()=>pageUrl('javascript:alert(1)')).toThrow();
});
it('renders Markdown without active elements or remote pixels',()=>{
 expect(markdown('**Safe** ![pixel](https://example.com/pixel) <script>alert(1)</script>')).toContain('<strong>Safe</strong>');
 expect(markdown('![pixel](https://example.com/pixel) <script>alert(1)</script>')).not.toMatch(/img|script|example.com/);
});
import {capture} from '../lib/anchor';
it('does not include input, form text or hidden values in a saved selector',()=>{
 document.body.innerHTML='<form>password</form><span hidden>hidden</span><p>Just this</p><div contenteditable>secret</div>';
 const range=document.createRange();range.selectNodeContents(document.querySelector('p')!);
 expect(capture(document.body,range).quote).toEqual({type:'TextQuoteSelector',exact:'Just this',prefix:'',suffix:''});
 range.selectNodeContents(document.querySelector('form')!);
 expect(()=>capture(document.body,range)).toThrow();
 expect(pageUrl('https://example.test/?utm_campaign=test&fbclid=123&session_id=abc&id=1')).toBe('https://example.test/?id=1');
});
