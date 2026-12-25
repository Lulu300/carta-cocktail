import type { Response } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { expectAccessible } from '../support/a11y';
import { expectFitsScreen } from '../support/layout';
import type { Labels } from '../support/labels';

test.use({ storageState: ADMIN_STATE_FILE });

/** Clicks a button of the editor and returns the answer to the list it sent. */
async function clickAndRead(page: Page, button: string): Promise<Response> {
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' && /\/api\/menus\/\d+$/.test(response.url()),
  );
  await page.getByRole('button', { name: button, exact: true }).click();
  return answered;
}

/** The click was refused: the page says which one, shows the current state, and waits. */
async function expectConflict(page: Page, labels: Labels, action: string): Promise<void> {
  const conflict = page.getByRole('group', { name: labels.menuChangedElsewhere });
  await expect(conflict).toContainText(labels.changeNotSaved(action));
  await expect(conflict).toContainText(labels.currentStateShown);
}

test('two tabs change the same menu: no change is lost, and a refused one is made again @matrix', async ({
  page: first,
  context,
  request,
  labels,
}) => {
  const api = new AdminApi(request);
  const negroni = uniqueName('Negroni');
  const spritz = uniqueName('Spritz');
  // The editor lists them all, whether the bar can make them or not
  const ids = [];
  for (const name of [negroni, spritz]) ids.push((await api.createUnavailableCocktail(name)).id);
  const menu = await api.createPublicMenu(uniqueName('Shared'), ids);
  // Read by every admin page, and not checked here: two tabs would count them twice in the quota
  await context.route('**/api/shortages', (route) => route.fulfill({ json: [] }));
  await context.route('**/api/availability/cocktails', (route) => route.fulfill({ json: {} }));
  await context.route('**/api/system/upgrade-notice', (route) => route.fulfill({ json: null }));
  const second = await context.newPage();
  for (const tab of [first, second]) {
    await tab.goto(`/admin/menus/${menu.id}`);
    await expect(tab.getByRole('button', { name: labels.hideMenuItem(negroni) })).toBeVisible();
  }
  const button = (tab: Page, name: string) => tab.getByRole('button', { name, exact: true });
  const makeAgain = labels.makeChangeAgain;

  // The second tab hides a cocktail in the order it read, which the first one has just changed
  expect((await clickAndRead(first, labels.moveUp(spritz))).status()).toBe(200);
  expect((await clickAndRead(second, labels.hideMenuItem(negroni))).status()).toBe(409);
  await expectConflict(second, labels, labels.hideAction(negroni));
  await expect(button(second, labels.moveUp(spritz))).toBeDisabled();
  await expect(button(second, labels.hideMenuItem(negroni))).toBeVisible();
  await expectFitsScreen(second);
  await expectAccessible(second);
  expect((await clickAndRead(second, makeAgain)).status()).toBe(200);
  await expect(button(second, labels.showMenuItem(negroni))).toBeVisible();
  await expect(button(second, makeAgain)).toHaveCount(0);

  // The other way round: a sort from a page that still shows this cocktail to guests
  expect((await clickAndRead(first, labels.moveDown(spritz))).status()).toBe(409);
  await expectConflict(first, labels, labels.moveDown(spritz));
  await expect(button(first, labels.showMenuItem(negroni))).toBeVisible();
  const saved = await clickAndRead(first, makeAgain);
  expect(saved.status()).toBe(200);
  await expect(button(first, labels.moveDown(spritz))).toBeDisabled();

  // Still hidden, though both lists of the first tab were made while it was visible there
  expect(await saved.json()).toMatchObject({
    cocktails: [
      { cocktailId: ids[0], isHidden: true },
      { cocktailId: ids[1], isHidden: false },
    ],
  });
});
