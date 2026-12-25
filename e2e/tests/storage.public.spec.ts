import type { Request } from '@playwright/test';
import { expect, test } from '../support/test';
import { AdminApi, uniqueName } from '../support/api';

for (const failure of ['property', 'getItem', 'setItem', 'removeItem'] as const) {
  test(`a guest opens the home page, menu and recipe with ${failure} denied @matrix`, async ({
    page,
    request,
    labels,
  }) => {
    const api = new AdminApi(request);
    const name = uniqueName('Soda');
    const cocktail = await api.createCocktail(name, 'feuille');
    const menuName = uniqueName('Garden');
    const menu = await api.createPublicMenu(menuName, [cocktail.id]);

    await page.addInitScript((method) => {
      // An unreadable token must never reach the API. A legacy choice exercises removal on startup.
      if (method === 'property' || method === 'getItem') localStorage.setItem('token', 'hidden');
      if (method === 'removeItem') localStorage.setItem('i18nextLng', 'en');
      const deny = () => {
        Object.defineProperty(window, 'storageDenied', { value: true });
        throw new DOMException('Storage denied', 'SecurityError');
      };
      if (method === 'property') {
        Object.defineProperty(window, 'localStorage', { get: deny });
        return;
      }
      // The Web Storage prototype is shared. Keep sessionStorage working independently.
      const original = Storage.prototype[method];
      window.addEventListener('restore-storage', () => {
        Object.defineProperty(Storage.prototype, method, { value: original });
      });
      Object.defineProperty(Storage.prototype, method, {
        value(this: Storage, ...args: string[]) {
          if (this === localStorage) deny();
          return Reflect.apply(original, this, args);
        },
      });
    }, failure);

    const requests: Request[] = [];
    let errors = 0;
    page.on('pageerror', () => errors++);
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/api/')) requests.push(req);
    });

    await page.goto('/');
    const link = page.getByRole('link', { name: menuName });
    await expect(link).toBeVisible();
    if (failure === 'getItem') {
      // The hidden session becomes readable again while this guest is browsing.
      expect(
        await page.evaluate(() => {
          window.dispatchEvent(new Event('restore-storage'));
          return Boolean(localStorage.getItem('token'));
        }),
      ).toBe(true);
    }
    await link.click();
    await expect(page.getByRole('heading', { name: menuName, level: 1 })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: labels.search })).toBeVisible();
    await page.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await expect.poll(() => page.evaluate(() => 'storageDenied' in window)).toBe(true);
    expect(errors).toBe(0);
    const paths = requests.map((req) => new URL(req.url()).pathname);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/api/public/settings',
        '/api/public/menus',
        `/api/public/menus/${menu.slug}`,
        `/api/public/cocktails/${cocktail.id}`,
      ]),
    );
    expect(paths).not.toContain('/api/auth/me');
    for (const req of requests) {
      expect((await req.headerValue('authorization')) === null, new URL(req.url()).pathname).toBe(
        true,
      );
    }
  });
}
