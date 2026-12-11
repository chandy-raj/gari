// SPDX-License-Identifier: AGPL-3.0-or-later
// Keep this test small enough for the selection strip. It performs no lookup.
export function singleWord(text: string) {
  if (typeof text !== 'string' || text.length > 300) return '';
  const normalized = text
    .normalize('NFC')
    .trim()
    .replace(/^[\p{Pi}\p{Ps}“‘"'«¿¡]+|[\p{Pf}\p{Pe}”’"'»!?.,;:…。！？]+$/gu, '')
    .replaceAll('’', "'")
    .toLowerCase();
  return normalized.length <= 100 && /^\p{L}[\p{L}\p{M}]*(?:[-'‐‑]\p{L}[\p{L}\p{M}]*)*$/u.test(normalized)
    ? normalized
    : '';
}
