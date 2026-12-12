// SPDX-License-Identifier: AGPL-3.0-or-later
import sharp from 'sharp';
import {mkdirSync,writeFileSync} from 'node:fs';
const quill='<path stroke="currentColor" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round" fill="none" d="M12 53 42 22M19 46C13 24 32 12 53 10c-1 9-3 16-7 21l-10 3 6 1c-6 8-13 11-23 11Z"/>';
const svg=(w,h,body)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'">'+body+'</svg>');
mkdirSync('../docs/assets',{recursive:true});
for(const [theme,bg,fg] of [['dark','#000000','#EDEBE7'],['light','#F7F5F2','#1F1F1F']]){
 const folder=theme==='dark'?'public/icon':'public/icon-light';
 mkdirSync(folder,{recursive:true});
 const drawing='<g color="'+fg+'">'+quill+'</g>';
 writeFileSync(theme==='dark'?'public/quill.svg':'public/quill-light.svg', svg(64,64,drawing));
 const icon=svg(512,512,'<g transform="scale(8)"><rect width="64" height="64" rx="14" fill="'+bg+'"/>'+drawing+'</g>');
 for(const size of [16,32,48,64,96,128,180,192,256,512]){
  await sharp(icon).resize(size).png().toFile(folder+'/'+size+'.png');
 }
 const word='<path fill="none" stroke="'+fg+'" stroke-width="13" d="M98 19A50 50 0 1 0 96 96V60H61M192 34v77M192 72a36 36 0 1 1-72 0 36 36 0 1 1 72 0M223 34v77M223 69q1-35 35-35M280 34v77"/><circle cx="280" cy="10" r="8" fill="'+fg+'"/>';
 const card=svg(1200,630,'<rect width="1200" height="630" fill="'+bg+'"/><g transform="translate(277 191) scale(3.85)">'+drawing+'</g><g transform="translate(562 239) scale(1.3)">'+word+'</g>');
 await sharp(card).png().toFile('../docs/assets/og-'+theme+'.png');
}
