import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';

test.use({ storageState: ADMIN_STATE_FILE });

test('printing shows each shortage name and type until the shopping list takes over', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const rum = uniqueName('Rum');
  const mint = uniqueName('Mint');
  const location = uniqueName('Cellar');
  const category = await api.createCategory(rum);
  await api.createBottle(uniqueName('Reserve'), category.id, { remainingPercent: 0, location });
  await api.createCategory(mint, 'SYRUP');

  await page.goto('/admin/shortages');
  const shelf = page.getByText(location);
  await expect(shelf).toBeVisible();
  const rumCard = page.getByRole('article', { name: rum, exact: true });
  await expect(rumCard).toHaveCSS('padding-bottom', '24px');
  const bottleLinks = ['Add a bottle', 'See the bottles of this category'].map((name) =>
    rumCard.getByRole('link', { name, exact: true }),
  );
  for (const link of bottleLinks) await expect(link).toHaveCSS('min-height', '44px');
  const title = rumCard.getByRole('heading', { level: 2 });
  const dark = await rumCard.evaluate((card) => getComputedStyle(card).backgroundColor);
  const light = await title.evaluate((heading) => getComputedStyle(heading).color);
  await page.emulateMedia({ media: 'print' });
  // A hidden heading can still name its article. Check the visible text inside each one.
  for (const [name, type] of [
    [rum, 'Spirit'],
    [mint, 'Syrup'],
  ] as const) {
    const card = page.getByRole('article', { name, exact: true });
    await expect(card.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
    await expect(card.getByText(type, { exact: true })).toBeVisible();
  }
  await expect(shelf).toBeVisible();
  // Print media exposes the styles. Only a paginated PDF shows the actual breaks and ink.
  await expect(rumCard).toHaveCSS('padding-bottom', '8px');
  await expect(title).toHaveCSS('color', dark);
  await expect(title).toHaveCSS('background-color', light);
  await expect(rumCard.getByRole('listitem').filter({ hasText: location })).toHaveCSS(
    'break-inside',
    'avoid',
  );
  for (const link of bottleLinks) await expect(link).toHaveCSS('min-height', '0px');
  for (const name of [/bottles of this category/i, /cocktails that use it/i]) {
    const heading = rumCard.getByRole('heading', { level: 3, name });
    await expect(heading).toHaveCSS('break-inside', 'avoid');
    await expect(heading).toHaveCSS('break-after', 'avoid');
  }

  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Shopping list' }).click();
  await page.getByRole('checkbox', { name: mint }).uncheck();
  const quantity = page.getByRole('spinbutton', { name: `Bottles to buy: ${rum}` });
  await quantity.fill('2');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('main')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Shopping list (bottles)' })).toBeVisible();
  await expect(page.getByText(`2 × ${rum}`, { exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(mint, { useInnerText: true });
  await expect(shelf).toBeHidden();

  // A keyboard shortcut can still print when the panel's print button is disabled.
  await page.emulateMedia({ media: 'screen' });
  await quantity.clear();
  await expect(page.getByRole('button', { name: 'Print the list' })).toBeDisabled();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('body')).toHaveText(
    'The shopping list is not ready to print. Check it on screen, or close it to print the page.',
    { useInnerText: true },
  );
});
