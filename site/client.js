// SPDX-License-Identifier: AGPL-3.0-or-later
// This small script runs before the stylesheet so a saved theme is applied on first paint.
(() => {
  const root = document.documentElement;
  root.classList.add('js');
  const key = 'gari.site.theme';
  const options = ['dark', 'light', 'system'];
  try {
    const saved = localStorage.getItem(key);
    if (options.includes(saved)) root.dataset.scheme = saved;
  } catch {
    /* Private windows may disable storage. */
  }
  document.addEventListener('DOMContentLoaded', () => {
    const theme = document.querySelector('.scheme');
    const current = root.dataset.scheme || 'dark';
    theme.querySelector('input[value="' + current + '"]').checked = true;
    theme.addEventListener('change', (event) => {
      if (!options.includes(event.target.value)) return;
      root.dataset.scheme = event.target.value;
      try {
        localStorage.setItem(key, event.target.value);
      } catch {
        /* Session only. */
      }
    });
    const button = document.querySelector('[data-install]');
    if (!button) return;
    const ua = navigator.userAgent;
    const browser = [
      [/Edg(e|A|iOS)?\//, 'Edge'],
      [/(OPR|Opera)\//, 'Opera'],
      [/(Firefox|FxiOS)\//, 'Firefox'],
      [/(Chrome|Chromium|CriOS)\//, 'Chrome'],
      [/Safari\//, 'Safari'],
    ].find(([pattern]) => pattern.test(ua))?.[1];
    if (browser) {
      const choice = document.querySelector('[data-browser="' + browser + '"]');
      button.textContent = choice.hasAttribute('data-store') ? 'Install for ' + browser : browser + ' setup';
      button.href = choice.href;
    }
  });
})();
