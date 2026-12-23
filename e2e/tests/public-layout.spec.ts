import { expect, test, type APIRequestContext } from '../support/test';
import { AdminApi, uniqueName } from '../support/api';
import { expectFitsScreen } from '../support/layout';

/** The narrowest phone the menu is designed for. */
const PHONE = { width: 375, height: 812 };

/** A menu name of 63 letters without a space, as an import can bring. Random, for a unique slug. */
function unbrokenName() {
  const letters = Array.from({ length: 62 }, () =>
    String.fromCharCode(97 + Math.floor(Math.random() * 26)),
  );
  return `M${letters.join('')}`;
}

async function createMenuWith(
  request: APIRequestContext,
  cocktailName: string,
  menuName = uniqueName('Layout'),
) {
  const api = new AdminApi(request);
  const cocktail = await api.createCocktail(cocktailName, 'trait');
  return api.createPublicMenu(menuName, [cocktail.id], uniqueName('Classics'));
}

test.describe('on a 375 px phone', () => {
  test.use({ viewport: PHONE });

  test('the public pages fit the screen, from compact rows to a printable recipe', async ({
    page,
    request,
  }) => {
    const cocktailName = uniqueName('Le Grand Voyageur du Bout du Monde');
    const menuName = unbrokenName();
    const menu = await createMenuWith(request, cocktailName, menuName);
    const menuCard = page.getByRole('heading', { level: 2, name: menuName });
    const menuTitle = page.getByRole('heading', { level: 1, name: menuName });

    await page.goto('/');
    await expect(menuCard).toBeVisible();
    await expectFitsScreen(page);

    await page.goto(`/menu/${menu.slug}`);
    await expect(menuTitle).toBeVisible();
    await expect(page.getByText(cocktailName)).toBeVisible();
    await expect(page.getByTestId('public-cocktails-list-view')).toBeVisible();
    // On a phone, only the button of the other view shows: one tap switches
    await expect(page.getByRole('button', { name: 'List view' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expectFitsScreen(page);

    await page.getByRole('button', { name: 'Grid view' }).click();
    await expect(page.getByTestId('public-cocktails-grid-view')).toBeVisible();
    await expectFitsScreen(page);

    await page.getByText(cocktailName).click();
    await expect(page.getByRole('heading', { level: 1, name: cocktailName })).toBeVisible();
    await expect(page.getByRole('link', { name: `Back to menu, ${menuName}` })).toBeVisible();
    await expectFitsScreen(page);

    await page.getByRole('button', { name: '1 dash' }).click();
    const cup = page.getByRole('button', { name: '0.0024 cup' });
    await cup.click();
    await expect(cup).toBeVisible();
    await page.getByRole('button', { name: 'Light theme' }).click();
    await expectFitsScreen(page);

    const glasses = page.getByRole('spinbutton', { name: 'Number of glasses' });
    await glasses.fill('');
    await expect(glasses).toHaveAccessibleDescription('Whole number from 1 to 999');
    await expectFitsScreen(page);
    await glasses.fill('4');
    const scaledCup = page.getByRole('button', { name: '0.0096 cup' });
    await expect(scaledCup).toBeVisible();

    // A keyboard print shortcut can leave the list open. Only the chosen dose should print, with
    // the number of glasses it is for.
    await scaledCup.click();
    const original = page.getByRole('button', { name: '4 dashes' });
    await expect(original).toBeVisible();
    const printedCount = page.getByText('4', { exact: true });
    await expect(printedCount).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    await expect(scaledCup).toBeVisible();
    await expect(page.getByRole('term')).toHaveText('0.0096 cup', { useInnerText: true });
    await expect(page.getByText('Number of glasses')).toBeVisible();
    await expect(printedCount).toBeVisible();
    await expect(glasses).toBeHidden();
    // Beside the title: a line of its own would push an ingredient or a step to the next small page
    const title = await page.getByRole('heading', { name: 'Ingredients' }).boundingBox();
    const count = await printedCount.boundingBox();
    expect(count!.y).toBeLessThan(title!.y + title!.height);

    await page.emulateMedia({ media: 'screen' });
    await original.click();
    await expect(original).toBeVisible();

    // The same name on the way back, in French and with the text twice as large
    await page.getByRole('button', { name: /Change language/ }).click();
    await page.getByRole('menuitemradio', { name: 'Français' }).click();
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const back = page.getByRole('link', { name: `Retour à la carte, ${menuName}` });
    await expect(back).toBeVisible();
    await expectFitsScreen(page);

    await back.click();
    await expect(menuTitle).toBeVisible();
    await expectFitsScreen(page);

    await page.getByRole('banner').getByRole('link').click();
    await expect(menuCard).toBeVisible();
    await expectFitsScreen(page);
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
