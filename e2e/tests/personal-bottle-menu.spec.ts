import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, toSlug, uniqueName } from '../support/api';
import { LANGUAGES, pickLanguage, type Language } from '../support/languages';
import { clickAndSave, expectMenuItem } from '../support/menuEditor';

test.use({ storageState: ADMIN_STATE_FILE });

test('the admin composes a personal aperitifs menu from bottles, and a guest reads it', async ({
  page,
  request,
  browser,
}) => {
  const bottleName = uniqueName('Campari');
  const menuName = uniqueName('Summer aperitif');
  const api = new AdminApi(request);
  const categoryName = uniqueName('Bitter');
  const category = await api.createCategory(categoryName);
  // Almost empty: its level takes the warning colour, and guests still see the bottle
  await api.createBottle(bottleName, category.id, { isApero: true, remainingPercent: 10 });

  await page.goto('/admin/menus');
  await page.getByRole('button', { name: 'Add Menu' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /^Name/ }).fill(menuName);
  await dialog.getByRole('textbox', { name: /^Menu address/ }).fill(toSlug(menuName));
  await dialog.getByLabel('Type').selectOption({ label: 'Aperitifs' });
  await dialog.getByRole('switch', { name: 'Public' }).check();
  await dialog.getByRole('button', { name: 'Save' }).click();

  // A personal bottle menu opens in the bottle editor, empty: nothing is added by itself
  await expect(page).toHaveURL(/\/admin\/menus\/\d+\/bottles$/);
  await expect(page.getByText('No bottles yet.')).toBeVisible();

  const added = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && /\/api\/menu-bottles/.test(response.url()),
  );
  await page.getByRole('button', { name: `Add ${bottleName} to the menu` }).click();
  expect((await added).ok()).toBe(true);
  await expect(page.getByRole('button', { name: `Add ${bottleName} to the menu` })).toBeHidden();

  // On a phone, in both languages, the row stays readable whether guests see the bottle or not
  const [english, french] = LANGUAGES;
  const checkRow = ({ labels }: Language, isHidden: boolean) =>
    expectMenuItem(page, labels, {
      name: bottleName,
      texts: [labels.bottleLevel('10%'), '10%', categoryName],
      isHidden,
    });
  await page.setViewportSize({ width: 375, height: 812 });
  await pickLanguage(page, english, french);
  await checkRow(french, false);
  await pickLanguage(page, french, english);
  await checkRow(english, false);
  await clickAndSave(page, english.labels.hideMenuItem(bottleName));

  // The addition is saved at once, like the visibility: both survive a reload
  await page.reload();
  await expect(page.getByText('No bottles yet.')).toBeHidden();
  await expect(page.getByText(bottleName)).toBeVisible();
  await checkRow(english, true);
  await pickLanguage(page, english, french);
  await checkRow(french, true);
  await clickAndSave(page, french.labels.showMenuItem(bottleName));

  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guestPage = await guest.newPage();
  await guestPage.goto(`/menu/${toSlug(menuName)}`);
  await expect(guestPage.getByText(bottleName)).toBeVisible();
  await guest.close();
});
