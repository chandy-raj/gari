// SPDX-License-Identifier: AGPL-3.0-or-later
export interface MemoryImage {
  kind: 'icon' | 'openverse' | 'sticker';
  title: string;
  creator: string;
  license: 'ISC' | 'CC0' | 'Public domain' | 'Personal' | 'AGPL-3.0-or-later';
  source: string;
  data: string;
}
export function safeSource(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 1500 || /[\s\\]/.test(raw)) return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.search &&
      !u.hash &&
      /^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/i.test(u.hostname) &&
      !/\.(?:localhost|local|lan|internal|home|arpa)$/i.test(u.hostname)
    );
  } catch {
    return false;
  }
}
export function creditText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 160 &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cf}<>]/u.test(value)
  );
}

// Only accept a single, small WebP produced by our canvas. Check the RIFF
// lengths and canvas dimensions before passing even imported data to an img.
function smallWebP(data: string) {
  const prefix = 'data:image/webp;base64,';
  if (typeof data !== 'string' || data.length > 150_000 || !data.startsWith(prefix)) return false;
  try {
    const bytes = atob(data.slice(prefix.length));
    if (bytes.length < 30 || bytes.slice(0, 4) !== 'RIFF' || bytes.slice(8, 12) !== 'WEBP') return false;
    function le(start: number, n: number) {
      let v = 0;
      for (let i = 0; i < n; i++) v += bytes.charCodeAt(start + i) * 256 ** i;
      return v;
    }
    if (le(4, 4) + 8 !== bytes.length || le(16, 4) + 20 > bytes.length) return false;
    // Chromium writes a VP8X canvas header and the built-in sRGB profile
    // before its VP8 frame. Disallow animation, metadata and extra frames.
    let frame = false;
    for (let i = 12; i < bytes.length;) {
      const type = bytes.slice(i, i + 4);
      const length = le(i + 4, 4);
      const start = i + 8;
      const end = start + length + (length % 2);
      if (frame || !length || end > bytes.length) return false;
      if (type === 'VP8X') {
        if (
          i !== 12 ||
          length !== 10 ||
          (le(start, 4) & ~0x30) !== 0 ||
          le(start + 4, 3) !== 159 ||
          le(start + 7, 3) !== 159
        )
          return false;
      } else if (type === 'VP8 ') {
        if (
          length < 10 ||
          le(start + 3, 3) !== 0x2a019d ||
          le(start + 6, 2) !== 160 ||
          le(start + 8, 2) !== 160
        )
          return false;
        frame = true;
      } else if (type === 'VP8L') {
        if (
          length < 5 ||
          le(start, 1) !== 47 ||
          (le(start + 1, 2) & 0x3fff) !== 159 ||
          ((le(start + 2, 3) >> 6) & 0x3fff) !== 159
        )
          return false;
        frame = true;
      } else if (!['ICCP', 'ALPH'].includes(type) || bytes.slice(12, 16) !== 'VP8X') return false;
      i = end;
    }
    return frame;
  } catch {
    return false;
  }
}
export function validMemory(raw: unknown): raw is MemoryImage {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).length !== 6) return false;
  const m = raw as MemoryImage;
  if (!creditText(m.title) || !creditText(m.creator) || !smallWebP(m.data))
    return false;
  if (m.kind === 'sticker')
    return m.source === '' && ((m.creator === 'You' && m.license === 'Personal') ||
      (m.creator === 'Gari' && m.license === 'AGPL-3.0-or-later'));
  if (!safeSource(m.source)) return false;
  if (m.kind === 'icon')
    return (
      m.creator === 'Lucide contributors' &&
      m.license === 'ISC' &&
      /^https:\/\/lucide\.dev\/icons\/[a-z-]+$/.test(m.source)
    );
  return m.kind === 'openverse' && (m.license === 'CC0' || m.license === 'Public domain');
}
