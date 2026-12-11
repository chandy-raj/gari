// SPDX-License-Identifier: AGPL-3.0-or-later
import {it,expect} from 'vitest';
import {makeIndex,type Annotation} from '../lib/model';
it('searches 10,000 indexed records in under 50ms',()=>{
 const rows:Annotation[]=Array.from({length:10000},(_,i)=>({id:String(i),title:'Book '+i,url:'https://example.org/'+i,note:'research word'+i,tags:['tag'+i],created:'2025',color:'moss'}));
 const find=makeIndex(rows);
 const start=performance.now();
 expect(find('word9981').map(r=>r.id)).toEqual(['9981']);
 const elapsed=performance.now()-start;
 console.log('Indexed query in ms',elapsed);
 expect(elapsed).toBeLessThan(50);
});
