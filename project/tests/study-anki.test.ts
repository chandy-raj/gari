// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it, vi } from 'vitest';
import { ankiClient, prepareNotes, sourceUrl, cloze, type CardDraft } from '../lib/study-anki';
import type { MemoryImage } from '../lib/memory-data';
const card: CardDraft = {
  front: 'café',
  back: 'meaning',
  includeSource: false,
  includeImage: false,
  url: 'https://person:secret@example.org/source?token=hidden#private',
};
const image: MemoryImage = {
  kind: 'openverse',
  license: 'CC0',
  source: 'https://image.example.org/credit',
  title: 'Cup',
  creator: 'Studio',
  data: 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4TBcAAAAvn8AnAAdQjypUpv8BAEX6/58i+p/6AQA=',
};
const reply = (result: unknown) => Response.json({ result, error: null });
const prepare = () => prepareNotes([card], 'Deck', 'Basic');
it('rejects unsafe fields and omitted or invalid image consent before connecting', async () => {
  for (const bad of [' ', ' raw', 'constructor', '<script>', 'bad\nname', 'x'.repeat(201)]) {
    await expect(prepareNotes([card], bad, 'Basic')).rejects.toThrow(/deck/);
  }
  await expect(prepareNotes([card], 'Deck', '__proto__')).rejects.toThrow(/note type/);
  await expect(prepareNotes([{ ...card, front: '  ' }], 'Deck', 'Cloze')).rejects.toThrow(/front/);
  await expect(prepareNotes([{ ...card, front: '{{c1::tea}}' }], 'Deck', 'Basic')).rejects.toThrow(/Cloze/);
  await expect(prepareNotes([{ ...card, includeImage: true }], 'Deck', 'Basic')).rejects.toThrow(
    /unsupported/,
  );
  expect(sourceUrl()).toBe('');
  expect(sourceUrl('javascript:evil')).toBe('');
  expect(cloze('tea', 'Cloze')).toBe('{{c1::tea}}');
  expect(cloze('{{c2::leaf}}', 'Cloze')).toBe('{{c2::leaf}}');
});
it('rechecks access before each operation and blocks writes when a vault locks between requests', async () => {
  const send = vi.fn(async () => reply(['Front', 'Back']));
  const client = ankiClient(send, async () => false);
  await expect(client.connect()).rejects.toThrow(/Unlock/);
  await expect(client.create('bad ')).rejects.toThrow(/deck name/);
  await expect(client.send(await prepare())).rejects.toThrow(/Unlock/);
  expect(send).not.toHaveBeenCalled();
  const expires = ankiClient(send, async () => send.mock.calls.length === 0);
  await expect(expires.send(await prepare())).rejects.toThrow(/Unlock/);
  expect(send).toHaveBeenCalledTimes(1);
});
it('rejects invalid responses and redacts offline errors', async () => {
  for (const response of [
    () => Promise.reject(Error('offline SECRET')),
    async () => new Response('SECRET', { status: 403 }),
    async () => new Response('malformed'),
    async () => new Response('', { headers: { 'content-length': '1048577' } }),
    async () => new Response(' '.repeat(1048577)),
    async () => Response.json(null),
    async () => Response.json({ error: 'SECRET', result: [] }),
    async () => Response.json({ error: null }),
    async () => reply({}),
    async () => reply([]),
    async () => reply([null]),
    async () => reply(['prototype']),
  ]) {
    await expect(ankiClient(response).connect()).rejects.toThrow(
      /^Open Anki with AnkiConnect, then retry\.$/,
    );
  }
});
it('prevents duplicate creation without searching for user text, reuses model names, and sends only opted-in fields', async () => {
  const notes = await prepareNotes(
    [
      { ...card, memory: image },
      { ...card, front: 'cafe\u0301' },
      { ...card, front: 'two', includeSource: true, includeImage: true, memory: image },
      { ...card, front: 'last' },
    ],
    'Deck',
    'Basic',
  );
  expect(notes).toHaveLength(3);
  expect(JSON.stringify(notes)).not.toMatch(/secret|person|token|hidden|private/);
  expect(notes[0]!.back).toBe('meaning');
  expect(notes[0]!.picture).toBeUndefined();
  expect(notes[1]!.back).toContain('https://example.org/source');
  expect(notes[1]!.back).toContain('Cup · Studio · CC0 · https://image.example.org/credit');
  const actions: string[] = [],
    writes: Record<string, unknown>[] = [],
    searches: string[] = [];
  const client = ankiClient(async (_, init) => {
    const { action, params } = JSON.parse(String(init!.body));
    actions.push(action);
    if (action === 'findNotes') {
      searches.push(params.query);
      return reply(searches.length === 1 ? [42] : []);
    }
    if (action === 'addNote') writes.push(params.note);
    return reply(
      (
        { deckNames: ['Deck'], modelNames: ['Basic'], modelFieldNames: ['Front', 'Back'] } as Record<
          string,
          unknown
        >
      )[action] ?? 7,
    );
  });
  expect(await client.connect()).toEqual({ decks: ['Deck'], types: ['Basic'] });
  await client.create('Deck');
  expect(await client.send(notes)).toEqual({ added: 2, existing: 1 });
  expect(actions.filter((action) => action === 'modelFieldNames')).toHaveLength(1);
  expect(searches).toEqual(notes.map((note) => 'tag:' + note.tag));
  expect(writes[0]?.picture).toEqual([
    { filename: notes[1]!.tag + '.webp', fields: ['Front'], data: image.data.split(',')[1] },
  ]);
  expect(writes[1]).not.toHaveProperty('picture');
});
it('stops on mismatched field names, invalid lookup IDs and invalid commit acknowledgements', async () => {
  await expect(ankiClient(async () => reply('7')).create('Deck')).rejects.toThrow(/retry/);
  for (const results of [
    [['Front']],
    [['Front', 'Front']],
    [['Front', 'Back'], {}],
    [['Front', 'Back'], [1.5]],
    [['Front', 'Back'], [], null],
  ]) {
    await expect(ankiClient(async () => reply(results.shift())).send(await prepare())).rejects.toThrow(
      /two fields|retry/,
    );
  }
});
it('requests local access without a key and never sends a card while testing a connection', async () => {
  const operations: string[] = [];
  const client = ankiClient(
    async (url, init) => {
      expect(url).toBe('http://127.0.0.1:8765/');
      expect(init?.redirect).toBe('error');
      expect(init?.credentials).toBe('omit');
      const data = JSON.parse(String(init?.body));
      operations.push(data.action);
      if (data.action === 'requestPermission') {
        expect(data).not.toHaveProperty('key');
        return reply({ permission: 'granted', requireApikey: true });
      }
      expect(data.key).toBe('test-key');
      expect(data.params).toEqual({});
      return reply(data.action === 'deckNames' ? ['Field notes'] : ['Basic']);
    },
    async () => true,
    async () => 'test-key',
  );
  await client.requestAccess();
  expect(await client.connect()).toEqual({ decks: ['Field notes'], types: ['Basic'] });
  expect(operations).toEqual(['requestPermission', 'deckNames', 'modelNames']);
});
it('handles missing access, API-key protection and redacts raw AnkiConnect errors', async () => {
  await expect(ankiClient(async () => reply({ permission: 'denied' })).requestAccess()).rejects.toThrow(
    /Allow this extension/,
  );
  await expect(
    ankiClient(async () => reply({ permission: 'granted', requireApikey: true })).requestAccess(),
  ).rejects.toThrow(/Enter your AnkiConnect/);
  await expect(
    ankiClient(async () => Response.json({ error: 'wrong api key SECRET', result: null })).connect(),
  ).rejects.toThrow(/^Check the AnkiConnect key in Settings → Integrations\.$/);
});

it('a sticker is opt-in on Anki cards and its filename stays private',async()=>{
  const memory:MemoryImage={...image,kind:'sticker',license:'Personal',creator:'You',title:'private filename',source:''};
  const draft={...card,memory};
  const [plain]=await prepareNotes([draft],'Study','Basic');
  expect(plain!.picture).toBeUndefined();
  const [withImage]=await prepareNotes([{...draft,includeImage:true}],'Study','Basic');
  expect(withImage!.picture).toBe(image.data.split(',')[1]);
  expect(withImage!.back).toBe(card.back);
  expect(JSON.stringify(withImage)).not.toContain(memory.title);
});
