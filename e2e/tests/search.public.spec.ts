import { expect, test } from '../support/test';
import { AdminApi, uniqueName } from '../support/api';

test('a guest returns to the same filtered menu by link or browser history', async ({
  page,
  request,
  isMobile,
}) => {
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
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(path);
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });
  const result = page.getByRole('link', { name: dessertName });
  const excluded = page.getByRole('link', { name: classicName });
  const count = page.getByText('7 results', { exact: true });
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

  for (const back of ['link', 'browser']) {
    await result.click();
    await expect(page).toHaveURL(`${path}/cocktail/${dessert.id}`);
    await expect(page.getByRole('heading', { level: 1, name: dessertName })).toBeVisible();
    if (back === 'link') {
      await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
    } else {
      await page.goBack();
    }

    await expect(page).toHaveURL(path);
    await expect(search).toHaveValue('creme brulee');
    await expect(count).toBeInViewport();
    await expect(excluded).toBeHidden();
    await expect.poll(position).toBe(saved);
    await expect(result).toBeInViewport();
  }

  await search.fill('zzzz');
  await expect(page.getByText('No results for “zzzz”')).toBeVisible();
  await expect(result).toBeHidden();

  // The empty state offers a clear button too: the one of the field has a title
  await page.getByTitle('Clear search').click();
  await excluded.click();
  await expect(page.getByRole('heading', { level: 1, name: classicName })).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue('');
  await expect(excluded).toBeVisible();
  await expect(result).toBeVisible();
  await expect(count).toBeHidden();
});

test('direct links to this menu or another menu start without a previous filter', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const recipe = await api.createCocktail(uniqueName('Mojito'));
  const first = await api.createPublicMenu(uniqueName('First'), [recipe.id]);
  const second = await api.createPublicMenu(uniqueName('Second'), [recipe.id]);
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });
  await page.goto(`/menu/${first.slug}`);
  for (const { slug } of [first, second]) {
    await search.fill('mojito');
    await expect(page.getByText('1 result', { exact: true })).toBeVisible();
    await page.goto(`/menu/${slug}`);
    await expect(search).toHaveValue('');
    await expect(page.getByText('1 result', { exact: true })).toBeHidden();
  }

  await search.fill('mojito');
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
