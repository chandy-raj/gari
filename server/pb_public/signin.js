// SPDX-License-Identifier: AGPL-3.0-or-later
const link = location.href;
const result = document.querySelector('output');
document.querySelector('button').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(link);
    result.textContent = 'Copied';
  } catch { result.textContent = 'Copy the link from the email.'; }
});
window.addEventListener('load', () => history.replaceState(null, '', location.pathname));
