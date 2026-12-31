import { crc32 } from 'node:zlib';
import type { Locator } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, adminToken, uniqueName } from '../support/api';
import { tabKey } from '../support/keyboard';
import { expectFitsScreen } from '../support/layout';

test.use({ storageState: ADMIN_STATE_FILE });

function trackConfirmations(page: Page) {
  const posts: unknown[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/cocktails/import/confirm'
    ) {
      posts.push(request.postDataJSON());
    }
  });
  return posts;
}

/** Revisit the same choices at both widths without another preview or import. */
async function checkDoubleClickNext(
  page: Page,
  summary: string,
  posts: unknown[],
  previous: number,
) {
  const dialog = page.getByRole('dialog');
  const next = dialog.getByRole('button', { name: 'Next' });
  const desktop = page.viewportSize()!;
  for (const size of [{ width: 375, height: 667 }, desktop]) {
    await page.setViewportSize(size);
    expect(posts).toHaveLength(previous);
    // Both clicks use the same point, even when the new button no longer covers it.
    await next.dblclick();
    const region = dialog.getByRole('region', { name: summary, exact: true });
    await expect(region).toBeFocused();
    await expect(region).toBeInViewport();
    await expect(region.getByRole('button', { name: 'Confirm import' })).toBeEnabled();
    await expectFitsScreen(page);
    expect(posts).toHaveLength(previous);
    await region.getByRole('button', { name: 'Back' }).click();
  }
}

