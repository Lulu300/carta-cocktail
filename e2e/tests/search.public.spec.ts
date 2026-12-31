import type { Locator } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { expectAccessible } from '../support/a11y';
import { AdminApi, uniqueName } from '../support/api';
import { openFilteredMenu } from '../support/filteredMenu';
import { tabKey, tabTo } from '../support/keyboard';
import { expectFitsScreen, isFocusRingCovered } from '../support/layout';

test('a guest returns to the same filtered menu by link or browser history @matrix', async ({
  page,
  request,
  isMobile,
  labels,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const menu = await openFilteredMenu(page, request, labels);
  await expectFitsScreen(page);
  await menu.openRecipe();
  await expectFitsScreen(page);
  await menu.back.click();
  await menu.expectRestored();

  await menu.openRecipe();
  await page.goBack();
  await menu.expectRestored();

  await menu.search.fill('zzzz');
  await expect(page.getByText(labels.noResults('zzzz'))).toBeVisible();
  await expect(menu.result).toBeHidden();

  // The empty state offers a clear button too: the one of the field has a title
  await page.getByTitle(labels.clearSearch).click();
  await menu.excluded.click();
  await expect(menu.classicHeading).toBeVisible();
  await page.goBack();
  await expect(menu.search).toHaveValue('');
  await expect(menu.excluded).toBeVisible();
  await expect(menu.result).toBeVisible();
  await expect(menu.count).toBeHidden();
});

/**
 * Waits until the page has not scrolled for half a second. The section is marked as soon as its
 * link is used, before the jump: waiting for the mark would miss what the jump does to it.
 */
function pageAtRest(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let position = window.scrollY;
        let since = performance.now();
        const check = (now: number) => {
          if (window.scrollY !== position) [position, since] = [window.scrollY, now];
          if (now - since >= 500) resolve();
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
}

/** With text at 200%, the sticky bars cover the band of the screen that picks the section. */
async function expectReadableSectionMarked(page: Page, sections: Locator, name: string) {
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const link = sections.getByRole('button', { name });
  await link.focus();
  await page.keyboard.press('Enter');
  await pageAtRest(page);
  const title = (await page.getByRole('heading', { level: 2, name }).boundingBox())!;
  const bar = (await sections.locator('..').boundingBox())!;
  // Right under the bars: the jump did not stop short at the end of the page
  const gap = title.y - bar.y - bar.height;
  expect(gap).toBeGreaterThan(-1);
  expect(gap).toBeLessThan(16);
  await expect(link).toBeFocused();
  expect(await sections.locator('[aria-current="true"]').allTextContents()).toEqual([name]);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
    window.scrollTo({ top: 0 });
  });
}

test('a guest keeps the available cocktails, searches them and resets with the keyboard @matrix', async ({
  page,
  request,
  isMobile,
  labels,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const api = new AdminApi(request);
  const soldOut = ['Negroni', 'Gin Sour'].map(uniqueName);
  // Not in alphabetical order: the filter must keep the order of the admin
  const available = ['Spritz', 'Americano', 'Pisco Sour', 'Daiquiri'].map(uniqueName);
  const soldOutIds: number[] = [];
  for (const name of soldOut) soldOutIds.push((await api.createUnavailableCocktail(name)).id);
  const availableIds: number[] = [];
  for (const name of available) availableIds.push((await api.createCocktail(name)).id);
  const sectionName = uniqueName('Signatures');
  const nextSectionName = uniqueName('Classics');
  const { slug } = await api.createPublicMenu(
    uniqueName('Available'),
    [...soldOutIds, ...availableIds],
    { [sectionName]: soldOutIds, [nextSectionName]: availableIds },
  );

  await page.goto(`/menu/${slug}`);
  const filter = page.getByRole('switch', { name: labels.availableOnly });
  const search = page.getByRole('searchbox', { name: labels.search });
  const recipes = page.getByTestId(/^public-cocktails-/).getByRole('link');
  const section = page.getByRole('heading', { name: sectionName });
  await expect(filter).not.toBeChecked();
  await expect(recipes).toContainText([...soldOut, ...available]);
  await expect(section).toBeVisible();
  const sections = page.getByRole('main').getByRole('navigation');
  await expectReadableSectionMarked(page, sections, nextSectionName);

  await search.focus();
  await tabTo(page, filter);
  await page.keyboard.press('Space');
  const expectAvailable = async () => {
    await expect(filter).toBeChecked();
    await expect(recipes).toContainText(available);
    await expect(recipes).toHaveCount(available.length);
    await expect(section).toBeHidden();
    await expect(page.getByText(labels.results(4), { exact: true })).toBeVisible();
    await expectFitsScreen(page);
  };
  await expectAvailable();
  const views = page.getByRole('group', { name: labels.viewMode });
  await views.getByRole('button', { pressed: false }).click();
  await expectAvailable();

  await recipes.first().click();
  await expect(page.getByRole('heading', { level: 1, name: available[0] })).toBeVisible();
  await page.goBack();
  await expectAvailable();

  await search.fill(soldOut[0]!);
  await expect(page.getByText(labels.noResults(soldOut[0]!))).toBeVisible();
  await expect(page.getByText(labels.results(0), { exact: true })).toBeVisible();
  await expectFitsScreen(page);
  await expectAccessible(page);
  await tabTo(page, page.getByRole('button', { name: labels.showWholeMenu }));
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(filter).not.toBeChecked();
  await expect(filter).toBeFocused();
  await expect(recipes).toHaveCount(soldOut.length + available.length);

  // Back to the switch while the sticky toolbar covers its top: it comes out, focus ring included
  await recipes.first().focus();
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight }));
  const [{ y: top }, links] = [(await filter.boundingBox())!, (await sections.boundingBox())!];
  await page.evaluate((y) => window.scrollBy({ top: y }), top - links.y - links.height);
  expect(await isFocusRingCovered(filter)).toBe(true);
  await page.keyboard.press(`Shift+${tabKey(page)}`);
  await expect(filter).toBeFocused();
  await expect.poll(() => isFocusRingCovered(filter)).toBe(false);

  await page.goto(`/menu/${slug}/cocktail/${soldOutIds[0]}`);
  await expect(page.getByRole('heading', { level: 1, name: soldOut[0] })).toBeVisible();
  await expect(page.getByText(labels.unavailable)).toBeVisible();
});

