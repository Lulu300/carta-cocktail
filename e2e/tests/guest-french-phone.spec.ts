import { expect, test, type Page } from '../support/test';
import { expectAccessible, seriousViolations } from '../support/a11y';
import { AdminApi, uniqueName } from '../support/api';
import { expectFitsScreen } from '../support/layout';
import { TIMING } from '../support/summary';
import type { Locator } from '@playwright/test';

/** Always the same amount of data, so that the durations of two runs compare. */
const COCKTAILS = 12;

let menuName: string;
let menuPath: string;
let cocktailName: string;

test.beforeAll(async ({ request }) => {
  const api = new AdminApi(request);
  menuName = uniqueName('Carte');
  cocktailName = uniqueName('Le Grand Voyageur');
  const { id } = await api.createCocktail(cocktailName);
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

/** WebKit on macOS keeps links out of the Tab order by default: Option+Tab goes through them. */
function tabKey(page: Page) {
  const isWebKit = page.context().browser()?.browserType().name() === 'webkit';
  return isWebKit && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
}

/** Presses Tab until the element has the focus, as a guest without a pointer does. */
async function tabTo(page: Page, target: Locator, limit = 10) {
  const isFocused = () => target.evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses < limit && !(await isFocused()); presses++) {
    await page.keyboard.press(tabKey(page));
  }
  await expect(target).toBeFocused();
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
