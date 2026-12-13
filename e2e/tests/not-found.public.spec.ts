import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';

test('an unknown address shows the 404 page, with a way back home', async ({ page }) => {
  await page.goto('/no/such/page');

  await expect(page.getByRole('alert').filter({ hasText: 'Page not found' })).toBeVisible();
  // The address is kept: nginx serves the app, which decides what to show
  await expect(page).toHaveURL(/\/no\/such\/page$/);

  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('an unknown menu says so', async ({ page }) => {
  await page.goto('/menu/no-such-menu-e2e');

  await expect(page.getByRole('alert').filter({ hasText: 'Menu not found' })).toBeVisible();
});

test('a guest revisiting a withdrawn menu and recipe sees the 404s and can go back', async ({
  page,
  request,
  browser,
}) => {
  const api = new AdminApi(request);
  const cocktailName = uniqueName('Paloma');
  const menuName = uniqueName('Summer');
  const cocktail = await api.createCocktail(cocktailName);
  const menu = await api.createPublicMenu(menuName, [cocktail.id]);
  const menuPath = `/menu/${menu.slug}`;
  const alert = page.getByRole('main').getByRole('alert');

  await page.goto(menuPath);
  await page.getByRole('link', { name: cocktailName }).click();
  await expect(page.getByRole('heading', { level: 1, name: cocktailName })).toBeVisible();

  await api.unpublishMenu(menu.id);
  // Age the guest's data without firing the inactive query's garbage collection timer.
  await page.clock.setFixedTime(Date.now() + 6 * 60_000);
  const menuResponse = page.waitForResponse(`/api/public/menus/${menu.slug}`);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  expect((await menuResponse).status()).toBe(404);
  await expect(alert).toHaveText('Menu not found');
  await expect(page).toHaveTitle(/^Menu not found · /);
  await expect(page.getByText(cocktailName)).toHaveCount(0);

  const recipeResponse = page.waitForResponse(`/api/public/cocktails/${cocktail.id}`);
  await page.goForward();
  expect((await recipeResponse).status()).toBe(404);
  await expect(alert).toHaveText('Cocktail not found');
  await expect(page).toHaveTitle(/^Cocktail not found · /);
  await expect(page.getByText(cocktailName)).toHaveCount(0);

  await page.getByRole('link', { name: 'Back to menu' }).click();
  await expect(page).toHaveURL(menuPath);
  await expect(alert).toHaveText('Menu not found');
  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page).toHaveURL('/');

  const admin = await browser.newContext({ storageState: ADMIN_STATE_FILE });
  const preview = await admin.newPage();
  await preview.goto(menuPath);
  await expect(preview.getByRole('main').getByRole('status')).toContainText(
    'Preview: this menu is not published',
  );
  await expect(preview.getByText(cocktailName)).toBeVisible();
  await admin.close();
});
