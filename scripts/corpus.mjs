// SPDX-License-Identifier: AGPL-3.0-or-later
import {JSDOM} from 'jsdom';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFileSync} from 'node:fs';
const urls = `en.wikipedia.org/wiki/Moss ar.wikipedia.org/wiki/ماء he.wikipedia.org/wiki/מים ja.wikipedia.org/wiki/水 fr.wikipedia.org/wiki/Eau www.nasa.gov www.noaa.gov www.nps.gov/yell/index.htm www.loc.gov www.si.edu www.usgs.gov www.archives.gov www.gutenberg.org www.w3.org/TR/annotation-model/ developer.mozilla.org/en-US/docs/Web/API/Range nodejs.org/en/learn/getting-started/introduction-to-nodejs docs.python.org/3/tutorial/index.html www.rust-lang.org www.typescriptlang.org/docs/ react.dev/learn preactjs.com/guide/v10/getting-started/ vuejs.org/guide/introduction.html angular.dev www.gnu.org/philosophy/free-sw.html www.kernel.org www.debian.org www.sqlite.org/about.html www.postgresql.org/docs/current/intro-whatis.html www.docker.com www.mozilla.org/en-US/ www.chromium.org/Home/ www.webkit.org www.bbc.com/news www.theguardian.com/international www.npr.org www.reuters.com www.nytimes.com www.ft.com news.ycombinator.com stackoverflow.com/questions github.com/about www.eff.org www.un.org/en/ www.unesco.org/en www.worldbank.org www.who.int www.cern.ch home.cern/science/physics www.esa.int www.openstreetmap.org/about www.britannica.com/science/moss www.nature.com www.scientificamerican.com www.publicdomainreview.org www.python.org www.perl.org www.php.net www.ruby-lang.org/en/ www.swift.org www.r-project.org go.dev/doc/ www.iana.org/domains/reserved www.rfc-editor.org/rfc/rfc9110.html www.nist.gov www.whitehouse.gov www.canada.ca/en.html www.gov.uk www.europarl.europa.eu/portal/en www.bl.uk www.harvard.edu www.ox.ac.uk www.mit.edu www.cam.ac.uk www.linuxfoundation.org www.khanacademy.org www.unicef.org www.oecd.org`.split(' ');
const results=[];
async function collect(){
 while(urls.length && results.length<50) {
 const url='https://'+urls.shift();
 try {
 const {stdout}=await promisify(execFile)('curl',['-fsSL','--max-time','15',url],{maxBuffer:5e6});
 const {window}=new JSDOM(stdout);
 const root=window.document.body;
 for(const el of root.querySelectorAll('script,style,svg,template,noscript,iframe,object,form,canvas,video,audio,link,meta,embed,img')) el.remove();
 for(const el of root.querySelectorAll('*'))for(const attr of [...el.attributes])el.removeAttribute(attr.name);
 const walker=window.document.createTreeWalker(root,4);
 let n=0;
 for(let node=walker.nextNode();node;node=walker.nextNode()){
 const rtl=/[\u0590-\u08ff]/.test(node.data);
 node.data=node.data.replace(/\S+/gu,w=> (rtl?'نص':'term')+(++n)+'x'.repeat(Math.min(w.length,32)));
 }
 if(n>75 && results.length<50) results.push({url,html:root.innerHTML});
 window.close();
 } catch {console.log('Unavailable',url)}
 }
}
await Promise.all(Array.from({length:5},collect));
writeFileSync('tests/corpus.json',JSON.stringify(results.sort((a,b)=>a.url.localeCompare(b.url))));
console.log(results.length,'sanitized structural fixtures');
