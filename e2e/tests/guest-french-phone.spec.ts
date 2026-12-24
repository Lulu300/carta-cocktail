import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../support/test';
import { expectAccessible, seriousViolations } from '../support/a11y';
import { AdminApi, uniqueName } from '../support/api';
import { tabKey, tabTo } from '../support/keyboard';
import { countLines, expectFitsScreen, expectTextFontLoaded, writeText } from '../support/layout';
import { TIMING } from '../support/summary';

/** Always the same amount of data, so that the durations of two runs compare. */
const COCKTAILS = 12;

let menuName: string;
let menuPath: string;
let cocktailName: string;

test.beforeAll(async ({ request }) => {
  const api = new AdminApi(request);
  menuName = uniqueName('Carte');
  cocktailName = uniqueName('Le Grand Voyageur');
  // A unit that converts, so that the quantity has its arrow. The recipe page requests the units
  const { id } = await api.createCocktail(cocktailName, 'cl');
  const ids = [id];
  while (ids.length < COCKTAILS) ids.push((await api.createCocktail(uniqueName('Spritz'))).id);
  const { slug } = await api.createPublicMenu(menuName, ids, uniqueName('Classiques'));
  menuPath = `/menu/${slug}`;
});

async function timed(name: string, step: () => Promise<void>) {
  const start = performance.now();
  await step();
  const description = `${name} ${Math.round(performance.now() - start)} ms`;
  test.info().annotations.push({ type: TIMING, description });
}

/**
 * Beside a long quantity, the column of the names follows their longest word: the name wraps, the
 * quantity does not. This covers the current layout in each engine. It does not catch the fault of
 * E-91, seen in the system WebKit of macOS (22625.2.8.11.9): with the rule that caused it,
 * Playwright's WebKit on macOS lays out the same columns.
 */
async function expectNameWrapsBeforeQuantity(page: Page) {
  const list = page.locator('#recipe-card .quantity-list');
  const button = list.getByRole('term').getByRole('button');
  const quantity = button.locator('span').first();
  const name = list.getByRole('definition');
  // The button comes with the units, after the recipe. Its arrow takes a part of the row
  await expect(button.locator('svg')).toBeVisible();
  const recipe = await list.textContent();
  const texts: [Locator, string, number][] = [
    [quantity, '10 cuillères à soupe', 1],
    [name, 'Jus de pamplemousse', 2],
  ];
  const before: [Locator, string][] = [];
  try {
    for (const [element, text] of texts) before.push([element, await writeText(element, text)]);
    await expectTextFontLoaded(page);
    for (const [element, text, lines] of texts) {
      // The whole text, so that the lines counted are those of the words written above
      await expect(element).toHaveText(text, { useInnerText: true });
      expect(await countLines(element), `lines of "${text}"`).toBe(lines);
    }
    await expectFitsScreen(page);
  } finally {
    for (const [element, text] of before) await writeText(element, text);
  }
  expect(await list.textContent(), 'the recipe, as before').toBe(recipe);
}

test('a guest searches the French menu and comes back with the keyboard alone @matrix-only', async ({
  page,
  labels,
}) => {
  const search = page.getByRole('searchbox', { name: labels.search });
  const recipe = page.getByRole('heading', { level: 1, name: cocktailName });
  await timed('menu', async () => {
    await page.goto(menuPath);
    await expect(page.getByRole('heading', { level: 1, name: menuName })).toBeVisible();
  });
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

  await page.keyboard.press(tabKey(page));
  await expect(page.getByRole('link', { name: labels.skipToContent })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.keyboard.press(tabKey(page));
  await expect(search).toBeFocused();
  await page.keyboard.type('voyageur');

  await tabTo(page, page.getByRole('link', { name: cocktailName }));
  await timed('recipe', async () => {
    await page.keyboard.press('Enter');
    await expect(recipe).toBeVisible();
  });
  await expectFitsScreen(page);

  await tabTo(page, page.getByRole('link', { name: labels.backToMenu(menuName) }));
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('voyageur');
});

test('the French pages stay readable and named in each of their themes @matrix-only', async ({
  page,
  labels,
}) => {
  const main = page.getByRole('main');
  const toggle = page.getByRole('button', { name: labels.lightTheme });

  await page.goto(menuPath);
  await expect(main).toMatchAriaSnapshot(`
    - heading "${menuName}" [level=1]
    - searchbox "${labels.search}"
    - group "${labels.viewMode}":
      - button "${labels.gridView}"
    - switch "${labels.availableOnly}"
    - link /${cocktailName}/
  `);
  const names = await main.ariaSnapshot();
  await expectAccessible(page);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page);
  expect(await main.ariaSnapshot()).toBe(names);

  await page.getByRole('link', { name: cocktailName }).click();
  await expect(page.getByRole('heading', { level: 1, name: cocktailName })).toBeVisible();
  await expectAccessible(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expectAccessible(page);
  await expectNameWrapsBeforeQuantity(page);

  // The sign-in page has a single theme: it stays dark for a guest who picked the light one
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: labels.signInTitle })).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'light');
  await expectAccessible(page);
});

test('the checks catch an overflow, an unnamed button and a faint text @matrix-only', async ({
  page,
}) => {
  await page.goto(menuPath);
  await expect(page.getByRole('heading', { level: 1, name: menuName })).toBeVisible();
  await expectFitsScreen(page);
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('main').evaluate((main) => {
    main.insertAdjacentHTML(
      'beforeend',
      `<div id="witness" style="width: 400px; background: #fff">
        <button></button><p style="color: #ddd">Texte pâle</p>
      </div>`,
    );
  });
  await expect(expectFitsScreen(page)).rejects.toThrow(/width of the (page|content)/);
  expect(await seriousViolations(page)).toEqual([
    'button-name: #witness > button',
    'color-contrast: #witness > p',
  ]);

  await page.locator('#witness').evaluate((witness) => witness.remove());
  await expectFitsScreen(page);
  expect(await seriousViolations(page)).toEqual([]);
});
