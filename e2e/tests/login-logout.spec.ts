import { expect, test } from '../support/test';
import { ADMIN_EMAIL } from '../support/api';
import { expectFitsScreen } from '../support/layout';

test('the admin signs in, then signs out @matrix', async ({ page, labels }) => {
  // An admin page without a session leads to the sign-in page
  await page.goto('/admin/cocktails');
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel(labels.email).fill(ADMIN_EMAIL);
  await page.getByLabel(labels.password).fill(process.env.ADMIN_PASSWORD ?? '');
  await page.getByRole('button', { name: labels.signIn }).click();

  // ...and signing in brings the admin back to the page that was asked for
  await expect(page).toHaveURL(/\/admin\/cocktails$/);
  await expect(page.getByRole('heading', { name: 'Cocktails', level: 1 })).toBeVisible();
  await expectFitsScreen(page);

  await page.getByRole('button', { name: labels.logout }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login$/);
});

test('a wrong password is refused with a message @matrix', async ({ page, labels }) => {
  await page.goto('/login');
  await page.getByLabel(labels.email).fill(ADMIN_EMAIL);
  await page.getByLabel(labels.password).fill('not-the-password');
  await page.getByRole('button', { name: labels.signIn }).click();

  await expect(page.getByText(labels.wrongPassword)).toBeVisible();
  await expectFitsScreen(page);
  await expect(page).toHaveURL(/\/login$/);
});
