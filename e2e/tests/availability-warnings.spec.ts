import { expect, test, type Page } from '../support/test';
import { expectAccessible } from '../support/a11y';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { expectReadable } from '../support/contrast';
import type { Labels } from '../support/labels';
import { LANGUAGES, pickLanguage, type Language } from '../support/languages';
import { expectFitsScreen, expectTextFontLoaded } from '../support/layout';
import { clickAndSave, expectMenuItem } from '../support/menuEditor';

test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 812 } });

/** Problems of each kind a card, a row and the menu editor name before "+N more". */
const LISTED = 2;

interface Problem {
  name: string;
  /** Where the link of the resource leads. */
  path: string;
  /** None when the title says it all. */
  reason?: string;
}

interface Warning {
  title: string;
  problems: Problem[];
}

/**
 * A punch with a line missing for each reason and three resources running low, so that both
 * colours show "+N more", and a category whose preferred bottle is empty. One category holds
 * every bottle: each request counts in the API quota. The menu holds a second cocktail, without
 * a recipe, to move the punch around.
 */
async function createStockProblems(api: AdminApi) {
  const names = {
    recipe: uniqueName('Punch glacé des grandes tablées du dimanche'),
    other: uniqueName('Recette à écrire'),
    menu: uniqueName('Carte des longues soirées d’hiver'),
    section: uniqueName('À partager'),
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
  // 700 ml bottles: 0, 7, 70 and 105 ml left, 182 ml in the category. A glass takes 180 ml of it,
  // the 140 ml of the named bottles included (C-77), so the category allows a single serving.
  // The three low counts differ: the form lists them all, and each text must be unique there.
  const emptyRum = await createRum(names.emptyRum, 0);
  const oldRum = await createRum(names.oldRum, 1);
  const whiteRum = await createRum(names.whiteRum, 10);
  const amberRum = await createRum(names.amberRum, 15);

  const recipe = await api.createRecipe(names.recipe, [
    { sourceType: 'INGREDIENT', ingredientId: mint.id, quantity: 8, unit: 'feuille' },
    { sourceType: 'CATEGORY', categoryId: elderflower.id, quantity: 2, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: emptyRum.id, quantity: 4, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: oldRum.id, quantity: 4, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: whiteRum.id, quantity: 2, unit: 'cl' },
    { sourceType: 'BOTTLE', bottleId: amberRum.id, quantity: 4, unit: 'cl' },
    {
      sourceType: 'CATEGORY',
      categoryId: rums.id,
      preferredBottleIds: [emptyRum.id],
      quantity: 4,
      unit: 'cl',
    },
  ]);
  const other = await api.createRecipe(names.other, []);
  await api.createPublicMenu(names.menu, [recipe.id, other.id], names.section);

  const bottlePath = (id: number) => `/admin/bottles?edit=${id}`;
  const categoryPath = (id: number) => `/admin/bottles?newInCategory=${id}`;
  const warnings = (labels: Labels): Warning[] => [
    {
      title: labels.lowStock,
      problems: [
        { name: names.whiteRum, path: bottlePath(whiteRum.id), reason: labels.servingsLeft(3) },
        { name: names.amberRum, path: bottlePath(amberRum.id), reason: labels.servingsLeft(2) },
        { name: names.rums, path: categoryPath(rums.id), reason: labels.servingsLeft(1) },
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
    {
      title: labels.noPreferredBottle,
      problems: [{ name: names.rums, path: categoryPath(rums.id) }],
    },
  ];
  return { names, warnings };
}

/** The texts of a warning, in the order it shows them, its links being the first ones listed. */
function warningTexts(labels: Labels, { title, problems }: Warning, listed: number): string[] {
  const shown = problems.slice(0, listed);
  const more = problems.length - shown.length;
  return [
    title,
    ...shown.flatMap(({ name, reason }) => (reason ? [name, `— ${reason}`] : [name])),
    ...(more ? [labels.moreProblems(more)] : []),
  ];
}

/** Checks the texts, links and colours of each warning. Gives the background of each one. */
async function expectReadableWarnings(
  page: Page,
  labels: Labels,
  warnings: Warning[],
  listed = Infinity,
) {
  const boxes = warnings.map((warning) => ({
    box: page.getByText(warning.title, { exact: true }).locator('..'),
    paths: warning.problems.slice(0, listed).map(({ path }) => path),
    texts: warningTexts(labels, warning, listed),
  }));
  for (const { box, texts } of boxes) {
    for (const text of texts) await expect(box.getByText(text, { exact: true })).toBeVisible();
  }
  await expectAccessible(page);

  const backgrounds = [];
  for (const { box, paths, texts } of boxes) {
    const links = await box.getByRole('link').all();
    expect(await Promise.all(links.map((link) => link.getAttribute('href')))).toEqual(paths);
    backgrounds.push(await expectReadable(box, texts));
  }
  return backgrounds;
}

test('the stock warnings say why in a readable colour wherever the admin meets them', async ({
  page,
  request,
  labels: startLabels,
}) => {
  const { names, warnings } = await createStockProblems(new AdminApi(request));
  const recipeName = names.recipe;
  const start = LANGUAGES.find(({ labels }) => labels === startLabels)!;
  const other = LANGUAGES.find(({ labels }) => labels !== startLabels)!;

  const checkCocktails = async ({ labels }: Language) => {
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

  await pickLanguage(page, start, other);
  await checkCocktails(other);

  await page.getByRole('link', { name: other.labels.edit, exact: true }).click();
  const form = page.getByRole('heading', { level: 1, name: other.labels.editCocktail });
  await expect(form).toBeVisible();
  await expectReadableWarnings(page, other.labels, warnings(other.labels));
  await pickLanguage(page, other, start);
  await expectReadableWarnings(page, start.labels, warnings(start.labels));

  await page.getByRole('link', { name: names.menu, exact: true }).click();
  const editor = page.getByRole('heading', { level: 1, name: start.labels.editMenu });
  await expect(editor).toBeVisible();
  const checkEditor = async ({ labels }: Language, isHidden: boolean) => {
    const shown = warnings(labels);
    await expectReadableWarnings(page, labels, shown, LISTED);
    const listed = shown.flatMap((warning) => warningTexts(labels, warning, LISTED));
    const texts = [labels.cannotBeMade, ...listed, names.section];
    await expectMenuItem(page, labels, { name: recipeName, texts, isHidden });
  };
  await checkEditor(start, false);
  await pickLanguage(page, start, other);
  await checkEditor(other, false);

  await clickAndSave(page, other.labels.hideMenuItem(recipeName));
  await checkEditor(other, true);
  await pickLanguage(page, other, start);
  await checkEditor(start, true);

  // A hidden row keeps its actions, and what they save survives a reload
  const { moveUp, moveDown, hideMenuItem, showMenuItem } = start.labels;
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await clickAndSave(page, moveDown(recipeName));
  await page.reload();
  await expect(button(moveUp(recipeName))).toBeEnabled();
  await expect(button(moveDown(recipeName))).toBeDisabled();
  await expect(button(hideMenuItem(names.other))).toBeVisible();
  await clickAndSave(page, showMenuItem(recipeName));
  await expect(button(hideMenuItem(recipeName))).toBeVisible();
});

test('shortages reorder recipes when mint is switched off and back on', async ({
  page,
  request,
  labels,
}) => {
  const api = new AdminApi(request);
  const rum = uniqueName('Rum');
  const mint = uniqueName('Mint');
  const control = uniqueName('Apple');
  const affected = uniqueName('Breeze');
  const { id: categoryId } = await api.createCategory(rum);
  // Below the 30% alert threshold, but 140 ml still covers either recipe.
  await api.createBottle(uniqueName('Reserve'), categoryId, { remainingPercent: 20 });
  const { id: ingredientId } = await api.createIngredient(mint);
  const base = { sourceType: 'CATEGORY', categoryId, quantity: 2, unit: 'cl' } as const;
  await api.createRecipe(control, [base]);
  await api.createRecipe(affected, [
    base,
    { sourceType: 'INGREDIENT', ingredientId, quantity: 1, unit: 'feuille' },
  ]);

  const navigate = async (path: 'ingredients' | 'shortages') => {
    await page.getByRole('button', { name: labels.navigationMenu }).click();
    await page.locator(`aside a[href="/admin/${path}"]`).click();
  };
  await page.goto('/admin/shortages');
  const initialDocument = await page.evaluateHandle(() => document);
  const card = page.getByRole('article', { name: rum, exact: true });
  const recipes = card.getByRole('list').filter({ hasText: control });
  const checkCard = async (available: boolean) => {
    const order = available ? [control, affected] : [affected, control];
    await expect(recipes.getByRole('link')).toHaveText(order);
    const badge = recipes.getByText(labels.cannotBeMade, { exact: true });
    await expect(badge).toHaveCount(available ? 0 : 1);
    if (!available) {
      const first = recipes.getByRole('listitem').first();
      await expect(first.getByText(labels.cannotBeMade, { exact: true })).toBeVisible();
    }
  };

  await checkCard(true);
  const toggle = page.getByRole('switch', { name: mint, exact: true });
  for (const available of [false, true]) {
    await navigate('ingredients');
    await page.getByRole('searchbox', { name: 'Search ingredients' }).fill(mint);
    await expect(toggle).toHaveAttribute('aria-checked', String(!available));
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', String(available));
    await navigate('shortages');
    await checkCard(available);
    expect(await initialDocument.evaluate((first) => first === document)).toBe(true);
    // Even the first read would still be fresh without invalidation.
    expect(await page.evaluate(() => performance.now())).toBeLessThan(30_000);

    if (!available) {
      // The fixed notice can cover the last recipe on a narrow screen.
      const notice = page.locator('[data-toaster] [role="status"] p').filter({ hasText: mint });
      await expect(notice).toHaveCount(0);
      await expectTextFontLoaded(page);
      await recipes.scrollIntoViewIfNeeded();
      await expectAccessible(page);
      await expectFitsScreen(page);
      await expectReadable(recipes, [affected, labels.cannotBeMade, control]);
    }
  }
});
