import { expect, test } from '../support/test';
import { AdminApi, uniqueName } from '../support/api';
import { expectControlled } from '../support/serviceWorker';

const UNITS_PATH = '/api/public/units';

test('six convertible lines share one request for the units, which the next visit reuses', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const plainName = uniqueName('Mint Water');
  const plain = await api.createCocktail(plainName, 'feuille');
  const convertibleName = uniqueName('Punch');
  const convertible = await api.createCocktail(
    convertibleName,
    ...['cl', 'ml', 'oz', 'trait', 'cc', 'cs'],
  );
  const menuName = uniqueName('Units');
  const menu = await api.createPublicMenu(menuName, [plain.id, convertible.id]);
  const recipe = (name: string) => page.getByRole('link', { name });
  const heading = (name: string) => page.getByRole('heading', { level: 1, name });
  const backToMenu = page.getByRole('link', { name: `Back to menu, ${menuName}` });

  // Finish the warm-up of the offline cache on the menu, before any recipe, so that only the
  // application can request the units from here on.
  await page.goto(`/menu/${menu.slug}`);
  await expect(recipe(plainName)).toBeVisible();
  await expectControlled(page, `/api/public/menus/${menu.slug}`);

  // Requests of the page itself: those the service worker sends on its behalf are not listed
  let unitsRequests = 0;
  page.on('request', (sent) => {
    if (new URL(sent.url()).pathname === UNITS_PATH) unitsRequests += 1;
  });

  await recipe(plainName).click();
  await expect(heading(plainName)).toBeVisible();
  await expect(page.getByRole('term')).toHaveText('1 leaf');
  await backToMenu.click();
  await expect(recipe(convertibleName)).toBeVisible();
  expect(unitsRequests, 'a recipe without a convertible line').toBe(0);

  const unitsResponse = page.waitForResponse((response) => response.url().endsWith(UNITS_PATH));
  await recipe(convertibleName).click();
  expect((await unitsResponse).fromServiceWorker()).toBe(true);
  const quantities = page.getByRole('term');
  await expect(quantities).toHaveCount(6);
  await expect(quantities.getByRole('button')).toHaveCount(6);
  expect(unitsRequests, 'six convertible lines').toBe(1);

  // A line converts without changing the others
  await quantities.first().getByRole('button', { name: '1 cl' }).click();
  await page.getByRole('button', { name: '10 ml' }).click();
  await expect(quantities.first()).toHaveText('10 ml');
  await expect(quantities.nth(1)).toHaveText('1 ml');

  // Every line follows the number of glasses, in the unit it shows, without another request
  const glasses = page.getByRole('spinbutton', { name: 'Number of glasses' });
  // Typed after a press, as a guest does: the 4 replaces the 1
  await glasses.click();
  await page.keyboard.type('4');
  await expect(quantities.first()).toHaveText('40 ml');
  await expect(quantities.nth(1)).toHaveText('4 ml');
  await glasses.fill('1');
  await expect(quantities.first()).toHaveText('10 ml');
  await expect(quantities.nth(1)).toHaveText('1 ml');

  await backToMenu.click();
  await recipe(convertibleName).click();
  await expect(quantities.getByRole('button')).toHaveCount(6);
  // The cache shows the buttons at once, before a refresh would be seen. The recipe sends its
  // requests as it opens, so all of them are counted by the time the menu is back.
  await backToMenu.click();
  await expect(recipe(convertibleName)).toBeVisible();
  expect(unitsRequests, 'a second visit').toBe(1);
});