test('recipe import accepts a unique bottle match and requires a choice between namesakes and for a moved preference', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const posts = trackConfirmations(page);
  const rum = uniqueName('Rum');
  const syrup = uniqueName('Syrup');
  const brand = uniqueName('Maison');
  const rumCategory = await api.createCategory(rum);
  const syrupCategory = await api.createCategory(syrup, 'SYRUP');
  const bottle = await api.createBottle(brand, rumCategory.id);
  const [replacement, preferred] = await api.createBottles(brand, syrupCategory.id, 2);

  // Not in stock: the file alone says that it no longer belongs to the category of its row
  const moved = uniqueName('Moved');
  const recipe = {
    version: 1,
    cocktail: {
      name: uniqueName('Punch'),
      ingredients: [
        {
          sourceType: 'BOTTLE',
          sourceName: brand,
          sourceDetail: { categoryName: rum },
          quantity: 3,
          unit: { abbreviation: 'cl' },
        },
        {
          sourceType: 'CATEGORY',
          sourceName: syrup,
          sourceDetail: { type: 'SYRUP' },
          quantity: 1,
          unit: { abbreviation: 'cl' },
          preferredBottles: [
            { name: brand, categoryName: syrup },
            { name: moved, categoryName: rum },
          ],
        },
        {
          sourceType: 'CATEGORY',
          sourceName: syrup,
          sourceDetail: { type: 'SYRUP' },
          quantity: 2,
          unit: { abbreviation: 'cl' },
          preferredBottles: [{ name: moved, categoryName: rum }],
        },
      ],
      instructions: [],
    },
  };
  await page.goto('/admin/cocktails');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expectStepFocus(page, 'Choose a file');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'recipe.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(recipe)),
  });
  const next = dialog.getByRole('button', { name: 'Next' });
  await next.click();
  await expectStepFocus(page, 'Check the ingredients');
  await expect(dialog.getByRole('button', { name: /Row 1.*Match found/ })).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: /Row 2, preference 1.*Choice required/ }),
  ).toBeVisible();
  await expect(next).toBeDisabled();
  const choice = dialog.getByLabel('Existing entry');
  await expect(choice).toHaveValue('');
  await tabInDialogTo(page, choice);
  await choice.selectOption(String(preferred.id));

  // The same moved bottle on two rows takes two choices, made from the keyboard
  const replaced = dialog.getByRole('button', { name: /Row 2, preference 2/ });
  const removed = dialog.getByRole('button', { name: /Row 3, preference 1/ });
  await expect(replaced).toContainText('Choice required');
  await expect(removed).toContainText('Choice required');
  await expect(dialog.getByText(/as the category of row 3/)).toBeVisible();
  await expect(next).toBeDisabled();
  await tabInDialogTo(page, replaced);
  // The namesakes above can come from the preview before the stock list arrives.
  const useExisting = replaced
    .locator('..')
    .getByRole('button', { name: 'Use existing', exact: true });
  await expect(useExisting).toBeEnabled();
  await expect(replaced).toBeFocused();
  await page.keyboard.press(tabKey(page));
  await expect(useExisting).toBeFocused();
  await page.keyboard.press('Enter');
  const substitute = dialog.getByLabel('Existing entry').last();
  await expect(substitute).toHaveValue('');
  await tabInDialogTo(page, substitute);
  // The keys of a native list depend on the system: Playwright sets its option
  await substitute.selectOption(String(replacement.id));
  await expect(replaced).toContainText('Choice made');
  await expect(next).toBeDisabled();
  const remove = dialog.getByRole('button', { name: 'Remove the preference' }).last();
  await tabInDialogTo(page, remove);
  await page.keyboard.press('Space');
  await expect(removed).toContainText('Choice made');
  await expect(remove).toBeFocused();
  await tabInDialogTo(page, next);
  await checkDoubleClickNext(page, 'Confirm', posts, 0);
  await next.click();
  const confirm = dialog.getByRole('button', { name: 'Confirm import' });
  await expectStepFocus(page, 'Confirm', confirm);
  expect(posts).toHaveLength(0);
  await confirm.click();

  const edit = dialog.getByRole('link', { name: 'Edit cocktail' });
  await expect(edit).toBeVisible();
  await expectStepFocus(page, 'Cocktail imported successfully!', edit);
  expect(posts).toMatchObject([
    {
      recipe,
      resolutions: {
        bottleOccurrences: {
          0: { existingId: bottle.id },
          '1/0': { existingId: preferred.id },
          '1/1': { existingId: replacement.id },
          '2/0': { action: 'skip' },
        },
      },
    },
  ]);
  const path = await edit.getAttribute('href');
  const saved = await request.get(path!.replace('/admin/', '/api/'), {
    headers: { Authorization: `Bearer ${adminToken()}` },
  });
  expect(saved.ok()).toBe(true);
  const { ingredients }: { ingredients: { preferredBottles: { bottleId: number }[] }[] } =
    await saved.json();
  expect(ingredients).toMatchObject([
    { bottleId: bottle.id, quantity: 3 },
    { categoryId: syrupCategory.id, quantity: 1 },
    { categoryId: syrupCategory.id, quantity: 2 },
  ]);
  // The API gives the lines in order, but not the preferred bottles of a line
  const sorted = (ids: number[]) => ids.toSorted((a, b) => a - b);
  expect(
    ingredients.map(({ preferredBottles }) =>
      sorted(preferredBottles.map(({ bottleId }) => bottleId)),
    ),
  ).toEqual([[], sorted([preferred.id, replacement.id]), []]);
});

/** A ZIP archive of uncompressed JSON files, in the order given. */
function zipOf(files: Record<string, unknown>): Buffer {
  const entries: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, value] of Object.entries(files)) {
    const fileName = Buffer.from(name);
    const content = Buffer.from(JSON.stringify(value));
    // Fields shared by both headers, from "version needed" to "extra field length"
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt32LE(crc32(content), 10);
    common.writeUInt32LE(content.length, 14);
    common.writeUInt32LE(content.length, 18);
    common.writeUInt16LE(fileName.length, 22);
    const entry = Buffer.concat([Buffer.from('PK\x03\x04'), common, fileName, content]);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    directory.push(
      Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), common, rest, fileName]),
    );
    entries.push(entry);
    offset += entry.length;
  }
  const directorySize = directory.reduce((size, header) => size + header.length, 0);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4);
  end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(directorySize, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...entries, ...directory, Buffer.from('PK\x05\x06'), end]);
}

/** Check the new screen before any key could bring lost focus back into the dialog. */
async function expectStepFocus(page: Page, name: string, forwardTo?: Locator) {
  const dialog = page.getByRole('dialog');
  const step = dialog.getByRole('region', { name, exact: true });
  await expect(step).toBeFocused();
  await expect(step).toBeInViewport();
  if (forwardTo) await tabInDialogTo(page, forwardTo);
  await tabInDialogTo(
    page,
    dialog.getByRole('button', { name: 'Close', exact: true }).first(),
    'backward',
  );
}

