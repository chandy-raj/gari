// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from './fixture';
test('V2 browser owns the panel and no sidebar frame is inserted into the article', async ({
  extension,
  article,
}) => {
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  const state = async () =>
    worker.evaluate(async () => {
      const api = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome;
      return (await api.runtime.getContexts({}))
        .filter((c) => c.documentUrl?.includes('/sidebar.html'))
        .map((c) => c.contextType);
    });
  await article.locator('p').first().selectText();
  await expect.poll(state).toEqual([]);
  await article.getByRole('button', { name: 'Highlight + Sticky Note', exact: true }).click();
  await expect.poll(state).toContain('SIDE_PANEL');
  await expect(article.locator('iframe[title="Page annotations"]')).toHaveCount(0);
});
