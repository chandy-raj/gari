// SPDX-License-Identifier: AGPL-3.0-or-later
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Keep up to four symbols, without splitting a joined emoji, flag or skin tone.
export function trimSymbol(value: string) {
  let result = '';
  let count = 0;
  for (const { segment } of graphemes.segment(value.trim())) {
    if (++count > 4 || result.length + segment.length > 128) break;
    result += segment;
  }
  return result;
}
