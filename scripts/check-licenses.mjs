// SPDX-License-Identifier: AGPL-3.0-or-later
import {readFileSync,writeFileSync} from 'node:fs';
const allowed=new Set(['MIT','MIT-0','0BSD','BlueOak-1.0.0','ISC','BSD-2-Clause','BSD-3-Clause','Apache-2.0','OFL-1.1','LGPL-3.0-or-later','MPL-2.0','(MPL-2.0 OR Apache-2.0)','Apache-2.0 AND LGPL-3.0-or-later AND MIT','Apache-2.0 AND LGPL-3.0-or-later','CC0-1.0','(MIT AND Zlib)']);
const lines=['# Third-party notices','','The inventory covers runtime and optional packages in the application, companion and static site lockfiles. Build and test tools are excluded. Each package retains its own copyright and license. License texts are distributed in the upstream packages. The bundled Montserrat and Nunito font licenses are in [public/fonts](../../public/fonts).','','The local test and self-hosting instructions use PocketBase under the MIT license. The server binary is downloaded separately. Previous source versions carry the [original notice](../LEGACY_LICENSE.txt).'];
for(const prefix of ['','companion/','site/']){
 const {packages}=JSON.parse(readFileSync(prefix+'package-lock.json','utf8'));
 const rows=new Set();
 for(const [path,p] of Object.entries(packages)){
   if(!path||p.dev)continue;
   const name=p.name||path.split('node_modules/').at(-1);
   if(!allowed.has(p.license))throw Error('Unreviewed license for '+name+' '+p.license);
   rows.add('- '+name+' '+p.version+' ('+p.license+')');
 }
 lines.push('','## '+(prefix?prefix.slice(0,-1):'Browser and web library'),'',...([...rows].length?[...rows].sort():['No production dependencies.']));
}
const report=lines.join('\n')+'\n';
if(process.argv.includes('--write'))writeFileSync('docs/legal/THIRD_PARTY_NOTICES.md',report);
else if(readFileSync('docs/legal/THIRD_PARTY_NOTICES.md','utf8')!==report)throw Error('Refresh notices with node scripts/check-licenses.mjs --write');
