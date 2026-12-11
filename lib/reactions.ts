// SPDX-License-Identifier: AGPL-3.0-or-later
import type {Annotation} from './model';
import {builtInReaction,reactionNames} from './marks';

export function isHighlight(row:Annotation) {
  return !!row.anchor && (!row.mark || row.mark==='highlight') && !row.destination;
}

// Older versions saved every reaction as its own margin symbol. Group only
// those records at the same anchor, never unrelated notes, drawings or pages.
function key(row:Annotation) {
  const a=row.anchor;
  if (!a?.quote.exact || !Number.isSafeInteger(a.position?.start) || !Number.isSafeInteger(a.position?.end) ||
      a.position.start<0 || a.position.end<=a.position.start) return;
  return JSON.stringify([row.url,row.source,row.pdfPage,row.book,row.parentId,!!row.private,
    a.position.start,a.position.end,a.quote.exact]);
}
function standalone(row:Annotation) {
  return !!(row.note||row.tags.length||row.collection||row.collections?.length||row.memory||row.sticky||
    row.description||row.reflection||row.image||row.destination||row.later||row.watch||row.shared);
}

export function reactionGroups(rows:Annotation[]) {
  const byKey=new Map<string,Annotation[]>();
  const groups=new Map<string,Annotation[]>();
  for (const row of rows) {
    if (!builtInReaction(row)) continue;
    const id=key(row);
    if (id) byKey.set(id,[]);
  }
  if (!byKey.size) return groups;
  for (const row of rows) {
    if (!isHighlight(row)&&!builtInReaction(row)) continue;
    const id=key(row);
    if(id) byKey.get(id)?.push(row);
  }
  for (const members of byKey.values()) {
    const independent=members.filter(r=>isHighlight(r)||standalone(r));
    const symbols=members.filter(r=>builtInReaction(r)&&!standalone(r)).sort((a,b)=>a.created.localeCompare(b.created)||a.id.localeCompare(b.id));
    // Do not hide edits if there are multiple possible owners.
    if(independent.length>1)continue;
    const owner=independent[0]??symbols.shift();
    if(owner&&symbols.length) groups.set(owner.id,symbols);
  }
  return groups;
}
export function presentedHighlight(row:Annotation,others:Annotation[]=[]):Annotation {
  if (!builtInReaction(row)&&!others.length) return row;
  const names=new Set(reactionNames(row));
  for (const record of [row,...others]) {
    const name=builtInReaction(record);
    if(name) names.add(name);
  }
  return {...row,mark:'highlight',symbol:undefined,meaning:undefined,reactions:[...names]};
}
export function groupReactions(rows:Annotation[]):Annotation[] {
  if(!rows.some(row=>builtInReaction(row)))return rows;
  const groups=reactionGroups(rows);
  const hidden=new Set([...groups.values()].flat().map(row=>row.id));
  return rows.filter(row=>!hidden.has(row.id)).map(row=>presentedHighlight(row,groups.get(row.id)));
}
