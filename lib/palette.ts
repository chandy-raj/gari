// SPDX-License-Identifier: AGPL-3.0-or-later
// Never migrate persisted color identifiers. Only the display vocabulary changed.
export const palette = { ochre: 'Yellow', moss: 'Green', fjord: 'Blue', clay: 'Pink' } as const;
export function colorName(code: string) {
  return Object.hasOwn(palette, code) ? palette[code as keyof typeof palette] : code;
}
