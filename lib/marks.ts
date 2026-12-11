// SPDX-License-Identifier: AGPL-3.0-or-later
import type {Annotation} from './model';

export const glyphs = {
  Question:'❓', Surprise:'😮', Important:'⭐', Reread:'🔁', Agree:'👍', Disagree:'👎'
};

const reactionIcons = new Map(Object.entries(glyphs).map(([label, glyph]) => [label.toLowerCase(), glyph]));

export function isReaction(name: unknown): name is string {
  return typeof name === 'string' && reactionIcons.has(name);
}

export function reactionNames(row: Annotation): string[] {
  return Array.isArray(row.reactions) ? [...new Set(row.reactions.filter(isReaction))] : [];
}

export function reactionLabel(name: string): string {
  return isReaction(name) ? reactionIcons.get(name) + ' ' + name : name;
}

export function reactionGlyphs(row: Annotation): string[] {
  return reactionNames(row).map(name => reactionIcons.get(name)!);
}

// A user can choose a familiar emoji for a custom meaning. Keep those symbols distinct.
export function builtInReaction(row: Annotation): string | undefined {
  return row.mark === 'symbol' && isReaction(row.meaning) && reactionIcons.get(row.meaning) === row.symbol
    ? row.meaning : undefined;
}

export const markNames = ['Underline','Box','Circle','Arrow', ...Object.keys(glyphs), 'Custom symbol'];
export type MarkFields=Pick<Annotation,'anchor'|'mark'|'symbol'|'meaning'|'destination'|'reactions'>;
export function markTitle(row:Annotation){
  if(!row.mark||row.mark==='highlight')
    return reactionNames(row).map(reactionLabel).join(' · ');
  if(row.mark==='symbol')return [row.symbol,row.meaning].filter(Boolean).join(' · ')||'Symbol';
  if(row.mark==='arrow'&&row.arrowLabel)return 'Arrow · '+row.arrowLabel;
  return row.mark[0]!.toUpperCase()+row.mark.slice(1);
}
export function markedPassage(row:Annotation){
  return [row.anchor?.quote.exact,row.destination?.quote.exact].filter(Boolean).join(' → ');
}
