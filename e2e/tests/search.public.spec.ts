import { expect, test, type APIRequestContext, type Page } from '../support/test';
import { AdminApi, uniqueName } from '../support/api';
import { type Labels } from '../support/labels';
import { expectFitsScreen } from '../support/layout';

async function openFilteredMenu(page: Page, request: APIRequestContext, labels: Labels) {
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

test('a guest returns to the same filtered menu by link or browser history @matrix', async ({
  page,
  request,
  isMobile,
  labels,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const menu = await openFilteredMenu(page, request, labels);
  await expectFitsScreen(page);
  await menu.openRecipe();
  await expectFitsScreen(page);
  await menu.back.click();
  await menu.expectRestored();

  await menu.openRecipe();
  await page.goBack();
  await menu.expectRestored();

  await menu.search.fill('zzzz');
  await expect(page.getByText(labels.noResults('zzzz'))).toBeVisible();
  await expect(menu.result).toBeHidden();

  // The empty state offers a clear button too: the one of the field has a title
  await page.getByTitle(labels.clearSearch).click();
  await menu.excluded.click();
  await expect(menu.classicHeading).toBeVisible();
  await page.goBack();
  await expect(menu.search).toHaveValue('');
  await expect(menu.excluded).toBeVisible();
  await expect(menu.result).toBeVisible();
  await expect(menu.count).toBeHidden();
});

test('direct links to this menu or another menu start without a previous filter', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const name = uniqueName('Mojito');
  const recipe = await api.createCocktail(name);
  const firstName = uniqueName('First');
  const first = await api.createPublicMenu(firstName, [recipe.id]);
  const second = await api.createPublicMenu(uniqueName('Second'), [recipe.id]);
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });
  // A direct visit to the current address may keep the browser state of a pushed entry.
  await page.goto('/');
  await page.getByRole('link', { name: firstName }).click();
  await search.fill('mojito');
  await page.goto(`/menu/${first.slug}`);
  await expect(search).toHaveValue('');

  for (const prefix of ['Menu', '%6Denu']) {
    const path = `/${prefix}/${first.slug}`;
    await page.goto(path);
    await search.fill('mojito');
    await expect(page.getByText('1 result', { exact: true })).toBeVisible();
    await page.goto(path);
    await expect(search).toHaveValue('');
  }

  await search.fill('mojito');
  await page.reload();
  await expect(search).toHaveValue('mojito');
  for (const { slug } of [first, second]) {
    await search.fill('mojito');
    await expect(page.getByText('1 result', { exact: true })).toBeVisible();
    await page.goto(`/menu/${slug}`);
    await expect(search).toHaveValue('');
    await expect(page.getByText('1 result', { exact: true })).toBeHidden();
  }

  await search.fill('mojito');
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  // Reopening this recipe directly must also discard its previous "from menu" state.
  await page.goto(`/menu/${second.slug}/cocktail/${recipe.id}`);
  await page.getByRole('link', { name: 'Back to menu' }).click();
  await expect(page).toHaveURL(`/menu/${second.slug}`);
  await expect(search).toHaveValue('');
});

test('a guest can return to a search with session storage blocked', async ({ page, request }) => {
  const api = new AdminApi(request);
  const name = uniqueName('Paloma');
  const recipe = await api.createCocktail(name);
  const menu = await api.createPublicMenu(uniqueName('No storage'), [recipe.id]);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError');
      },
    });
  });
  await page.goto(`/menu/${menu.slug}`);
  await page.getByRole('button', { name: 'Light theme' }).click();
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });
  await search.fill('paloma');
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue('paloma');
  await expect(page.getByText('1 result', { exact: true })).toBeVisible();
});

test('a second direct visit leaves the earlier search and position intact', async ({
  page,
  request,
  labels,
}) => {
  const menu = await openFilteredMenu(page, request, labels);
  await menu.openRecipe();

  await page.goto(menu.path);
  await expect(menu.search).toHaveValue('');
  await menu.search.fill('mojito');
  await expect(page.getByText('1 result', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(menu.recipe).toBeVisible();
  await page.getByRole('link', { name: /^Back to menu/ }).click();

  await menu.expectRestored();
});

async function skipHeader(page: Page) {
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(/#main-content$/);
}

test('skipping the header preserves each search and the recipe return link', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const name = uniqueName('Paloma');
  const menuName = uniqueName('Keyboard');
  const recipe = await api.createCocktail(name);
  await api.createPublicMenu(menuName, [recipe.id]);
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });

  await page.goto('/');
  await page.getByRole('link', { name: menuName }).click();
  await skipHeader(page);
  await search.fill('lime');
  await page.getByRole('banner').getByRole('link').click();
  await page.getByRole('link', { name: menuName }).click();
  await search.fill('paloma');
  await skipHeader(page);
  await expect(search).toHaveValue('paloma');
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await skipHeader(page);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await expect(search).toHaveValue('paloma');
  await expect(page.getByText('1 result', { exact: true })).toBeVisible();
});
