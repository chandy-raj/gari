// SPDX-License-Identifier: AGPL-3.0-or-later
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir='site/dist/';
const read=name=>readFileSync(dir+name,'utf8');
const asset=(name,type)=>'data:'+type+';base64,'+readFileSync(dir+name).toString('base64');
const hash=text=>"'sha256-"+createHash('sha256').update(text).digest('base64')+"'";
const code=read('try.js').replaceAll('</script','<\\/script');
const css=read('site.css').replace(/url\(([^)]+)\)/g,(_,name)=>'url('+asset(name,name.endsWith('.woff2')?'font/woff2':'image/svg+xml')+')');
const content=read('try.html').split('<body>')[1].split('</main>')[0].replace(/<nav[\s\S]*?<\/nav>/,'').replace('href="index.html"','href="#main"').replace(/<script[^>]+><\/script>/g,'');
const csp="default-src 'none'; style-src data:; script-src "+hash(code)+"; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'";
writeFileSync(process.argv[2]||'.output/Gari-sample.html','<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>Try Gari offline</title><link rel="stylesheet" href="data:text/css;base64,'+Buffer.from(css).toString('base64')+'"></head><body>'+content+'</main><script type="module">'+code+'</script></body></html>');
