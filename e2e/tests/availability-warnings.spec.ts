import type AxeCore from 'axe-core';
import type { Locator } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { expectAccessible } from '../support/a11y';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { labelsFor, type Labels } from '../support/labels';

test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 812 } });

/** WCAG AA for a text of this size. */
const MINIMUM_CONTRAST = 4.5;
/** Problems of each kind a card, a row and the menu editor name before "+N more". */
const LISTED = 2;

interface Problem {
  name: string;
  /** Where the link of the resource leads. */
  path: string;
  reason: string;
}

interface Warning {
  title: string;
  problems: Problem[];
}

/**
 * A punch with a line missing for each reason and three resources running low, so that both
 * colours show "+N more". One category holds every bottle: each request counts in the API quota.
 */
async function createStockProblems(api: AdminApi) {
  const names = {
    recipe: uniqueName('Punch glacé des grandes tablées du dimanche'),
    menu: uniqueName('Carte des longues soirées d’hiver'),
    mint: uniqueName('Feuilles de menthe poivrée du jardin'),
    elderflower: uniqueName('Liqueur de fleurs de sureau artisanale'),
    rums: uniqueName('Rhum agricole de la Martinique'),
    emptyRum: uniqueName('Rhum épicé à la vanille de Madagascar'),
    oldRum: uniqueName('Rhum vieux élevé douze ans en fût de chêne'),
    whiteRum: uniqueName('Rhum blanc de plantation à 55 degrés'),
    amberRum: uniqueName('Rhum ambré de la distillerie du Simon'),
  };
  const mint = await api.createUnavailableIngredient(names.mint);
  const elderflower = await api.createCategory(names.elderflower);
  const rums = await api.createCategory(names.rums);
  const createRum = (name: string, remainingPercent: number) =>
    api.createBottle(name, rums.id, { remainingPercent });
  // 700 ml bottles: 0, 7, 70 and 105 ml left, 182 ml in the category
  const emptyRum = await createRum(names.emptyRum, 0);
  const oldRum = await createRum(names.oldRum, 1);
  const whiteRum = await createRum(names.whiteRum, 10);
  const amberRum = await createRum(names.amberRum, 15);

  const recipe = await api.createRecipe(names.recipe, [
    { sourceType: 'INGREDIENT', ingredientId: mint.id, quantity: 8, unit: 'feuille' },
    { sourceType: 'CATEGORY', categoryId: elderflower.id, quantity: 2, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: emptyRum.id, quantity: 4, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: oldRum.id, quantity: 4, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: whiteRum.id, quantity: 4, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: amberRum.id, quantity: 4, unit: 'cl' },
    { sourceType: 'CATEGORY', categoryId: rums.id, quantity: 6, unit: 'cl' },
  ]);
  await api.createPublicMenu(names.menu, [recipe.id]);

  const bottlePath = (id: number) => `/admin/bottles?edit=${id}`;
  const categoryPath = (id: number) => `/admin/bottles?newInCategory=${id}`;
  const warnings = (labels: Labels): Warning[] => [
    {
      title: labels.lowStock,
      problems: [
        { name: names.whiteRum, path: bottlePath(whiteRum.id), reason: labels.servingsLeft(1) },
        { name: names.amberRum, path: bottlePath(amberRum.id), reason: labels.servingsLeft(2) },
        { name: names.rums, path: categoryPath(rums.id), reason: labels.servingsLeft(3) },
      ],
    },
    {
      title: labels.missing,
      problems: [
        { name: names.mint, path: '/admin/ingredients', reason: labels.markedUnavailable },
        { name: names.elderflower, path: categoryPath(elderflower.id), reason: labels.noBottle },
        { name: names.emptyRum, path: bottlePath(emptyRum.id), reason: labels.emptyBottle },
        { name: names.oldRum, path: bottlePath(oldRum.id), reason: labels.notEnough },
      ],
    },
  ];
  return { recipeName: names.recipe, menuName: names.menu, warnings };
}

/**
 * Every text of a warning with the contrast axe computed for it, once `expectAccessible` has
 * loaded axe in the page. A text axe skipped, found hidden or could not decide has no contrast:
 * `expectAccessible` alone would let all three through.
 */
