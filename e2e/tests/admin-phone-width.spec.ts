import { expect, test, type Page } from '@playwright/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';

test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 812 } });

/** True when the page is no wider than the screen: nothing to scroll sideways. */
async function fitsTheScreen(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
}

test('the admin pages fit a 375 px phone, the menu editor with its rows included', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const cocktail = await api.createCocktail(uniqueName('Grand voyageur du bout du monde'));
  const menu = await api.createPublicMenu(uniqueName('Winter menu'), [cocktail.id], 'Signatures');

  await page.goto('/admin/cocktails');
  await expect(page.getByRole('heading', { level: 1, name: 'Cocktails' })).toBeVisible();
  expect(await fitsTheScreen(page)).toBe(true);

  await page.goto(`/admin/menus/${menu.id}`);
  await expect(page.getByRole('button', { name: /^Remove .* from the menu$/ })).toBeVisible();
  expect(await fitsTheScreen(page)).toBe(true);
});
