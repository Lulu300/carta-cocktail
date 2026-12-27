import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, uniqueName } from '../support/api';
import { expectAccessible } from '../support/a11y';
import { expectFitsScreen } from '../support/layout';

test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 667 } });

test('staying keeps the draft across links, history and reload, leaving replays one traversal', async ({
  page,
}) => {
  const menu = page.getByRole('button', { name: 'Navigation menu' });
  const navigate = async (name: string) => {
    await menu.click();
    await page.getByRole('link', { name, exact: true }).click();
  };
  const site = page.getByRole('textbox', { name: 'Site Name' });
  const dialog = page.getByRole('alertdialog', { name: 'Leave this page?' });
  const stay = dialog.getByRole('button', { name: 'Stay' });
  const units = page.getByRole('heading', { name: 'Units', exact: true });
  await page.goto('/admin/units?first');
  await navigate('Settings');
  await expect(site).toBeEditable();
  const original = await site.inputValue();
  const draft = uniqueName('Draft');
  await site.fill(draft);
  await navigate('Units');
  await expect(stay).toBeFocused();
  await expectFitsScreen(page);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(site).toHaveValue(draft);

  // The text belongs to the browser. Dismiss its real document-exit prompt.
  const prompted = page.waitForEvent('dialog');
  const reload = page.evaluate(() => window.location.reload());
  const prompt = await prompted;
  await prompt.dismiss();
  expect(prompt.type()).toBe('beforeunload');
  await reload;
  await expect(site).toHaveValue(draft);

  // An undo permits leaving. Return to the middle of the history stack.
  await site.fill(original);
  await navigate('Units');
  await expect(units).toBeVisible();
  await page.goBack();
  await expect(site).toHaveValue(original);
  await site.fill(draft);
  await page.evaluate(() => history.back());
  await expect(stay).toBeFocused();
  await expect(page).toHaveURL(/\/admin\/settings$/);
  await stay.click();
  await expect(site).toHaveValue(draft);
  await page.evaluate(() => history.forward());
  await dialog.getByRole('button', { name: 'Leave' }).click();
  await expect(page).toHaveURL(/\/admin\/units$/);
  await expect(units).toBeVisible();
  await page.goBack();
  await expect(site).toHaveValue(original);
});
