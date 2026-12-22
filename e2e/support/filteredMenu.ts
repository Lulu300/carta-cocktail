import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { AdminApi, uniqueName } from './api';
import { type Labels } from './labels';

/** Opens a new menu, filters it and scrolls to a recipe: the state a guest expects to find back. */
export async function openFilteredMenu(page: Page, request: APIRequestContext, labels: Labels) {
  const dessertName = uniqueName('Crème Brûlée Martini');
  const classicName = uniqueName('Mojito');
  const menuName = uniqueName('Search');
  const api = new AdminApi(request);
  const dessert = await api.createCocktail(dessertName);
  const classic = await api.createCocktail(classicName);
  // Keep the filtered list tall enough to scroll in both the grid and the phone list.
  const matches = [];
  for (let i = 0; i < 6; i++) {
    matches.push(await api.createCocktail(uniqueName('Crème Brûlée Sour')));
  }
  const menu = await api.createPublicMenu(menuName, [
    classic.id,
    ...matches.map(({ id }) => id),
    dessert.id,
  ]);
  const path = `/menu/${menu.slug}`;
  await page.goto(path);
  const search = page.getByRole('searchbox', { name: labels.search });
  const result = page.getByRole('link', { name: dessertName });
  const excluded = page.getByRole('link', { name: classicName });
  const count = page.getByText(labels.results(7), { exact: true });
  await expect(result).toBeVisible();
  await expect(excluded).toBeVisible();

  await search.fill('creme brulee');
  await expect(count).toBeVisible();
  await expect(excluded).toBeHidden();
  await expect(page).toHaveURL(path);
  await page.evaluate(() => document.fonts.ready);
  await result.evaluate((link) => link.scrollIntoView({ block: 'center' }));
  const position = () => page.evaluate(() => Math.round(window.scrollY));
  const saved = await position();
  expect(saved).toBeGreaterThan(0);

  const recipe = page.getByRole('heading', { level: 1, name: dessertName });
  const openRecipe = async () => {
    await result.click();
    await expect(page).toHaveURL(`${path}/cocktail/${dessert.id}`);
    await expect(recipe).toBeVisible();
  };
  const expectRestored = async () => {
    await expect(page).toHaveURL(path);
    await expect(search).toHaveValue('creme brulee');
    await expect(count).toBeInViewport();
    await expect(excluded).toBeHidden();
    await expect.poll(position).toBe(saved);
    await expect(result).toBeInViewport();
  };
  const back = page.getByRole('link', { name: labels.backToMenu(menuName) });
  const classicHeading = page.getByRole('heading', { level: 1, name: classicName });
  return {
    path,
    menuData: `/api/public/menus/${menu.slug}`,
    recipeData: `/api/public/cocktails/${dessert.id}`,
    recipe,
    search,
    result,
    excluded,
    count,
    back,
    classicHeading,
    openRecipe,
    expectRestored,
  };
}
