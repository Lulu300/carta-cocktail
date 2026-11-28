import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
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
  const cocktail = await api.createCocktail(cocktailName);
  return api.createPublicMenu(uniqueName('Layout'), [cocktail.id], uniqueName('Classics'));
}

test.describe('on a 375 px phone', () => {
  test.use({ viewport: PHONE });

  test('the public pages fit the screen, and a menu opens as compact rows', async ({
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
