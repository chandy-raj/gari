// SPDX-License-Identifier: AGPL-3.0-or-later
import DOMPurify from 'dompurify';
import { marked } from 'marked';
export function markdown(value:string){
  return DOMPurify.sanitize(marked.parse(value,{async:false}),{
    ALLOWED_TAGS:['p','strong','em','code','pre','br','blockquote','ol','ul','li','del','h1','h2','h3','hr'],
    ALLOWED_ATTR:[]
  });
}
