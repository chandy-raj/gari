// SPDX-License-Identifier: AGPL-3.0-or-later
// A pen drawing. Each barb curves from the central shaft to its own point on the vane.
export function feather() {
  const sin = Math.sin,
    pi = Math.PI;
  function point(t, offset = 0) {
    const x = 37 + 454 * t - 39 * sin(pi * t),
      y = 455 - 416 * t - 31 * sin(pi * t);
    return (x + offset * 0.69).toFixed(1) + ' ' + (y + offset * 0.72).toFixed(1);
  }
  let paths = '';
  for (const side of [-1, 1]) {
    const gaps =
      side === -1 ? [0.24, 0.34, 0.51, 0.535, 0.677, 0.808] : [0.29, 0.43, 0.458, 0.611, 0.765, 0.817];
    for (let i = 0; i < 216; i++) {
      const t = 0.146 + i / 253;
      const s = (t - 0.146) / 0.854;
      const width = (side < 0 ? 98 : 77) * Math.pow(sin(pi * s), 0.73) * (1.2 - 0.43 * s);
      const notch = gaps.reduce((d, gap) => Math.min(d, Math.abs(t - gap)), 1);
      const rough =
        1 +
        0.022 * sin(i * 1.7) +
        0.026 * sin(i * 0.31) +
        0.01 * sin(i * 4.7) -
        Math.max(0, 0.25 - notch * 21);
      const tip = Math.min(0.999, t + (1 - t) * (0.09 + 0.26 * Math.pow(s, 0.45)));
      const w = width * side * rough;
      const start = point(t, side * 2),
        end = point(tip, w);
      const a = point(t + (tip - t) * 0.13, w * 0.42),
        b = point(t + (tip - t) * 0.72, w * 0.78);
      paths +=
        '<path opacity="' +
        (0.54 + 0.22 * sin(i * 0.34) + 0.09 * sin(i * 3)).toFixed(2) +
        '" d="M' +
        start +
        ' C' +
        a +
        ' ' +
        b +
        ' ' +
        end +
        '"/>';
    }
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 528 490" fill="none" stroke="#EDEBE7" stroke-linecap="round">' +
    '<g stroke-width="1.1">' +
    paths +
    '</g>' +
    '<path stroke-width="2.4" d="M' +
    Array.from({ length: 70 }, (_, i) => point(i / 69)).join(' L') +
    '"/>' +
    '</svg>'
  );
}
