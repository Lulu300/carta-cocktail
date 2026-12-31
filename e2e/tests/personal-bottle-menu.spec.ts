import type { Locator, Route } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, toSlug, uniqueName } from '../support/api';
import { tabTo } from '../support/keyboard';
import {
  countLines,
  expectFitsScreen,
  expectTextFontLoaded,
  isFocusRingCovered,
} from '../support/layout';
import { LANGUAGES, pickLanguage, type Language } from '../support/languages';
import { clickAndSave, expectMenuItem } from '../support/menuEditor';

test.use({ storageState: ADMIN_STATE_FILE });

const longName = 'Su'.padEnd(63, 'z');
const longLocation = 'P'.repeat(63);

// Keep the published bottle intact. Exercise layout in the same guest response
// without writing more bottles to the database or loading a second menu.
async function addGroupedBottles(route: Route) {
  const response = await route.fetch();
  const menu = await response.json();
  const [entry] = menu.bottles;
  let nextId = 1;
  for (const item of menu.bottles) {
    nextId = Math.max(nextId, item.id + 1, item.bottleId + 1, item.bottle.id + 1);
  }
  const group = (name: string, locations: string[]) =>
    locations.map((location) => {
      const id = nextId++;
      const bottleId = nextId++;
      return {
        ...entry,
        id,
        bottleId,
        bottle: { ...entry.bottle, id: bottleId, name, alcoholPercentage: 20, location },
      };
    });
  const bottles = [
    ...menu.bottles,
    ...group('Suze', ['B57', 'B57', 'B57 bis', 'B57 bis']),
    ...group('Vin', [longLocation, longLocation]),
    ...group(longName, ['A', 'B', 'C', 'D']),
    ...group('Gin', ['A', 'B', 'C', longLocation]),
  ];
  await route.fulfill({ response, json: { ...menu, bottles } });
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

// The card clips overflow. Check every line against both the label and the visible card
// or dialog, allowing vertical scrolling in the dialog.
async function expectTextFits(labels: Locator) {
  const cuts = await labels.evaluateAll((elements) =>
    elements
      .filter((element) => {
        const frame = element.closest('dialog, .overflow-hidden')!;
        const left = frame.getBoundingClientRect().left + frame.clientLeft;
        const box = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        return [...range.getClientRects()].some(
          (line) =>
            line.left < Math.max(left, box.left) - 0.5 ||
            line.right > Math.min(left + frame.clientWidth, box.right) + 0.5,
        );
      })
      .map((element) => element.textContent),
  );
  expect(cuts).toEqual([]);
}

function locationButton(page: Page, name: string) {
  const row = page
    .locator('.bottle-row')
    .filter({ has: page.getByRole('heading', { name, exact: true }) });
  return row.getByRole('button', { name: '+1 – Show all 4 locations' });
}

async function expectLocationFocus(more: Locator) {
  await expect(more).toBeFocused();
  await expect(more).toHaveCSS('outline-style', 'solid');
  expect(await isFocusRingCovered(more)).toBe(false);
  const gap = await more.evaluate((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    return Math.min(left, innerWidth - right, top, innerHeight - bottom);
  });
  expect(gap, 'space for the 2px focus ring and its 2px offset').toBeGreaterThanOrEqual(4);
}

async function expectLocationDetails(page: Page, name: string, last: string) {
  const more = locationButton(page, name);
  await tabTo(page, more);
  await expectLocationFocus(more);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name, exact: true });
  const close = dialog.getByRole('button', { name: 'Close' });
  await expect(close).toBeFocused();
  const details = dialog.getByRole('listitem').locator('span');
  await expect(details).toHaveText(['A', '1', 'B', '1', 'C', '1', last, '1']);
  // Focusing Close can scroll right even before the list mounts. Measure before any clicks.
  expect(
    await dialog.evaluate((node) => [node.scrollLeft, node.scrollWidth - node.clientWidth]),
  ).toEqual([0, 0]);
  await expectTextFits(dialog.locator('h2, li span'));
  await expect(close).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('End');
  await expect(details.last()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expectLocationFocus(more);
}

async function expectLongLocations(page: Page) {
  // Let Tab bring the first button into view with just its bottom edge outside the viewport.
  const bottom = await locationButton(page, longName).evaluate(
    (button) => button.getBoundingClientRect().bottom,
  );
  await page.setViewportSize({ width: 320, height: Math.floor(bottom) - 1 });
  await expectLocationDetails(page, longName, 'D');
  await page.keyboard.press('Shift+Tab');
  await page.setViewportSize({ width: 320, height: 812 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expectTextFontLoaded(page);
  const badge = page.getByText(longLocation + ' (2)', { exact: true });
  await expect(badge).toBeVisible();
  await expectTextFits(badge);
  await expectLocationDetails(page, longName, 'D');
  await expectLocationDetails(page, 'Gin', longLocation);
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
  await expectLongLocations(guestPage);
  await guest.close();
});
