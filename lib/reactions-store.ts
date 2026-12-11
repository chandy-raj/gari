// SPDX-License-Identifier: AGPL-3.0-or-later
import {db} from './db';
import {builtInReaction,isReaction,reactionNames} from './marks';
import {isHighlight,presentedHighlight,reactionGroups} from './reactions';

export async function toggleStoredReaction(id:string,name:string,sourceUrl?:string) {
  if(!isReaction(name))throw Error('Choose an available reaction.');
  return db.transaction('rw',db.annotations,async()=>{
    const row=await db.annotations.get(id);
    if(!row || (sourceUrl!==undefined&&row.url!==sourceUrl) || (!isHighlight(row)&&!builtInReaction(row))) {
      throw Error('Reopen this highlight and try again.');
    }
    const page=await db.annotations.where('url').equals(row.url).sortBy('created');
    const others=reactionGroups(page).get(id)??[];
    const base=presentedHighlight(row);
    const names=new Set(reactionNames(base));
    const old=others.filter(r=>builtInReaction(r)===name);
    if(names.has(name)||old.length) {
      names.delete(name);
      // Only remove legacy emoji-only marks that the user explicitly toggled
      // off. No original highlights or independent notes are removed.
      if(old.length)await db.annotations.bulkDelete(old.map(r=>r.id));
    } else names.add(name);
    const next={...base,reactions:[...names],updated:new Date().toISOString()};
    await db.annotations.put(next);
    return presentedHighlight(next,others.filter(r=>!old.includes(r)));
  });
}
