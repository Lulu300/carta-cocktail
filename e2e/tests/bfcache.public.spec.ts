import { expect, test } from '../support/test';
import { openFilteredMenu } from '../support/filteredMenu';
import { expectControlled } from '../support/serviceWorker';

// Playwright turns the back/forward cache off, and the headless shell it uses by default has
// none: this file runs in the full Chromium, on the desktop and Pixel 7 profiles.
test.use({
  channel: 'chromium',
  launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] },
});

test('a page the browser kept in memory leads back to the earlier search and position @extra', async ({
  page,
  request,
  labels,
}) => {
  await page.addInitScript(() => {
    addEventListener('pageshow', ({ persisted }) => {
      document.documentElement.dataset.persisted = String(persisted);
    });
  });
  const menu = await openFilteredMenu(page, request, labels);
  // A document left while the service worker takes over, or in the middle of a request, may stay
  // out of the back/forward cache
  await expectControlled(page, menu.menuData);
  await menu.openRecipe();
  await expectControlled(page, menu.recipeData);

  // A second direct visit replaces the document: the recipe goes to the back/forward cache
  await page.goto(menu.path);
  await expect(menu.search).toHaveValue('');
  await menu.search.fill('mojito');
  await expect(page.getByText('1 result', { exact: true })).toBeVisible();
  // page.goBack() waits for a load event that a page restored from memory never fires
  await page.evaluate(() => history.back());

  await expect(menu.recipe).toBeVisible();
  // When the browser loaded the page again instead, the reasons it gives show in the failure
  await expect
    .poll(() =>
      page.evaluate(() => {
        const [navigation] = performance.getEntriesByType('navigation');
        const { notRestoredReasons = null } = navigation as PerformanceNavigationTiming & {
          notRestoredReasons?: unknown;
        };
        return { persisted: document.documentElement.dataset.persisted, notRestoredReasons };
      }),
    )
    .toEqual({ persisted: 'true', notRestoredReasons: null });
  await menu.back.click();
  await menu.expectRestored();
});
