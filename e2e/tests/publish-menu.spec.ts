import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, toSlug, uniqueName } from '../support/api';
import { expectAccessible } from '../support/a11y';
import { expectFitsScreen } from '../support/layout';

test.use({ storageState: ADMIN_STATE_FILE });

test('the admin builds a menu with a section, publishes it, and a guest reads it @matrix', async ({
  page,
  request,
  browser,
  labels,
}) => {
  const cocktailName = uniqueName('Negroni');
  const menuName = uniqueName('Summer');
  const sectionName = uniqueName('Bitter');
  await new AdminApi(request).createCocktail(cocktailName);

  await page.goto('/admin/menus');
  await page.getByRole('button', { name: labels.addMenu }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: new RegExp(`^${labels.name}`) }).fill(menuName);
  await dialog
    .getByRole('textbox', { name: new RegExp(`^${labels.menuAddress}`) })
    .fill(toSlug(menuName));
  await dialog.getByRole('switch', { name: labels.isPublic }).check();
  await dialog.getByRole('button', { name: labels.save }).click();

  // A new menu opens in its editor
  await expect(page).toHaveURL(/\/admin\/menus\/\d+$/);
  await page.getByRole('button', { name: labels.addSection }).click();
  await page.getByRole('textbox', { name: new RegExp(`^${labels.sectionName}`) }).fill(sectionName);
  await page.getByRole('button', { name: labels.create, exact: true }).click();

  // The editor saves the composition at each change: wait for the answer before the next step
  const menuSaved = () =>
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && /\/api\/menus\/\d+$/.test(response.url()),
    );
  await page.getByRole('button', { name: labels.addCocktail }).click();
  const addSaved = menuSaved();
  await page.getByRole('dialog').getByRole('button', { name: cocktailName }).click();
  expect((await addSaved).ok()).toBe(true);

  const sectionSaved = menuSaved();
  await page.getByLabel(labels.sectionOf(cocktailName)).selectOption({ label: sectionName });
  expect((await sectionSaved).ok()).toBe(true);
  await expectFitsScreen(page);

  // A guest has no session: a context of its own, which shares nothing with the admin's
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guestPage = await guest.newPage();
  await guestPage.goto(`/menu/${toSlug(menuName)}`);
  await expect(guestPage.getByRole('heading', { name: sectionName })).toBeVisible();
  await expect(guestPage.getByText(cocktailName)).toBeVisible();
  await expectFitsScreen(guestPage);
  await guest.close();
});

test('retrying a menu read keeps the draft and removes the cocktail only once', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const name = uniqueName('Spritz');
  const cocktail = await api.createCocktail(name);
  const menu = await api.createPublicMenu(uniqueName('Evening'), [cocktail.id]);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`/admin/menus/${menu.id}`);
  const description = page.getByRole('textbox', { name: 'Description' });
  const remove = page.getByRole('button', { name: `Remove ${name} from the menu` });
  await description.fill('Evening draft');

  // Only the refresh fails. Both the removal and the manual retry reach the real API.
  const path = `/api/menus/${menu.id}`;
  const writes: unknown[] = [];
  let reads = 0;
  await page.route(path, async (route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      reads++;
      if (reads <= 3) return route.fulfill({ status: 500, json: { error: 'Unavailable' } });
    } else {
      writes.push(request.postDataJSON());
    }
    await route.continue();
  });
  await remove.click();
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toContainText('This menu could not be refreshed.', { timeout: 10_000 });
  await expect(description).toHaveValue('Evening draft');
  await expect(remove).toHaveCount(0);
  await expectFitsScreen(page);
  await expectAccessible(page);

  const retry = page.waitForResponse(path);
  await alert.getByRole('button', { name: 'Retry' }).click();
  const response = await retry;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ cocktails: [], description: null });
  await expect(alert).toHaveCount(0);
  await expect(description).toHaveValue('Evening draft');
  await expect(remove).toHaveCount(0);
  expect(reads).toBe(4);
  expect(writes).toEqual([{ cocktails: [], compositionVersion: expect.any(String) }]);
});
