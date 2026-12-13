import { expect, test, type APIRequestContext, type Page } from '../support/test';
import { AdminApi, uniqueName } from '../support/api';

/** The narrowest phone the menu is designed for. */
const PHONE = { width: 375, height: 812 };

/** Nothing sticks out sideways: a page wider than the screen scrolls horizontally on a phone. */
async function expectNoHorizontalScroll(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

async function createMenuWith(request: APIRequestContext, cocktailName: string) {
  const api = new AdminApi(request);
  const cocktail = await api.createCocktail(cocktailName, 'trait');
  return api.createPublicMenu(uniqueName('Layout'), [cocktail.id], uniqueName('Classics'));
}

test.describe('on a 375 px phone', () => {
  test.use({ viewport: PHONE });

  test('the public pages fit the screen, from compact rows to a printable recipe', async ({
    page,
    request,
  }) => {
    const cocktailName = uniqueName('Le Grand Voyageur du Bout du Monde');
    const menu = await createMenuWith(request, cocktailName);

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.goto(`/menu/${menu.slug}`);
    await expect(page.getByText(cocktailName)).toBeVisible();
    await expect(page.getByTestId('public-cocktails-list-view')).toBeVisible();
    // On a phone, only the button of the other view shows: one tap switches
    await expect(page.getByRole('button', { name: 'List view' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: 'Grid view' }).click();
    await expect(page.getByTestId('public-cocktails-grid-view')).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.getByText(cocktailName).click();
    await expect(page.getByRole('heading', { level: 1, name: cocktailName })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: '1 dash' }).click();
    const cup = page.getByRole('button', { name: '0.0024 cup' });
    await cup.click();
    await expect(cup).toBeVisible();
    await page.getByRole('button', { name: 'Light theme' }).click();
    await expectNoHorizontalScroll(page);

    // A keyboard print shortcut can leave the list open. Only the chosen dose should print.
    await cup.click();
    const original = page.getByRole('button', { name: '1 dash' });
    await expect(original).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(cup).toBeVisible();
    await expect(page.getByRole('term')).toHaveText('0.0024 cup', { useInnerText: true });

    await page.emulateMedia({ media: 'screen' });
    await original.click();
    await expect(original).toBeVisible();
  });
});

test('a menu opens as photo cards on a wider screen', async ({ page, request }) => {
  const cocktailName = uniqueName('Negroni');
  const menu = await createMenuWith(request, cocktailName);

  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(cocktailName)).toBeVisible();
  await expect(page.getByTestId('public-cocktails-grid-view')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the photo grid holds 1, 2, 4 and 4 columns at 375, 768, 1280 and 1920 px', async ({
  page,
  request,
}) => {
  const menu = await createMenuWith(request, uniqueName('Spritz'));
  const grid = page.getByTestId('public-cocktails-grid-view');

  for (const [width, columns] of [
    [375, 1],
    [768, 2],
    [1280, 4],
    [1920, 4],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/menu/${menu.slug}`);
    // A phone opens the menu as rows: its only toggle button switches to the grid
    if (width < 640) await page.getByRole('button', { name: 'Grid view' }).click();
    await expect(grid).toBeVisible();
    const tracks = await grid.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
    );
    expect(tracks, `columns at ${width} px`).toBe(columns);
  }
});
