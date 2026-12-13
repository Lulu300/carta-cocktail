import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, adminToken, uniqueName } from '../support/api';

test.use({ storageState: ADMIN_STATE_FILE });

test('recipe import accepts a unique bottle match and requires a choice between namesakes', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const rum = uniqueName('Rum');
  const syrup = uniqueName('Syrup');
  const brand = uniqueName('Maison');
  const rumCategory = await api.createCategory(rum);
  const syrupCategory = await api.createCategory(syrup, 'SYRUP');
  const bottle = await api.createBottle(brand, rumCategory.id);
  await api.createBottle(brand, syrupCategory.id);
  const preferred = await api.createBottle(brand, syrupCategory.id);

  const recipe = {
    version: 1,
    cocktail: {
      name: uniqueName('Punch'),
      ingredients: [
        {
          sourceType: 'BOTTLE',
          sourceName: brand,
          sourceDetail: { categoryName: rum },
          quantity: 3,
          unit: { abbreviation: 'cl' },
        },
        {
          sourceType: 'CATEGORY',
          sourceName: syrup,
          sourceDetail: { type: 'SYRUP' },
          quantity: 1,
          unit: { abbreviation: 'cl' },
          preferredBottles: [{ name: brand, categoryName: syrup }],
        },
      ],
      instructions: [],
    },
  };
  await page.goto('/admin/cocktails');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'recipe.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(recipe)),
  });
  const next = dialog.getByRole('button', { name: 'Next' });
  await next.click();
  await expect(dialog.getByRole('button', { name: /Row 1.*Match found/ })).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: /Row 2, preference 1.*Choice required/ }),
  ).toBeVisible();
  await expect(next).toBeDisabled();
  const choice = dialog.getByLabel('Existing entry');
  await expect(choice).toHaveValue('');
  await choice.selectOption(String(preferred.id));
  await next.click();
  await dialog.getByRole('button', { name: 'Confirm import' }).click();

  const edit = dialog.getByRole('link', { name: 'Edit cocktail' });
  await expect(edit).toBeVisible();
  const path = await edit.getAttribute('href');
  const saved = await request.get(path!.replace('/admin/', '/api/'), {
    headers: { Authorization: `Bearer ${adminToken()}` },
  });
  expect(saved.ok()).toBe(true);
  expect(await saved.json()).toMatchObject({
    ingredients: [
      { bottleId: bottle.id },
      { categoryId: syrupCategory.id, preferredBottles: [{ bottleId: preferred.id }] },
    ],
  });
});
