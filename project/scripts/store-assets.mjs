// SPDX-License-Identifier: AGPL-3.0-or-later
import sharp from 'sharp';
import {mkdirSync,copyFileSync} from 'node:fs';
const directory='../docs/assets';
mkdirSync(directory,{recursive:true});
const frames=['selection','annotation','grid-light','list-dark'];
for(const name of frames){
 const original='test-results/'+name+'.png';
 const {width,height}=await sharp(original).metadata();
 if(width!==1280||height!==800)throw Error('Unexpected screenshot dimensions');
 copyFileSync(original,directory+'/'+name+'.png');
}
const gif=await sharp(frames.map(name=>'test-results/'+name+'.png'),{join:{animated:true}}).gif({loop:0,delay:[1700,2600,3000,2600]}).toBuffer();
await sharp(gif,{animated:true}).gif({loop:0,delay:[1700,2600,3000,2600]}).toFile(directory+'/demo.gif');
for(const [width,height] of [[440,280],[1400,560]]){
 const size=Math.round(height*.57);
 const icon=await sharp('public/icon/512.png').resize(size).toBuffer();
 await sharp({create:{width,height,channels:3,background:'#f7f5f2'}}).composite([{input:icon,gravity:'centre'}]).png().toFile(directory+'/tile-'+width+'.png');
}
