// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdir, rename, writeFile, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { digest, type Row, type Store } from './store.js';

export type Settings = {
  vault?: string;
  anki?: string;
  apiKey?: string;
  obsidian?: string;
};
const escapeHTML = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replace(/\r?\n/g, '<br>');
const quote = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => '> ' + line)
    .join('\n');

export function markdown(rows: Row[]): string {
  const first = rows[0];
  if (!first) return '';
  const meta = {
    url: first.url,
    title: first.title,
    author: first.author ?? '',
    tags: [...new Set(rows.flatMap((row) => row.tags))],
    date: first.created.slice(0, 10),
  };
  const frontmatter = Object.entries(meta).map(([key, value]) => key + ': ' + JSON.stringify(value));
  const body = rows.map((row) =>
    [
      '> [!gari-' + row.color + '] ' + row.color,
      quote(row.anchor?.quote.exact ?? row.title),
      '',
      row.note,
    ].join('\n'),
  );
  const header = ['---', ...frontmatter, '---'].join('\n');
  return [header, ...body].join('\n\n') + '\n';
}

function loopback(value: string) {
  const endpoint = new URL(value);
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname) ||
    !['http:', 'https:'].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new Error('Expected a loopback URL.');
  }
  return endpoint;
}

async function anki(config: Settings, action: string, params = {}) {
  const endpoint = loopback(config.anki ?? 'http://127.0.0.1:8765');
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ action, version: 6, params }),
    });
    if (!response.ok) throw new Error('Unavailable');
    const data = z
      .object({ result: z.unknown(), error: z.string().nullable() })
      .parse(await response.json());
    if (data.error) throw new Error('AnkiConnect: ' + data.error);
    return data.result;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('AnkiConnect:')) throw error;
    throw new Error('Open Anki with AnkiConnect · https://ankiweb.net/shared/info/2055492159', {
      cause: error,
    });
  }
}

async function obsidian(rows: Row[], config: Settings) {
  const name = 'Gari-' + digest(rows[0]!.url).slice(0, 24) + '.md';
  const text = markdown(rows);
  if (config.vault) {
    if (!isAbsolute(config.vault)) throw new Error('Set an absolute vault folder.');
    const temp = join(config.vault, randomUUID() + '.tmp');
    try {
      await mkdir(config.vault, { recursive: true });
      await writeFile(temp, text, { flag: 'wx', mode: 0o600 });
      await rename(temp, join(config.vault, name));
      return;
    } catch {
      await unlink(temp).catch(() => undefined);
    }
  }
  if (config.apiKey) {
    const endpoint = loopback(config.obsidian ?? 'https://127.0.0.1:27124');
    endpoint.pathname = '/vault/' + name;
    const result = await fetch(endpoint, {
      method: 'PUT',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'text/markdown' },
      body: text,
    }).catch(() => undefined);
    if (result?.ok) return;
  }
  return 'obsidian://new?' + new URLSearchParams({ file: name, content: text, overwrite: 'true' });
}

const choices = z.array(z.string());
const ids = z.array(z.string().min(1)).min(1);
const instruction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ankiOptions') }),
  z.object({ action: z.literal('anki'), deck: z.string().min(1), noteType: z.string().min(1), ids }),
  z.object({ action: z.literal('obsidian'), ids }),
]);

export async function integrate(db: Store, input: unknown, config: Settings) {
  const request = instruction.parse(input);
  if (request.action === 'ankiOptions') {
    return {
      decks: choices.parse(await anki(config, 'deckNames')),
      noteTypes: choices.parse(await anki(config, 'modelNames')),
    };
  }
  const all = db.publicRows();
  const selected = new Set(request.ids);
  const byId = new Map(all.map((row) => [row.id, row]));
  const rows = [...selected].map((id) => {
    const row = byId.get(id);
    if (!row) throw new Error('Sync these annotations first.');
    return row;
  });
  if (request.action === 'obsidian') {
    const urls = new Set(rows.map((row) => row.url));
    const uris: string[] = [];
    for (const url of urls) {
      const uri = await obsidian(
        rows.filter((row) => row.url === url),
        config,
      );
      if (uri) uris.push(uri);
    }
    return { count: urls.size - uris.length, uris };
  }
  const fields = choices.parse(await anki(config, 'modelFieldNames', { modelName: request.noteType }));
  const [front, back] = fields;
  if (!front || !back) throw new Error('Choose an Anki model with at least two fields.');
  const notes = rows.map((row) => {
    const raw = row.anchor?.quote.exact || row.title;
    const question = escapeHTML(raw);
    const source = /^https?:\/\//i.test(row.url)
      ? '<a href="' + escapeHTML(row.url) + '">' + escapeHTML(row.title || row.url) + '</a>'
      : escapeHTML(row.title);
    return {
      deckName: request.deck,
      modelName: request.noteType,
      fields: {
        [front]: /cloze/i.test(request.noteType) ? '{{c1::' + question + '}}' : question,
        [back]: escapeHTML(row.note) + '<br>' + source,
      },
      tags: row.tags.map((tag) => tag.replace(/\s+/g, '_')),
      options: { allowDuplicate: false },
    };
  });
  const result = z.array(z.number().nullable()).parse(await anki(config, 'addNotes', { notes }));
  const count = result.filter((id) => id !== null).length;
  if (count !== notes.length)
    throw new Error(
      'Anki saved ' + count + ' of ' + notes.length + '. Check duplicates and required fields.',
    );
  return { count };
}
