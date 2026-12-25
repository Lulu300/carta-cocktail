import { expect, test, type Page } from '../support/test';
import { ADMIN_EMAIL, ADMIN_STATE_FILE } from '../support/api';

const REJECTED_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.e30.not-a-valid-signature';

async function expectGuestRequest(page: Page) {
  // Follow the router link: a full reload would lose the in-memory session.
  const menus = page.waitForRequest('/api/public/menus');
  await page.getByRole('link', { name: 'Back to the menu' }).click();
  const request = await menus;
  expect((await request.headerValue('authorization')) === null).toBe(true);
}

test('an invalid token in localStorage leads back to the sign-in page', async ({ page }) => {
  await page.addInitScript((token) => {
    if (location.pathname === '/admin/bottles') localStorage.setItem('token', token);
  }, REJECTED_TOKEN);

  const validation = page.waitForResponse('/api/auth/me');
  await page.goto('/admin/bottles');
  expect((await validation).status()).toBe(401);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('token') === null)).toBe(true);
  // The rejected token is gone: reloading does not loop
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await expectGuestRequest(page);
});

test('a session with writes denied can load settings until reload', async ({ page, labels }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
  });
  await page.goto('/admin/settings');
  await page.getByLabel(labels.email).fill(ADMIN_EMAIL);
  await page.getByLabel(labels.password).fill(process.env.ADMIN_PASSWORD ?? '');
  const settings = page.waitForResponse('/api/settings');
  await page.getByRole('button', { name: labels.signIn }).click();
  const response = await settings;
  expect((await response.request().headerValue('authorization')) !== null).toBe(true);
  expect(response.ok()).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Site Name' })).toBeEditable();
  expect(await page.evaluate(() => localStorage.getItem('token') === null)).toBe(true);
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await expectGuestRequest(page);
});

test('a late 401 in a memory session leaves a second tab signed in', async ({
  page,
  context,
  labels,
}) => {
  await page.addInitScript((expired) => {
    localStorage.setItem('token', expired);
    // Let the provider find the session, then lose read access once before validation.
    const get = Storage.prototype.getItem;
    let reads = 0;
    Storage.prototype.getItem = function (key) {
      if (this === localStorage && key === 'token' && ++reads === 2) {
        throw new DOMException('Storage denied', 'SecurityError');
      }
      return get.call(this, key);
    };
  }, REJECTED_TOKEN);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/auth/me', async (route) => {
    await pending;
    await route.continue();
  });
  const check = page.waitForRequest('/api/auth/me');
  await page.goto('/admin/categories');
  await check;

  const other = await context.newPage();
  await other.goto('/admin/categories');
  await other.getByLabel(labels.email).fill(ADMIN_EMAIL);
  await other.getByLabel(labels.password).fill(process.env.ADMIN_PASSWORD ?? '');
  await other.getByRole('button', { name: labels.signIn }).click();
  await expect(other.getByRole('heading', { name: 'Categories', level: 1 })).toBeVisible();
  const rejection = page.waitForResponse('/api/auth/me');
  release();
  expect((await rejection).status()).toBe(401);
  await expect(page).toHaveURL(/\/login$/);
  await expectGuestRequest(page);
  await other.reload();
  await expect(other.getByRole('heading', { name: 'Categories', level: 1 })).toBeVisible();
});

test.describe('a session that ends while the admin works', () => {
  test.use({ storageState: ADMIN_STATE_FILE });

  for (const failure of ['removeItem', 'setItem', 'read-only']) {
    for (const end of ['logout', '401']) {
      test(`${end} with ${failure} restrictions protects guest requests and checks reload`, async ({
        page,
        labels,
      }) => {
        await page.addInitScript(
          ({ failure, expired }) => {
            if (expired && location.pathname === '/admin/categories')
              localStorage.setItem('token', expired);
            const deny = () => {
              throw new DOMException('Storage denied', 'SecurityError');
            };
            if (failure !== 'setItem') Storage.prototype.removeItem = deny;
            if (failure !== 'removeItem') Storage.prototype.setItem = deny;
          },
          { failure, expired: end === '401' ? REJECTED_TOKEN : null },
        );
        const validation = page.waitForResponse('/api/auth/me');
        await page.goto('/admin/categories');
        const status = end === '401' ? 401 : 200;
        expect((await validation).status()).toBe(status);
        if (end === 'logout') await page.getByRole('button', { name: labels.logout }).click();
        await expect(page).toHaveURL(/\/login$/);
        const readOnly = failure === 'read-only';
        expect(await page.evaluate(() => Boolean(localStorage.getItem('token')))).toBe(readOnly);
        await expectGuestRequest(page);

        // Reload discards the in-memory mask. Only fully read-only storage can retain a session.
        if (readOnly) {
          const recheck = page.waitForResponse('/api/auth/me');
          await page.reload();
          expect((await recheck).status()).toBe(status);
        } else {
          let validations = 0;
          page.on('request', (req) => {
            if (new URL(req.url()).pathname === '/api/auth/me') validations++;
          });
          const menus = page.waitForResponse('/api/public/menus');
          await page.reload();
          const request = (await menus).request();
          expect((await request.headerValue('authorization')) === null).toBe(true);
          expect(validations).toBe(0);
        }
      });
    }
  }

  test('the next request signs the admin out', async ({ page }) => {
    await page.goto('/admin/categories');
    await expect(page.getByRole('heading', { name: 'Categories', level: 1 })).toBeVisible();

    // The server stops accepting the token, as when it expires or "Sign out everywhere" is used
    await page.evaluate((token) => localStorage.setItem('token', token), REJECTED_TOKEN);
    await page.getByRole('link', { name: 'Units' }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
    // No error banner: the form is the plain sign-in form
    await expect(page.getByText('Invalid email or password')).toHaveCount(0);
  });
});
