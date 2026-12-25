import { expect, test } from '../support/test';
import { AdminApi, uniqueName } from '../support/api';

test('a guest can revisit the menu and recipe offline after they become stale', async ({
  page,
  context,
  request,
}) => {
  const cocktailName = uniqueName('Americano');
  const api = new AdminApi(request);
  const cocktail = await api.createCocktail(cocktailName, 'cl');
  const menuName = uniqueName('Offline');
  const menu = await api.createPublicMenu(menuName, [cocktail.id]);
  const menuData = `/api/public/menus/${menu.slug}`;
  const recipeData = `/api/public/cocktails/${cocktail.id}`;

  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(cocktailName)).toBeVisible();

  // The service worker takes control, then keeps the menu data the page loaded before it existed
  await page.evaluate(() => navigator.serviceWorker.ready);
  const waitForCache = (path: string) =>
    expect
      .poll(() => page.evaluate(async (url) => (await caches.match(url)) !== undefined, path))
      .toBe(true);
  await waitForCache(menuData);
  const recipe = page.getByRole('link', { name: cocktailName });
  await recipe.click();
  const heading = page.getByRole('heading', { level: 1, name: cocktailName });
  await expect(heading).toBeVisible();
  await waitForCache(recipeData);
  await waitForCache('/api/public/units');

  await context.setOffline(true);
  await page.clock.setFixedTime(Date.now() + 6 * 60_000);
  const menuResponse = page.waitForResponse(menuData);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  expect((await menuResponse).status()).toBe(200);
  await expect(recipe).toBeVisible();
  const recipeResponse = page.waitForResponse(recipeData);
  await recipe.click();
  expect((await recipeResponse).status()).toBe(200);
  await expect(heading).toBeVisible();

  // The quantities of a round are computed on the page, in every unit
  await page.getByRole('spinbutton', { name: 'Number of glasses' }).fill('4');
  await page.getByRole('button', { name: '4 cl' }).click();
  await page.getByRole('button', { name: '40 ml' }).click();
  await expect(page.getByRole('term')).toHaveText('40 ml');

  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await expect(recipe).toBeVisible();
  await page.reload();
  await expect(page.getByText(cocktailName)).toBeVisible();
});