test('direct links to this menu or another menu start without a previous filter', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const name = uniqueName('Mojito');
  const recipe = await api.createCocktail(name);
  const firstName = uniqueName('First');
  const first = await api.createPublicMenu(firstName, [recipe.id]);
  const second = await api.createPublicMenu(uniqueName('Second'), [recipe.id]);
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });
  // A direct visit to the current address may keep the browser state of a pushed entry.
  await page.goto('/');
  await page.getByRole('link', { name: firstName }).click();
  await search.fill('mojito');
  await page.goto(`/menu/${first.slug}`);
  await expect(search).toHaveValue('');

  for (const prefix of ['Menu', '%6Denu']) {
    const path = `/${prefix}/${first.slug}`;
    await page.goto(path);
    await search.fill('mojito');
    await expect(page.getByText('1 result', { exact: true })).toBeVisible();
    await page.goto(path);
    await expect(search).toHaveValue('');
  }

  await search.fill('mojito');
  await page.reload();
  await expect(search).toHaveValue('mojito');
  for (const { slug } of [first, second]) {
    await search.fill('mojito');
    await expect(page.getByText('1 result', { exact: true })).toBeVisible();
    await page.goto(`/menu/${slug}`);
    await expect(search).toHaveValue('');
    await expect(page.getByText('1 result', { exact: true })).toBeHidden();
  }

  await search.fill('mojito');
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  // Reopening this recipe directly must also discard its previous "from menu" state.
  await page.goto(`/menu/${second.slug}/cocktail/${recipe.id}`);
  await page.getByRole('link', { name: 'Back to menu' }).click();
  await expect(page).toHaveURL(`/menu/${second.slug}`);
  await expect(search).toHaveValue('');
});

test('a guest can return to a search with session storage blocked', async ({ page, request }) => {
  const api = new AdminApi(request);
  const name = uniqueName('Paloma');
  const recipe = await api.createCocktail(name);
  const menu = await api.createPublicMenu(uniqueName('No storage'), [recipe.id]);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError');
      },
    });
  });
  await page.goto(`/menu/${menu.slug}`);
  await page.getByRole('button', { name: 'Light theme' }).click();
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });
  await search.fill('paloma');
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue('paloma');
  await expect(page.getByText('1 result', { exact: true })).toBeVisible();
});

test('a second direct visit leaves the earlier search and position intact', async ({
  page,
  request,
  labels,
}) => {
  const menu = await openFilteredMenu(page, request, labels);
  await menu.openRecipe();

  await page.goto(menu.path);
  await expect(menu.search).toHaveValue('');
  await menu.search.fill('mojito');
  await expect(page.getByText('1 result', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(menu.recipe).toBeVisible();
  await page.getByRole('link', { name: /^Back to menu/ }).click();

  await menu.expectRestored();
});

async function skipHeader(page: Page) {
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(/#main-content$/);
}

test('skipping the header preserves each search and the recipe return link', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const name = uniqueName('Paloma');
  const menuName = uniqueName('Keyboard');
  const recipe = await api.createCocktail(name);
  await api.createPublicMenu(menuName, [recipe.id]);
  const search = page.getByRole('searchbox', { name: 'Search recipes...' });

  await page.goto('/');
  await page.getByRole('link', { name: menuName }).click();
  await skipHeader(page);
  await search.fill('lime');
  await page.getByRole('banner').getByRole('link').click();
  await page.getByRole('link', { name: menuName }).click();
  await search.fill('paloma');
  await skipHeader(page);
  await expect(search).toHaveValue('paloma');
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await skipHeader(page);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await expect(search).toHaveValue('paloma');
  await expect(page.getByText('1 result', { exact: true })).toBeVisible();
});
