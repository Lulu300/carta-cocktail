import type { Route } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, toSlug, uniqueName } from '../support/api';
import { countLines, expectFitsScreen, expectTextFontLoaded } from '../support/layout';
import { LANGUAGES, pickLanguage, type Language } from '../support/languages';
import { clickAndSave, expectMenuItem } from '../support/menuEditor';

test.use({ storageState: ADMIN_STATE_FILE });

// Keep the published bottle intact. Add a layout fixture to the same guest response
// without writing four more bottles to the database or loading a second menu.
async function addGroupedBottles(route: Route) {
  const response = await route.fetch();
  const menu = await response.json();
  const [entry] = menu.bottles;
  let nextId = 1;
  for (const item of menu.bottles) {
    nextId = Math.max(nextId, item.id + 1, item.bottleId + 1, item.bottle.id + 1);
  }
  const group = ['B57', 'B57', 'B57 bis', 'B57 bis'].map((location, index) => {
    const id = nextId + index * 2;
    const bottleId = id + 1;
    return {
      ...entry,
      id,
      bottleId,
      bottle: { ...entry.bottle, id: bottleId, name: 'Suze', alcoholPercentage: 20, location },
    };
  });
  await route.fulfill({ response, json: { ...menu, bottles: [...menu.bottles, ...group] } });
}

async function expectCompactBottleGroup(page: Page) {
  await page.setViewportSize({ width: 320, height: 812 });
  const name = page.getByRole('heading', { name: 'Suze', exact: true });
  const row = page.locator('.bottle-row').filter({ has: name });
  const strength = row.getByText('20% vol.', { exact: true });
  await expect(name).toBeVisible();
  await expectTextFontLoaded(page);
  await expectFitsScreen(page);
  expect(await countLines(strength)).toBe(1);
  const title = await name.boundingBox();
  const degree = await strength.boundingBox();
  for (const label of ['B57 (2)', 'B57 bis (2)']) {
    const location = await row.getByText(label, { exact: true }).boundingBox();
    expect(location!.x).toBeGreaterThan(degree!.x + degree!.width);
    expect(location!.y).toBeLessThan(title!.y + title!.height);
  }
}

// Chromium reports undelivered resize notifications on window, not as page exceptions.
async function expectStableSearch(page: Page, otherBottle: string) {
  const errors = await page.evaluateHandle(() => {
    const messages: string[] = [];
    window.addEventListener('error', ({ message }) => {
      if (message.includes('ResizeObserver')) messages.push(message);
    });
    return messages;
  });
  // Visibility can precede resize delivery. Allow a rendering cycle in each state.
  const waitForRender = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  const search = page.getByRole('searchbox');
  const other = page.getByRole('heading', { name: otherBottle, exact: true });
  await search.fill('Suze');
  await expect(other).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Suze', exact: true })).toBeVisible();
  await waitForRender();
  await search.clear();
  await expect(other).toBeVisible();
  await waitForRender();
  expect(await errors.jsonValue()).toEqual([]);
}

test('the admin composes a personal aperitifs menu from bottles, and a guest reads it', async ({
  page,
  request,
  browser,
}) => {
  // Search matches both fields. Even a base-36 suffix must not match "Suze".
  const otherName = (prefix: string) => uniqueName(prefix).replaceAll('suze', 'su-ze');
  const bottleName = otherName('Campari');
  const categoryName = otherName('Bitter');
  const menuName = uniqueName('Summer aperitif');
  const api = new AdminApi(request);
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
  await guest.route(`**/api/public/menus/${toSlug(menuName)}`, addGroupedBottles);
  await guestPage.goto(`/menu/${toSlug(menuName)}`);
  await expect(guestPage.getByRole('heading', { name: bottleName, exact: true })).toBeVisible();
  await expectCompactBottleGroup(guestPage);
  await expectStableSearch(guestPage, bottleName);
  await guest.close();
});
