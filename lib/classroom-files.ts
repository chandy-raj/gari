// SPDX-License-Identifier: AGPL-3.0-or-later
import { pageUrl } from './model';

export const criteria = ['Credible', 'Relevant', 'Current'] as const;
export type Rubric = Record<(typeof criteria)[number], number> & { reason: string };
export type Contribution = { id: string; quote: string; note: string; feedback?: string };
export type Exchange = {
  id: string;
  kind: 'assignment' | 'work' | 'feedback';
  name: string;
  display: string;
  url: string;
  prompt: string;
  annotations: Contribution[];
  rubric?: Rubric;
  sequence: number;
};
type Envelope = { version: 1; id: string; iv: string; payload: string };
function encode(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function decode(input: string) {
  return Uint8Array.from(atob(input.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}
export function newCode() {
  return encode(crypto.getRandomValues(new Uint8Array(16)));
}
function keyFor(code: string) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(code) || encode(decode(code)) !== code)
    throw new Error('Invalid student code.');
  return crypto.subtle.importKey('raw', decode(code), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
// Class files are user-supplied. Never retain or forward additional attributes
// from another producer, even when the envelope authenticates correctly.
function classroomFields(packet: Exchange): Exchange {
  const { id, kind, name, display, url, prompt, sequence } = packet;
  const annotations = packet.annotations.map(({ id, quote, note, feedback }) => {
    const item: Contribution = { id, quote, note };
    if (kind === 'feedback' && typeof feedback === 'string') item.feedback = feedback;
    return item;
  });
  const result: Exchange = { id, kind, name, display, url, prompt, sequence, annotations };
  if (kind !== 'assignment' && packet.rubric) {
    const { Credible, Relevant, Current, reason } = packet.rubric;
    result.rubric = { Credible, Relevant, Current, reason };
  }
  return result;
}
export async function seal(packet: Exchange, code: string): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(classroomFields(packet)));
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(code), plaintext);
  return { version: 1, id: packet.id, iv: encode(iv), payload: encode(new Uint8Array(bytes)) };
}

export async function open(envelope: Envelope, code: string): Promise<Exchange> {
  if (envelope?.version !== 1 || typeof envelope.payload !== 'string' || typeof envelope.iv !== 'string')
    throw new Error('Invalid class file.');
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(envelope.iv) },
    await keyFor(code),
    decode(envelope.payload),
  );
  const packet = JSON.parse(new TextDecoder().decode(raw)) as Exchange;
  const strings = [packet.id, packet.name, packet.display, packet.url, packet.prompt];
  if (
    packet.id !== envelope.id ||
    !strings.every((value) => typeof value === 'string') ||
    !Number.isSafeInteger(packet.sequence) ||
    packet.sequence < 1 ||
    !['assignment', 'work', 'feedback'].includes(packet.kind) ||
    pageUrl(packet.url) !== packet.url ||
    !Array.isArray(packet.annotations) ||
    packet.annotations.some((row) =>
      [row.id, row.quote, row.note, row.feedback ?? ''].some((value) => typeof value !== 'string'),
    )
  ) {
    throw new Error('Invalid assignment.');
  }
  if (
    packet.kind !== 'assignment' &&
    (typeof packet.rubric?.reason !== 'string' ||
      !criteria.every((name) => [1, 2, 3].includes(packet.rubric![name])))
  )
    throw new Error('Invalid rubric.');
  return classroomFields(packet);
}