/** Every stop up to the target must belong to this dialog, in either direction. */
async function tabInDialogTo(
  page: Page,
  target: Locator,
  direction: 'forward' | 'backward' = 'forward',
) {
  const dialog = page.getByRole('dialog');
  const readFocus = () =>
    dialog.evaluate((modal) => {
      const element = document.activeElement;
      if (!element || element === document.body) return { element: 'BODY', inDialog: false };
      const name = element.getAttribute('aria-label') ?? element.textContent ?? '';
      return {
        element: `${element.tagName} ${name.trim().slice(0, 60)}`.trim(),
        inDialog: document.hasFocus() && modal.contains(element),
      };
    });
  const key = direction === 'backward' ? `Shift+${tabKey(page)}` : tabKey(page);
  const isFocused = () => target.evaluate((element) => element === document.activeElement);
  const stops: string[] = [];
  while (stops.length < 20 && !(await isFocused())) {
    await page.keyboard.press(key);
    const { element, inDialog } = await readFocus();
    stops.push(element);
    expect(inDialog, `${key} left the dialog. Stops: ${stops.join(' > ')}`).toBe(true);
  }
  await expect(target).toBeFocused();
}

test('refreshing a recipe of a batch asks again for the bottle in doubt and keeps the other choices', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const posts = trackConfirmations(page);
  const rum = await api.createCategory(uniqueName('Rum'));
  const brand = uniqueName('Maison');
  const reserve = uniqueName('Reserve');
  const original = await api.createBottle(brand, rum.id);
  const single = uniqueName('Single');
  const soldOut = await api.createBottle(single, rum.id);

  // No category of the stock has this name: the admin picks the destination
  const cane = uniqueName('Cane');
  const line = (sourceName: string) => ({
    sourceType: 'BOTTLE',
    sourceName,
    sourceDetail: { categoryName: cane },
    quantity: 3,
    unit: { abbreviation: 'cl' },
  });
  const recipe = (name: string, ingredients: unknown[]) => ({
    version: 1,
    cocktail: { name, ingredients, instructions: [] },
  });
  const punch = uniqueName('Punch');
  const water = uniqueName('Water');
  const sour = uniqueName('Sour');
  await page.goto('/admin/cocktails');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expectStepFocus(page, 'Choose a file');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'recipes.zip',
    mimeType: 'application/zip',
    buffer: zipOf({
      '1.json': recipe(water, []),
      '2.json': recipe(punch, [line(brand), line(reserve)]),
      '3.json': recipe(sour, [line(single)]),
    }),
  });
  const next = dialog.getByRole('button', { name: 'Next' });
  const confirm = dialog.getByRole('button', { name: 'Confirm import' });
  await next.click();
  await expect(dialog.getByText('No dependencies to resolve')).toBeVisible();
  await expectStepFocus(page, `Check the ingredients · Importing 1 of 3: ${water}`, next);
  const firstSummary = `Confirm · Importing 1 of 3: ${water}`;
  await checkDoubleClickNext(page, firstSummary, posts, 0);
  await next.click();
  await expectStepFocus(page, firstSummary, confirm);
  expect(posts).toHaveLength(0);
  await confirm.click();

  const second = `Importing 2 of 3: ${punch}`;
  const maison = dialog.getByRole('button', { name: new RegExp(`^${brand} .*Row 1`) });
  await expect(maison).toContainText('To create');
  await expectStepFocus(page, `Check the ingredients · ${second}`, maison);
  expect(posts).toEqual([
    {
      recipe: recipe(water, []),
      resolutions: { units: {}, ingredients: {}, categories: {}, bottleOccurrences: {} },
    },
  ]);
  await dialog.getByRole('button', { name: 'Use existing' }).first().click();
  await dialog.getByLabel('Existing entry').first().selectOption(String(rum.id));
  await expect(maison).toContainText('Match found');
  await maison.click();
  await expect(maison).toHaveAttribute('aria-expanded', 'false');
  await dialog.getByLabel(/Capacity/).fill('800');
  await checkDoubleClickNext(page, `Confirm · ${second}`, posts, 1);
  await next.click();
  await expectStepFocus(page, `Confirm · ${second}`, confirm);

  // The stock changes between the preview and the confirmation
  const namesake = await api.createBottle(brand, rum.id);
  expect(posts).toHaveLength(1);
  await confirm.click();
  const refresh = dialog.getByRole('button', { name: 'Refresh matches' });
  await expect(refresh).toBeVisible();
  await expectStepFocus(page, `Import error · ${second}`);
  expect(posts).toHaveLength(2);
  const expectedPunch = (bottleId: number) => ({
    recipe: recipe(punch, [line(brand), line(reserve)]),
    resolutions: {
      categories: { [cane.toLowerCase()]: { existingId: rum.id } },
      bottleOccurrences: {
        0: { existingId: bottleId },
        1: { data: { name: reserve, capacityMl: 800 } },
      },
    },
  });
  expect(posts[1]).toMatchObject(expectedPunch(original.id));
  const mappedBottle = dialog.getByRole('listitem').filter({ hasText: brand });
  const sameDialog = await dialog.elementHandle();
  /** Refresh after a refusal, and reach the summary with the old match before the stock arrives. */
  const refreshUpToSummary = async (
    progress: string,
    row: Locator,
    summaryLine: Locator,
    matchId: number,
  ) => {
    const sent = posts.length;
    // Hold just this read. The new preview can still use the cached, unique match.
    let releaseStock!: () => void;
    const held = new Promise<void>((resolve) => {
      releaseStock = resolve;
    });
    await page.route(
      '**/api/bottles',
      async (route) => {
        await held;
        await route.continue();
      },
      { times: 1 },
    );
    try {
      await tabInDialogTo(page, refresh);
      await Promise.all([page.waitForRequest('/api/bottles'), page.keyboard.press('Enter')]);
      await expect(row).toContainText('Match found');
      await expectStepFocus(page, `Check the ingredients · ${progress}`, next);
      await tabInDialogTo(page, next);
      await page.keyboard.press('Enter');
      await expectStepFocus(page, `Confirm · ${progress}`, confirm);
      await expect(summaryLine).toContainText(new RegExp(`#${matchId}$`));
      await tabInDialogTo(page, confirm);
      expect(posts).toHaveLength(sent);
    } finally {
      releaseStock();
    }
  };
  await refreshUpToSummary(second, maison, mappedBottle, original.id);

  await expect(maison).toContainText('Choice required');
  expect(await dialog.evaluate((current, previous) => current === previous, sameDialog)).toBe(true);
  await expectStepFocus(page, `Check the ingredients · ${second}`, maison);
  expect(posts).toHaveLength(2);
  await expect(next).toBeDisabled();
  await expect(dialog.getByLabel('Existing entry').first()).toHaveValue(String(rum.id));
  await expect(dialog.getByLabel(/Capacity/)).toHaveValue('800');

  // Enter and Space fold and unfold the row, which keeps the focus
  await tabInDialogTo(page, maison);
  const wasOpen = (await maison.getAttribute('aria-expanded')) === 'true';
  for (const [key, isOpen] of [
    ['Enter', !wasOpen],
    ['Space', wasOpen],
  ] as const) {
    await page.keyboard.press(key);
    await expect(maison).toHaveAttribute('aria-expanded', String(isOpen));
    await expect(maison).toBeFocused();
  }
  if (!wasOpen) await page.keyboard.press('Enter');

  // Tab reaches the list. Its option is set by Playwright: the keys of a native list depend on
  // the system, so this journey does not cover them
  const choice = maison.locator('..').getByLabel('Existing entry');
  await expect(choice).toHaveValue('');
  for (const id of [original.id, namesake.id]) {
    await expect(choice.getByRole('option', { name: new RegExp(`#${id}$`) })).toHaveCount(1);
  }
  await tabInDialogTo(page, choice);
  await choice.selectOption(String(namesake.id));
  await expect(choice).toBeFocused();
  await expect(choice.locator('option:checked')).toHaveText(new RegExp(`#${namesake.id}$`));
  await expect(maison).toContainText('Choice made');
  await tabInDialogTo(page, next);
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expectStepFocus(page, `Confirm · ${second}`, confirm);
  await expect(mappedBottle).toContainText(new RegExp(`#${namesake.id}$`));
  await tabInDialogTo(page, confirm);
  expect(posts).toHaveLength(2);
  await page.keyboard.press('Enter');

  const third = `Importing 3 of 3: ${sour}`;
  const replacedRow = dialog.getByRole('button', { name: new RegExp(`^${single} .*Row 1`) });
  await expect(replacedRow).toContainText('To create');
  expect(posts).toHaveLength(3);
  expect(posts[2]).toMatchObject(expectedPunch(namesake.id));
  expect(posts[2]).toMatchObject({
    resolutions: { bottleOccurrences: { 0: { action: 'use_existing', explicit: true } } },
  });

  // Another bottle takes the place of the match: complete, but not what the summary showed
  await dialog.getByRole('button', { name: 'Use existing' }).first().click();
  await dialog.getByLabel('Existing entry').first().selectOption(String(rum.id));
  await expect(replacedRow).toContainText('Match found');
  await next.click();
  await expectStepFocus(page, `Confirm · ${third}`, confirm);
  const successor = await api.createBottle(single, rum.id);
  const deleted = await request.delete(`/api/bottles/${soldOut.id}`, {
    headers: { Authorization: `Bearer ${adminToken()}` },
  });
  expect(deleted.ok()).toBe(true);
  await tabInDialogTo(page, confirm);
  await page.keyboard.press('Enter');
  await expect(refresh).toBeVisible();
  await expectStepFocus(page, `Import error · ${third}`);
  expect(posts).toHaveLength(4);
  const mappedSingle = dialog.getByRole('listitem').filter({ hasText: single });
  await refreshUpToSummary(third, replacedRow, mappedSingle, soldOut.id);

  await expect(replacedRow).toContainText('Choice required');
  expect(await dialog.evaluate((current, previous) => current === previous, sameDialog)).toBe(true);
  await expectStepFocus(page, `Check the ingredients · ${third}`, replacedRow);
  await expect(next).toBeDisabled();
  await tabInDialogTo(page, replacedRow);
  if ((await replacedRow.getAttribute('aria-expanded')) === 'false')
    await page.keyboard.press('Enter');
  const accept = replacedRow.locator('..').getByRole('button', { name: 'Use existing' });
  await expect(accept).toHaveAttribute('aria-pressed', 'false');
  await expect(next).toBeDisabled();
  await tabInDialogTo(page, accept);
  await page.keyboard.press('Enter');
  await expect(accept).toHaveAttribute('aria-pressed', 'true');
  await expect(replacedRow).not.toContainText('Choice required');
  await tabInDialogTo(page, next);
  await page.keyboard.press('Enter');
  await expectStepFocus(page, `Confirm · ${third}`, confirm);
  await expect(mappedSingle).toContainText(new RegExp(`#${successor.id}$`));
  await tabInDialogTo(page, confirm);
  expect(posts).toHaveLength(4);
  await page.keyboard.press('Enter');

  await expect(dialog.getByText('Batch import complete')).toBeVisible();
  expect(posts).toHaveLength(5);
  expect(posts[4]).toMatchObject({
    recipe: recipe(sour, [line(single)]),
    resolutions: {
      bottleOccurrences: {
        0: { action: 'use_existing', existingId: successor.id, explicit: true },
      },
    },
  });
  await expect(
    dialog.getByRole('listitem').filter({ hasText: water }).getByRole('link', { name: 'Edit' }),
  ).toBeVisible();
  const imported = dialog.getByRole('listitem').filter({ hasText: punch });
  await expectStepFocus(
    page,
    'Batch import complete',
    imported.getByRole('link', { name: 'Edit' }),
  );
  const path = await imported.getByRole('link', { name: 'Edit' }).getAttribute('href');
  const saved = await request.get(path!.replace('/admin/', '/api/'), {
    headers: { Authorization: `Bearer ${adminToken()}` },
  });
  expect(await saved.json()).toMatchObject({
    ingredients: [
      { bottleId: namesake.id, bottle: { categoryId: rum.id } },
      { bottle: { name: reserve, categoryId: rum.id, capacityMl: 800 } },
    ],
  });
});
