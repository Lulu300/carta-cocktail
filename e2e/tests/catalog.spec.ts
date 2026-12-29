import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { PHOTO_PNG } from '../support/photo';
import { selectOptionContaining } from '../support/select';

test.use({ storageState: ADMIN_STATE_FILE });

test('the admin creates a category, a bottle and a cocktail that uses it, with a photo', async ({
  page,
  request,
}) => {
  const categoryName = uniqueName('Rum');
  const bottleName = uniqueName('Havana');
  const cocktailName = uniqueName('Daiquiri');
  const unitName = uniqueName('Zest measure');
  const unit = await new AdminApi(request).createUnit(unitName, uniqueName('zm'));

  const dialog = page.getByRole('dialog');

  await page.goto('/admin/categories');
  await page.getByRole('button', { name: 'Add Category' }).click();
  await dialog.getByRole('textbox', { name: /^Name/ }).first().fill(categoryName);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  // The lists are paginated and the database keeps the data of earlier runs: search for the new row
  await page.getByLabel('Search categories').fill(categoryName);
  await expect(page.getByRole('cell', { name: categoryName })).toBeVisible();

  await page.goto('/admin/bottles');
  await page.getByRole('button', { name: 'Add Bottle' }).click();
  await dialog.getByLabel('Name (brand)').fill(bottleName);
  await selectOptionContaining(dialog.getByLabel('Category'), categoryName);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel('Search bottles').fill(bottleName);
  await expect(page.getByText(bottleName)).toBeVisible();

  await page.goto('/admin/cocktails/new');
  await page.getByRole('textbox', { name: /^Name/ }).first().fill(cocktailName);
  await page.getByRole('button', { name: '+ Add a line' }).click();
  await page.getByLabel('Source').selectOption({ label: 'Specific Bottle' });
  await selectOptionContaining(page.getByLabel('Specific Bottle'), bottleName);
  await page.getByLabel('Qty').fill('50');
  await page.getByLabel('Unit').selectOption(String(unit.id));
  // The photo button opens a hidden file input
  await page.locator('input[type="file"]').setInputFiles({
    name: 'daiquiri.png',
    mimeType: 'image/png',
    buffer: PHOTO_PNG,
  });
  // Keep the unit usage fresh from the first read after saving, even on a slow runner.
  await page.clock.setFixedTime(Date.now());
  await page.getByRole('button', { name: 'Save' }).click();

  // Saving the recipe and uploading the photo end on the list
  await expect(page).toHaveURL(/\/admin\/cocktails$/);
  await page.getByLabel('Search cocktails').fill(cocktailName);

  // The photo went through nginx and the backend, and is served back by both
  const photo = page.getByRole('img', { name: cocktailName });
  await photo.scrollIntoViewIfNeeded();
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  await test.step('deleting the bottle releases the unit in the same document', async () => {
    const originalDocument = await page.evaluateHandle(() => document);
    const visitUnits = async () => {
      await page.getByRole('link', { name: 'Units', exact: true }).click();
      await page.getByLabel('Search units').fill(unitName);
    };
    const unitRow = page.getByRole('row').filter({ hasText: unitName });
    await visitUnits();
    await unitRow.getByRole('button', { name: `Show the 1 recipe that uses ${unitName}` }).click();
    await expect(dialog.getByRole('link', { name: cocktailName, exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('link', { name: 'Bottles', exact: true }).click();
    await page.getByLabel('Search bottles').fill(bottleName);
    const bottle = page.getByRole('row').filter({ hasText: bottleName });
    await bottle.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toHaveAccessibleDescription(`Delete the bottle “${bottleName}”?`);
    await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();

    const forced = page.getByRole('alertdialog', { name: `Delete “${bottleName}” anyway?` });
    await expect(
      forced.getByRole('link', { name: `${cocktailName}: 1 line removed`, exact: true }),
    ).toBeVisible();
    const remove = forced.getByRole('button', { name: 'Delete anyway' });
    await expect(remove).toBeDisabled();
    await forced
      .getByRole('checkbox', {
        name: 'I understand that these recipes will be changed',
      })
      .check();
    await remove.click();
    await expect(forced).toBeHidden();
    await expect(page.getByText(bottleName, { exact: true })).toHaveCount(0);

    await visitUnits();
    await expect(unitRow.getByRole('cell', { name: 'Unused', exact: true })).toBeVisible();
    expect(await page.evaluate((initial) => initial === document, originalDocument)).toBe(true);
  });
});
