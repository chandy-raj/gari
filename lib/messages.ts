// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';
import type { Annotation } from './model';

export type Request =
  | { kind: 'list' }
  | { kind: 'reaction'; id:string; name:string }
  | { kind: 'page'; url: string }
  | { kind: 'add'; row: Annotation }
  | { kind: 'memory'; id: string; memory: NonNullable<Annotation['memory']> | null }
  | { kind: 'sticky-layout'; id: string; layout: NonNullable<Annotation['sticky']>; orphaned: boolean }
  | { kind: 'edit'; id: string; changes: Partial<Pick<Annotation, 'note' | 'tags' | 'collections' | 'collection' | 'title' | 'description' | 'color' | 'later' | 'unread' | 'private' | 'symbol' | 'meaning' | 'arrowLabel'>> }
  | { kind: 'remove'; id: string };

export async function request(message: Request, onJump?: (id:string)=>void): Promise<Annotation[]> {
  const answer = await browser.runtime.sendMessage(message);
  if (!answer?.ok) throw new Error(answer?.error ?? 'Storage is unavailable.');
  if (typeof answer.jumpId === 'string') onJump?.(answer.jumpId);
  return answer.rows;
}
