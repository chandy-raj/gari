// SPDX-License-Identifier: AGPL-3.0-or-later
import { isReaction, reactionNames } from './marks';
import { colors, pageUrl, type Annotation } from './model';

export type Parsed = { rows: Annotation[]; issues: string[] };
export type Draft = Partial<Annotation> & { quote?: string };
export function splitTags(raw = '') {
  const parts =
    raw.includes(',') || raw.includes(';') ? raw.split(/[,;]/) : (raw.match(/"[^"]+"|\S+/g) ?? []);
  return [...new Set(parts.map((part) => part.trim().replace(/^"|"$/g, '')).filter(Boolean))];
}

export function date(value?: string) {
  if (!value) return undefined;
  const parsed = /^\d{10}$/.test(value) ? Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

// Deterministic import keys. A collision is treated as a conflict, never an overwrite.
function id(parts: unknown[]) {
  const text = JSON.stringify(parts);
  let left = 2166136261;
  let right = 1779033703;
  for (let i = 0; i < text.length; i++) {
    left = Math.imul(left ^ text.charCodeAt(i), 16777619);
    right = Math.imul(right ^ text.charCodeAt(i), 3432918353);
  }
  return 'import-' + (left >>> 0).toString(16).padStart(8, '0') + (right >>> 0).toString(16).padStart(8, '0');
}

export function makeRow(draft: Draft): Annotation {
  const { quote, ...row } = draft;
  const url = pageUrl(row.url ?? '');
  const title = row.title || new URL(url).hostname;
  const note = row.note ?? '';
  const anchor =
    row.anchor ??
    (quote
      ? {
          quote: { type: 'TextQuoteSelector' as const, exact: quote, prefix: '', suffix: '' },
          position: { type: 'TextPositionSelector' as const, start: 0, end: quote.length },
        }
      : undefined);
  return {
    ...row,
    url,
    title,
    note,
    anchor,
    tags: row.tags ?? [],
    color: row.color ?? 'ochre',
    created: row.created ?? new Date().toISOString(),
    id:
      row.id ??
      id([
        row.source,
        url,
        title,
        row.author,
        row.location,
        anchor?.quote.exact,
        note,
        row.collection,
        row.parentId,
      ]),
  };
}

export const clean = (value: string) => value.trim().replace(/^\uFEFF/, '');
export const textOf = (el?: Element | null) => clean(el?.textContent ?? '');
export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const safeUrl = (raw: string) => {
  try {
    return pageUrl(raw);
  } catch {
    return '';
  }
};

export function validateBackup(raw: unknown): Annotation {
  const row = raw as Annotation;
  const strings = (input: unknown) => Array.isArray(input) && input.every((v) => typeof v === 'string');
  if (
    !row ||
    typeof row.id !== 'string' ||
    !row.id ||
    typeof row.url !== 'string' ||
    !safeUrl(row.url) ||
    typeof row.title !== 'string' ||
    typeof row.note !== 'string' ||
    !strings(row.tags) ||
    !colors.includes(row.color) ||
    typeof row.created !== 'string' ||
    !date(row.created) ||
    (row.collections !== undefined && !strings(row.collections))
  )
    throw new Error('Invalid annotation');
  const optionalText = [
    row.collection,
    row.author,
    row.source,
    row.description,
    row.snapshot,
    row.location,
    row.parentId,
    row.book,
    row.image,
    row.cover,
    row.kindleUrl,
  ];
  if (optionalText.some((field) => field != null && typeof field !== 'string'))
    throw new Error('Invalid metadata');
  if (row.kindleUrl && !row.kindleUrl.startsWith('kindle://')) throw new Error('Invalid Kindle link');
  if (row.image && !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(row.image))
    throw new Error('Invalid image');
  if (row.anchor) {
    const { quote, position, path } = row.anchor;
    if (
      !quote ||
      typeof quote.exact !== 'string' ||
      !quote.exact ||
      typeof quote.prefix !== 'string' ||
      typeof quote.suffix !== 'string' ||
      !Number.isSafeInteger(position?.start) ||
      !Number.isSafeInteger(position?.end) ||
      (path && (typeof path.value !== 'string' || !Number.isSafeInteger(path.offset)))
    )
      throw new Error('Invalid anchor');
  }
  if (row.reactions !== undefined) {
    if (!Array.isArray(row.reactions) || !row.reactions.every(isReaction))
      throw new Error('Invalid reactions');
    return { ...row, reactions: reactionNames(row) };
  }
  return row;
}
export function collect(out: Parsed, index: number, build: () => Annotation[]) {
  try {
    out.rows.push(...build());
  } catch (error) {
    out.issues.push('Record ' + index + ' · ' + errorMessage(error));
  }
}
