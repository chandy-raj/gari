// SPDX-License-Identifier: AGPL-3.0-or-later
// A Kindle clipping records wall time, usually with no time zone. Keep the same
// calendar fields on every device. Never let Date.parse invent a year or locale.
export function digits(value: string) {
  return value.normalize('NFKC').replace(/[٠-٩۰-۹०-९০-৯೦-೯]/gu, (c) => {
    const code = c.charCodeAt(0);
    return String(code - [0xce6, 0x9e6, 0x966, 0x6f0, 0x660].find((zero) => code >= zero)!);
  });
}
let months: Map<string, number> | undefined;
function monthWords() {
  if (months) return months;
  months = new Map();
  for (const locale of [
    'en',
    'es',
    'fr',
    'de',
    'pt',
    'it',
    'nl',
    'sv',
    'pl',
    'tr',
    'ru',
    'uk',
    'ar',
    'hi',
    'kn',
  ]) {
    for (const month of ['long', 'short'] as const) {
      const fmt = new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        month,
        day: 'numeric',
      });
      for (let i = 0; i < 12; i++) {
        const word = fmt
          .formatToParts(Date.UTC(2024, i, 1))
          .find((p) => p.type === 'month')
          ?.value.toLowerCase()
          .replace(/\.$/, '');
        if (word) months.set(word, months.has(word) && months.get(word) !== i + 1 ? 0 : i + 1);
      }
    }
  }
  return months;
}
export function clippingDate(value: string) {
  const raw = digits(value).toLowerCase();
  const clock = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const text = raw.replace(/\d{1,2}:\d{2}(?::\d{2})?/, ' ');
  let year: number,
    month = 0,
    day: number;
  const iso = text.match(/\b(\d{4})[-/.年년]\s*(\d{1,2})[-/.月월]\s*(\d{1,2})(?!\d)/);
  const local = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (local) {
    year = Number(local[3]);
    const a = Number(local[1]);
    const b = Number(local[2]);
    if (a <= 12 && b <= 12 && a !== b) return;
    day = Math.max(a, b);
    month = Math.min(a, b);
  } else {
    const numbers = text.match(/\d+/g);
    if (numbers?.length !== 2) return;
    year = Number(numbers.find((n) => n.length === 4));
    day = Number(numbers.find((n) => n.length <= 2));
    for (const word of text.match(/[\p{L}\p{M}]+/gu) ?? []) {
      const m = monthWords().get(word);
      if (m) {
        month = m;
        break;
      }
    }
  }
  let hour = Number(clock?.[1] ?? 0);
  const min = Number(clock?.[2] ?? 0),
    sec = Number(clock?.[3] ?? 0);
  const pm = /午後|下午|오후|\bp\.?\s?m\b/.test(raw);
  if (clock && (pm || /午前|上午|오전|\d\s*a\.?\s?m\b/.test(raw))) {
    if (!hour || hour > 12) return;
    hour = (hour % 12) + (pm ? 12 : 0);
  }
  const result = new Date(Date.UTC(year, month - 1, day, hour, min, sec));
  if (
    year < 1000 ||
    result.getUTCFullYear() !== year ||
    result.getUTCMonth() !== month - 1 ||
    result.getUTCDate() !== day ||
    hour > 23 ||
    min > 59 ||
    sec > 59
  )
    return;
  return result.toISOString();
}
