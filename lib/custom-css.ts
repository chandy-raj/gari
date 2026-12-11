// SPDX-License-Identifier: AGPL-3.0-or-later
// This is deliberately a small grammar. Never pass the original input to a CSS parser.
const selectors = new Set([
  'article',
  'blockquote',
  '.snapshot',
  '.note',
  '.source',
  'mark',
  'aside blockquote',
  'article blockquote',
]);
const bounds: Record<string, [number, number, string]> = {
  'font-size': [14, 32, 'px'],
  'line-height': [1.3, 2.5, ''],
  'letter-spacing': [0, 3, 'px'],
  'word-spacing': [0, 8, 'px'],
  padding: [0, 32, 'px'],
  'margin-bottom': [0, 32, 'px'],
  'border-radius': [0, 16, 'px'],
};
function reject(): never {
  throw Error('Unsupported CSS');
}
function declaration(text: string) {
  const parts = /^([a-z-]+)\s*:\s*([0-9]{1,3}(?:\.[0-9]{1,3})?)(px)?$/.exec(text.trim());
  if (!parts) reject();
  const name = parts[1]!,
    number = Number(parts[2]),
    unit = parts[3] || '';
  if (name === 'font-weight') {
    if (unit || number % 100 || number < 400 || number > 800) reject();
  } else {
    if (!Object.hasOwn(bounds, name)) reject();
    const [min, max, expected] = bounds[name]!;
    if (unit !== expected || number < min || number > max) reject();
  }
  return name + ': ' + number + unit + ';';
}
export function safeStyle(raw: string) {
  if (typeof raw !== 'string' || raw.length > 4096 || /[^a-z0-9. \t\r\n{},:;-]/.test(raw)) reject();
  let remaining = raw.trim();
  const rules: string[] = [];
  while (remaining) {
    const parts = /^([^{}]+)\{([^{}]+)\}/.exec(remaining);
    if (!parts || rules.length >= 32) reject();
    const targets = parts[1]!.split(',').map((s) => s.trim());
    if (targets.length > 8 || targets.some((target) => !selectors.has(target))) reject();
    const declarations = parts[2]!.trim().replace(/;$/, '').split(';').map(declaration);
    if (declarations.length > 12) reject();
    rules.push(targets.join(', ') + ' { ' + declarations.join(' ') + ' }');
    remaining = remaining.slice(parts[0].length).trim();
  }
  return rules.join('\n');
}