function textContrasts(box: Locator) {
  return box.evaluate(async (element) => {
    const { axe } = window as unknown as { axe: typeof AxeCore };
    const { passes, violations } = await axe.run(document, {
      runOnly: ['color-contrast'],
      elementRef: true,
    });
    const nodes = [...passes, ...violations].flatMap((rule) => rule.nodes);
    const hasOwnText = (candidate: Element) =>
      [...candidate.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
    return [...element.querySelectorAll('*')].filter(hasOwnText).map((text) => {
      const data = nodes.find((node) => node.element === text)?.any[0]?.data as
        { contrastRatio?: number; bgColor?: string } | undefined;
      return {
        text: text.textContent?.trim(),
        contrast: data?.contrastRatio,
        background: data?.bgColor,
      };
    });
  });
}

/** Checks the texts, links and colours of each warning. Gives the background of each one. */
async function expectReadableWarnings(
  page: Page,
  labels: Labels,
  warnings: Warning[],
  listed = Infinity,
) {
  const boxes = warnings.map(({ title, problems }) => {
    const shown = problems.slice(0, listed);
    const more = problems.length - shown.length;
    const texts = shown.flatMap(({ name, reason }) => [name, `— ${reason}`]);
    return {
      box: page.getByText(title, { exact: true }).locator('..'),
      paths: shown.map(({ path }) => path),
      texts: [title, ...texts, ...(more ? [labels.moreProblems(more)] : [])],
    };
  });
  for (const { box, texts } of boxes) {
    for (const text of texts) await expect(box.getByText(text, { exact: true })).toBeVisible();
  }
  await expectAccessible(page);

  const backgrounds = [];
  for (const { box, paths, texts } of boxes) {
    const links = await box.getByRole('link').all();
    expect(await Promise.all(links.map((link) => link.getAttribute('href')))).toEqual(paths);
    const measured = await textContrasts(box);
    expect(measured.map(({ text }) => text)).toEqual(texts);
    expect(measured.filter(({ contrast }) => !(contrast && contrast >= MINIMUM_CONTRAST))).toEqual(
      [],
    );
    backgrounds.push(measured[0]?.background);
  }
  return backgrounds;
}

const LANGUAGES = [
  { code: 'en', name: 'English (US)', labels: labelsFor('en') },
  { code: 'fr', name: 'Français', labels: labelsFor('fr') },
];

test('the stock warnings say why in a readable colour wherever the admin meets them', async ({
  page,
  request,
  labels: startLabels,
}) => {
  const { recipeName, menuName, warnings } = await createStockProblems(new AdminApi(request));
  const start = LANGUAGES.find(({ labels }) => labels === startLabels)!;
  const other = LANGUAGES.find(({ labels }) => labels !== startLabels)!;
  // Picked in the page: loading it again would add about 7 requests to the 24 of this journey
  const pickLanguage = async (from: typeof start, to: typeof start) => {
    await page.getByRole('button', { name: from.labels.changeLanguage }).click();
    await page.getByRole('menuitemradio', { name: to.name, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', to.code);
  };

  const checkCocktails = async ({ labels }: typeof start) => {
    await page.getByRole('button', { name: labels.gridView }).click();
    await expectReadableWarnings(page, labels, warnings(labels), LISTED);
    await page.getByRole('button', { name: labels.listView }).click();
    const plain = await expectReadableWarnings(page, labels, warnings(labels), LISTED);

    await page.getByRole('button', { name: labels.batchExport }).click();
    await page.getByRole('checkbox', { name: recipeName, exact: true }).check();
    // Away from the row, which a hover raises like a selection
    await page.mouse.move(0, 0);
    const selected = await expectReadableWarnings(page, labels, warnings(labels), LISTED);
    for (const [index, background] of selected.entries()) expect(background).not.toBe(plain[index]);
    await page.getByRole('button', { name: labels.cancel, exact: true }).click();
  };

  await page.goto('/admin/cocktails');
  await page.getByRole('searchbox', { name: start.labels.searchCocktails }).fill(recipeName);
  await checkCocktails(start);

  // The name of a resource stands out from its reason without relying on the colour
  const { name, reason } = warnings(start.labels)[0]!.problems[0]!;
  const link = page.getByRole('link', { name, exact: true });
  await expect(link).toHaveCSS('font-weight', '500');
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  const reasonText = page.getByText(`— ${reason}`, { exact: true });
  await expect(reasonText).toHaveCSS('font-weight', '400');
  await expect(reasonText).toHaveCSS('text-decoration-line', 'none');

  await pickLanguage(start, other);
  await checkCocktails(other);

  await page.getByRole('link', { name: other.labels.edit, exact: true }).click();
  const form = page.getByRole('heading', { level: 1, name: other.labels.editCocktail });
  await expect(form).toBeVisible();
  await expectReadableWarnings(page, other.labels, warnings(other.labels));
  await pickLanguage(other, start);
  await expectReadableWarnings(page, start.labels, warnings(start.labels));

  await page.getByRole('link', { name: menuName, exact: true }).click();
  const editor = page.getByRole('heading', { level: 1, name: start.labels.editMenu });
  await expect(editor).toBeVisible();
  // A visible row: a hidden one is faded as a whole (E-94). Its button comes after axe, which
  // must be the one to refuse a name without the text shown.
  const checkEditor = async ({ labels }: typeof start) => {
    await expectReadableWarnings(page, labels, warnings(labels), LISTED);
    const name = labels.hideMenuItem(recipeName);
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  };
  await checkEditor(start);
  await pickLanguage(start, other);
  await checkEditor(other);
});
