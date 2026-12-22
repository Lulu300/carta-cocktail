import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, toSlug, uniqueName } from '../support/api';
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
