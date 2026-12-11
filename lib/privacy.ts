// SPDX-License-Identifier: AGPL-3.0-or-later
export function sharedUrl(raw:string){
  const url=new URL(raw);
  if(!['http:','https:'].includes(url.protocol))throw Error('Unsupported URL');
  return url.origin+url.pathname;
}

export function extractSnapshot(doc:Document){
 const root=doc.querySelector('article,main')||doc.body;
 const parts:string[]=[];
 const walker=doc.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
   acceptNode(node){
     if(node.nodeType===Node.TEXT_NODE)return NodeFilter.FILTER_ACCEPT;
     const element=node as HTMLElement;
     if(element.matches('input,textarea,form,button,select,script,template,noscript,style,iframe,[hidden],[aria-hidden="true"],[contenteditable],[data-gari]'))return NodeFilter.FILTER_REJECT;
     const style=doc.defaultView?.getComputedStyle(element);
     if(style?.display==='none'||style?.visibility==='hidden')return NodeFilter.FILTER_REJECT;
     return NodeFilter.FILTER_ACCEPT;
   }
 });
 for(let node=walker.nextNode();node;node=walker.nextNode()){
   if(node.nodeType===Node.TEXT_NODE)parts.push(node.textContent||'');
   else if(/^(P|DIV|LI|SECTION|BR|H[1-6]|BLOCKQUOTE|PRE)$/.test(node.nodeName))parts.push('\n');
 }
 return parts.join('').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
