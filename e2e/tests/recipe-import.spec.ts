import { crc32 } from 'node:zlib';
import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, adminToken, uniqueName } from '../support/api';
import { tabTo } from '../support/keyboard';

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

/** A ZIP archive of uncompressed JSON files, in the order given. */
function zipOf(files: Record<string, unknown>): Buffer {
  const entries: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, value] of Object.entries(files)) {
    const fileName = Buffer.from(name);
    const content = Buffer.from(JSON.stringify(value));
    // Fields shared by both headers, from "version needed" to "extra field length"
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt32LE(crc32(content), 10);
    common.writeUInt32LE(content.length, 14);
    common.writeUInt32LE(content.length, 18);
    common.writeUInt16LE(fileName.length, 22);
    const entry = Buffer.concat([Buffer.from('PK\x03\x04'), common, fileName, content]);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    directory.push(
      Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), common, rest, fileName]),
    );
    entries.push(entry);
    offset += entry.length;
  }
  const directorySize = directory.reduce((size, header) => size + header.length, 0);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4);
  end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(directorySize, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...entries, ...directory, Buffer.from('PK\x05\x06'), end]);
}

test('refreshing a recipe of a batch asks again for the bottle in doubt and keeps the other choices', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const rum = await api.createCategory(uniqueName('Rum'));
  const brand = uniqueName('Maison');
  const reserve = uniqueName('Reserve');
  await api.createBottle(brand, rum.id);

  // No category of the stock has this name: the admin picks the destination
  const cane = uniqueName('Cane');
  const line = (sourceName: string) => ({
    sourceType: 'BOTTLE',
    sourceName,
    sourceDetail: { categoryName: cane },
    quantity: 3,
    unit: { abbreviation: 'cl' },
  });
  const recipe = (name: string, ingredients: unknown[]) => ({
    version: 1,
    cocktail: { name, ingredients, instructions: [] },
  });
  const punch = uniqueName('Punch');
  await page.goto('/admin/cocktails');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'recipes.zip',
    mimeType: 'application/zip',
    buffer: zipOf({
      '1.json': recipe(uniqueName('Water'), []),
      '2.json': recipe(punch, [line(brand), line(reserve)]),
    }),
  });
  const next = dialog.getByRole('button', { name: 'Next' });
  const confirm = dialog.getByRole('button', { name: 'Confirm import' });
  await next.click();
  await expect(dialog.getByText('No dependencies to resolve')).toBeVisible();
  await next.click();
  await confirm.click();

  const maison = dialog.getByRole('button', { name: new RegExp(`^${brand} .*Row 1`) });
  await expect(maison).toContainText('To create');
  await dialog.getByRole('button', { name: 'Use existing' }).first().click();
  await dialog.getByLabel('Existing entry').first().selectOption(String(rum.id));
  await expect(maison).toContainText('Match found');
  await dialog.getByLabel(/Capacity/).fill('800');
  await next.click();

  // The stock changes between the preview and the confirmation
  const namesake = await api.createBottle(brand, rum.id);
  await confirm.click();
  const refresh = dialog.getByRole('button', { name: 'Refresh matches' });
  await expect(refresh).toBeVisible();
  await tabTo(page, refresh);
  await page.keyboard.press('Enter');

  await expect(maison).toContainText('Choice required');
  await expect(next).toBeDisabled();
  await expect(dialog.getByLabel('Existing entry').first()).toHaveValue(String(rum.id));
  await expect(dialog.getByLabel(/Capacity/)).toHaveValue('800');

  // The row folds, unfolds and takes a choice with the keyboard, without losing the focus
  await tabTo(page, maison, 20);
  // Already folded if the preview came before the refreshed stock: the bottle was still a match
  if ((await maison.getAttribute('aria-expanded')) === 'true') await page.keyboard.press('Enter');
  await expect(maison).toHaveAttribute('aria-expanded', 'false');
  await expect(maison).toBeFocused();
  await page.keyboard.press('Enter');
  const choice = dialog.getByLabel('Existing entry').last();
  await expect(choice).toHaveValue('');
  await tabTo(page, choice);
  await choice.selectOption(String(namesake.id));
  await expect(choice).toBeFocused();
  await expect(maison).toContainText('Choice made');
  await tabTo(page, next, 20);
  await page.keyboard.press('Enter');
  await confirm.click();

  await expect(dialog.getByText('Batch import complete')).toBeVisible();
  const imported = dialog.getByRole('listitem').filter({ hasText: punch });
  const path = await imported.getByRole('link', { name: 'Edit' }).getAttribute('href');
  const saved = await request.get(path!.replace('/admin/', '/api/'), {
    headers: { Authorization: `Bearer ${adminToken()}` },
  });
  expect(await saved.json()).toMatchObject({
    ingredients: [
      { bottleId: namesake.id, bottle: { categoryId: rum.id } },
      { bottle: { name: reserve, categoryId: rum.id, capacityMl: 800 } },
    ],
  });
});
