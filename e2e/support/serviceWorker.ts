import { expect, type Page } from '@playwright/test';

/**
 * Waits until the service worker controls the page and holds its data. The first visit warms the
 * offline cache up: once in control, the worker requests again what the page has loaded so far.
 */
export async function expectControlled(page: Page, data: string): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        async (url) =>
          navigator.serviceWorker.controller !== null && (await caches.match(url)) !== undefined,
        data,
      ),
    )
    .toBe(true);
}
