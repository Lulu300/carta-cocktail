import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '../support/test';
import { expectAccessible } from '../support/a11y';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { readBottleFile, type ListedBottle } from '../support/bottleFile';
import type { Labels } from '../support/labels';
import { expectFitsScreen } from '../support/layout';

// The button names a number, longer in French: checked at the width of a phone in both languages
test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 812 } });

/** The bottles the page shows, in its order: the groups opened, then the history. */
async function readListedBottles(
  page: Page,
  labels: Labels,
  count: number,
): Promise<ListedBottle[]> {
  const rows = page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: labels.edit, exact: true }) });
  // Reading does not wait for the rows a click has just opened
  await expect(rows).toHaveCount(count);
  const texts = await rows.evaluateAll((elements) =>
    elements.map((row) => {
      const [name] = (row as HTMLTableRowElement).cells;
      return {
        // Without the mark of a bottle listed under its group
        name: name!.textContent.replace('└', '').trim(),
        // The history shows no level: its bottles are empty
        level: /(\d+)%/.exec(row.textContent)?.[1] ?? '0',
      };
    }),
  );
  return texts.map(({ name, level }) => ({ name, remainingPercent: Number(level) }));
}

type Format = 'JSON' | 'CSV';

const exportButton = (page: Page, labels: Labels, count: number) =>
  page.getByRole('button', { name: labels.exportBottles(count), exact: true });

/** Asks for the export of the `count` bottles the button announces. */
async function askExport(page: Page, labels: Labels, count: number, format: Format): Promise<void> {
  await exportButton(page, labels, count).click();
  await page.getByRole('button', { name: labels.exportAs(format) }).click();
}

/** The content of the file the export of `count` bottles saves. */
async function exportFile(page: Page, labels: Labels, count: number, format: Format) {
  const download = page.waitForEvent('download');
  await askExport(page, labels, count, format);
  const file = await download;
  const extension = format.toLowerCase();
  expect(file.suggestedFilename()).toMatch(
    new RegExp(`^bottles-\\d{4}-\\d{2}-\\d{2}\\.${extension}$`),
  );
  const path = test.info().outputPath(`bottles.${extension}`);
  await file.saveAs(path);
  return readBottleFile(await readFile(path), format);
}

test('a typed category exports the bottles shown, in their order, and nothing else @matrix', async ({
  page,
  request,
  labels,
}) => {
  const api = new AdminApi(request);
  const flavor = uniqueName('cacao');
  const categoryName = `Crème de ${flavor}`;
  const category = await api.createCategory(categoryName);
  const other = await api.createCategory(uniqueName('Outside'));
  // Characters the CSV must quote
  const grouped = uniqueName('Château "Vieux", réserve');
  await api.createBottles(grouped, category.id, 2);
  const alone = uniqueName('Zucca');
  await api.createBottle(alone, category.id, { remainingPercent: 30 });
  // Same product as the first two at another level: the page puts it in their group
  await api.createBottle(grouped, category.id, { remainingPercent: 40 });
  const empty = uniqueName('Averna');
  await api.createBottle(empty, category.id, { remainingPercent: 0 });
  await api.createBottle(uniqueName('Elsewhere'), other.id);

  await page.goto('/admin/bottles');
  // Type without the accent and never pick a suggestion: the files must keep the stored name.
  await page.getByRole('combobox', { name: labels.filterByCategory }).fill(`Creme de ${flavor}`);
  await page.keyboard.press('Escape');
  await expect(exportButton(page, labels, 5)).toBeVisible();
  expect(new URL(page.url()).search).toBe('');

  await expectFitsScreen(page);
  await exportButton(page, labels, 5).click();
  await expect(page.getByRole('button', { name: labels.exportAs('CSV') })).toBeInViewport({
    ratio: 1,
  });
  await expectFitsScreen(page);
  await expectAccessible(page);
  await page.screenshot({ path: test.info().outputPath('export-menu.png') });
  await page.keyboard.press('Escape');

  // From Z to A, so that the order is the one of the page and not of the server
  const sort = page.getByRole('button', { name: labels.bottleName });
  await sort.click();
  await sort.click();
  await page.getByRole('button', { name: grouped }).click();
  await page.getByRole('button', { name: labels.history }).click();
  const listed = await readListedBottles(page, labels, 5);
  expect(listed.map(({ name }) => name)).toEqual([alone, grouped, grouped, grouped, empty]);

  for (const format of ['JSON', 'CSV'] as const) {
    const { bottles, categories } = await exportFile(page, labels, 5, format);
    expect(bottles, `${format}: the bottles of the page`).toEqual(listed);
    expect(categories, `${format}: the typed category alone`).toEqual([categoryName]);
  }
});

test('a bottle moved in another tab blocks the export until the admin asks again @matrix', async ({
  page: first,
  context,
  request,
  labels,
}) => {
  const api = new AdminApi(request);
  const category = await api.createCategory(uniqueName('Mezcal'));
  const bar = uniqueName('Bar');
  const kept = uniqueName('Kept');
  const moved = uniqueName('Moved');
  await api.createBottles(kept, category.id, 11, { location: bar });
  await api.createBottle(moved, category.id, { location: bar });

  await first.goto('/admin/bottles');
  const place = first.getByRole('combobox', { name: labels.filterByLocation });
  await place.fill(bar);
  await first.keyboard.press('Escape');
  await expect(exportButton(first, labels, 12)).toBeVisible();

  // The other tab moves one of the 12 bottles: the first one still shows it at the bar
  const second = await context.newPage();
  await second.goto('/admin/bottles');
  // The stock keeps the bottles of the other journeys: this one may be on another page
  await second.getByRole('searchbox').fill(moved);
  const row = second.getByRole('row').filter({ hasText: moved });
  await row.getByRole('button', { name: labels.edit, exact: true }).click();
  const dialog = second.getByRole('dialog');
  await dialog.getByRole('textbox', { name: labels.location }).fill(uniqueName('Cellar'));
  await dialog.getByRole('button', { name: labels.save, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(exportButton(first, labels, 12)).toBeVisible();

  const downloads: string[] = [];
  first.on('download', (download) => downloads.push(download.suggestedFilename()));
  await askExport(first, labels, 12, 'CSV');

  await expect(first.getByRole('alert')).toContainText(labels.stockChanged);
  await expect(exportButton(first, labels, 11)).toBeVisible();
  await expect(place).toHaveValue(bar);
  await expectFitsScreen(first);
  await expectAccessible(first);
  await first.screenshot({ path: test.info().outputPath('stock-changed.png') });
  expect(downloads, 'no file before the admin asks again').toEqual([]);

  await first.getByRole('button', { name: kept }).click();
  const listed = await readListedBottles(first, labels, 11);
  expect(listed.map(({ name }) => name)).toEqual(Array(11).fill(kept));
  for (const format of ['CSV', 'JSON'] as const) {
    const { bottles } = await exportFile(first, labels, 11, format);
    expect(bottles, `${format}: the bottles of the page`).toEqual(listed);
  }
  expect(downloads).toHaveLength(2);
});
