// SPDX-License-Identifier: AGPL-3.0-or-later
import { browser } from 'wxt/browser';

export default defineContentScript({
  matches: ['https://*/signin.html', 'http://localhost/signin.html', 'http://127.0.0.1/signin.html'],
  runAt: 'document_start',
  main() {
    if (!/^#gari-login=[a-zA-Z0-9]+\.\d{8}$/.test(location.hash)) return;
    // The requesting extension page verifies the sender URL and challenge ID.
    // No credentials enter page script or window messages.
    const link = location.href;
    const port = browser.runtime.connect({name:'gari-email'});
    port.onDisconnect.addListener(() => { void browser.runtime.lastError; });
    port.onMessage.addListener(message => {
      if (message === 'confirm') port.postMessage(link);
    });
  },
});
