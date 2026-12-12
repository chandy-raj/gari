// SPDX-License-Identifier: AGPL-3.0-or-later
import { type MemoryImage, validMemory } from './memory-data';
import { sharedUrl } from './privacy';
import { digest } from './study-dictionary';
export interface CardDraft {
  front: string;
  back: string;
  url: string;
  includeSource: boolean;
  memory?: MemoryImage;
  includeImage: boolean;
}
export type Prepared = {
  front: string;
  back: string;
  deck: string;
  type: string;
  tag: string;
  picture?: string;
};
export const endpoint = 'http://127.0.0.1:8765/';
const esc = (raw: string) =>
  raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replace(/\r?\n/g, '<br>');
function safeName(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    !!raw.trim() &&
    raw === raw.trim() &&
    raw.length <= 200 &&
    !/[\p{Cc}\p{Cf}<>]/u.test(raw) &&
    !['__proto__', 'prototype', 'constructor'].includes(raw)
  );
}
export function sourceUrl(raw?: string) {
  try {
    return raw ? sharedUrl(raw) : '';
  } catch {
    return '';
  }
}
export function cloze(value: string, type: string) {
  return /cloze/i.test(type) && !/\{\{c[1-9]\d*::[^}]+\}\}/.test(value) ? '{{c1::' + value + '}}' : value;
}
export async function prepareNotes(cards: CardDraft[], deck: string, type: string) {
  if (!safeName(deck) || !safeName(type)) throw Error('Choose a deck and note type.');
  const seen = new Set<string>();
  const notes: Prepared[] = [];
  for (const draft of cards) {
    const front = cloze(draft.front.trim(), type);
    if (!draft.front.trim()) throw Error('Write the front of each card.');
    if (!/cloze/i.test(type) && /\{\{c\d+::/.test(front)) throw Error('Select a Cloze note type first.');
    const tag = 'gari_' + (await digest(JSON.stringify([deck, type, front.normalize('NFC')])));
    if (seen.has(tag)) continue;
    seen.add(tag);
    const url = draft.includeSource ? sourceUrl(draft.url) : '';
    const source = url ? '<a href="' + esc(url) + '">' + esc(url) + '</a>' : '';
    const credit = draft.includeImage && validMemory(draft.memory) ? draft.memory : undefined;
    if (draft.includeImage && !credit) throw Error('Remove the unsupported memory image first.');
    const back = [
      esc(draft.back),
      source,
      credit && credit.kind !== 'sticker' ? esc([credit.title, credit.creator, credit.license, credit.source].join(' · ')) : '',
    ]
      .filter(Boolean)
      .join('<br>');
    notes.push({ deck, type, front: esc(front), back, tag, picture: credit?.data.split(',')[1] });
  }
  return notes;
}
const unavailable = () => Error('Open Anki with AnkiConnect, then retry.');
class AnkiAccessError extends Error {}
export function ankiClient(
  fetcher: typeof fetch,
  authorized: () => Promise<boolean> = async () => true,
  getKey: () => Promise<string | undefined> = async () => undefined,
) {
  async function invoke(action: string, params: Record<string, unknown> = {}) {
    if (!(await authorized())) throw Error('Unlock Gari before using Anki.');
    const key = action === 'requestPermission' ? undefined : await getKey();
    if (key && !(await authorized())) throw Error('Unlock Gari before using Anki.');
    let response;
    try {
      response = await fetcher(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(action === 'requestPermission' ? 45000 : 6000),
        body: JSON.stringify({ action, version: 6, params, ...(key ? { key } : {}) }),
      });
      if (!response.ok || Number(response.headers.get('content-length')) > 1024 * 1024) throw unavailable();
      const text = await response.text();
      if (text.length > 1024 * 1024) throw unavailable();
      const reply = JSON.parse(text);
      if (typeof reply?.error === 'string' && /api[ _-]?key/i.test(reply.error))
        throw new AnkiAccessError('Check the AnkiConnect key in Settings → Integrations.');
      if (!reply || reply.error !== null || !Object.hasOwn(reply, 'result')) throw unavailable();
      return reply.result as unknown;
    } catch (error) {
      if (error instanceof AnkiAccessError) throw error;
      throw unavailable();
    }
  }
  async function names(action: string, params?: Record<string, unknown>) {
    const list = await invoke(action, params);
    if (!Array.isArray(list) || !list.length || !list.every(safeName)) throw unavailable();
    return list as string[];
  }
  return {
    async requestAccess() {
      const result = await invoke('requestPermission');
      if (
        !result ||
        typeof result !== 'object' ||
        !('permission' in result) ||
        result.permission !== 'granted'
      )
        throw Error('Allow this extension in AnkiConnect, then test again.');
      if ('requireApikey' in result && result.requireApikey && !(await getKey()))
        throw Error('Enter your AnkiConnect API key, then test again.');
    },
    async connect() {
      return { decks: await names('deckNames'), types: await names('modelNames') };
    },
    async create(deck: string) {
      if (!safeName(deck)) throw Error('Enter a deck name.');
      const id = await invoke('createDeck', { deck });
      if (!Number.isSafeInteger(id)) throw unavailable();
    },
    async send(notes: Prepared[]) {
      const models = new Map<string, string[]>();
      let added = 0,
        existing = 0;
      for (const item of notes) {
        const { deck, type, tag } = item;
        const fields = models.get(type) ?? (await names('modelFieldNames', { modelName: type }));
        models.set(type, fields);
        if (fields.length < 2 || fields[0] === fields[1])
          throw Error('Choose a note type with at least two fields.');
        // The tag is deterministic. If addNote committed but the reply was lost,
        // a retry finds the first note without disclosing the passage in the search.
        const found = await invoke('findNotes', { query: 'tag:' + tag });
        if (!Array.isArray(found) || !found.every(Number.isSafeInteger)) throw unavailable();
        if (found.length) {
          existing++;
          continue;
        }
        const note = {
          deckName: deck,
          modelName: type,
          fields: { [fields[0]!]: item.front, [fields[1]!]: item.back },
          options: { allowDuplicate: false },
          tags: [tag],
          ...(item.picture
            ? { picture: [{ data: item.picture, filename: tag + '.webp', fields: [fields[0]] }] }
            : {}),
        };
        const id = await invoke('addNote', { note });
        if (!Number.isSafeInteger(id)) throw unavailable();
        added++;
      }
      return { added, existing };
    },
  };
}
