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

test('a typed category exports the bottles shown, in their order, and nothing else @matrix', async ({
  page,
  request,
  labels,
}) => {
  const api = new AdminApi(request);
  const categoryName = uniqueName('Amaro');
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
  // Typed and never picked in the list: the export once took the whole stock then
  await page.getByRole('combobox', { name: labels.filterByCategory }).fill(categoryName);
  await page.keyboard.press('Escape');
  const exportButton = page.getByRole('button', { name: labels.exportBottles(5), exact: true });
  await expect(exportButton).toBeVisible();
  expect(new URL(page.url()).search).toBe('');

  await expectFitsScreen(page);
  await exportButton.click();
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
    await exportButton.click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: labels.exportAs(format) }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      new RegExp(`^bottles-\\d{4}-\\d{2}-\\d{2}\\.${format.toLowerCase()}$`),
    );
    const path = test.info().outputPath(`bottles.${format.toLowerCase()}`);
    await file.saveAs(path);

    const { bottles, categories } = readBottleFile(await readFile(path), format);
    expect(bottles, `${format}: the bottles of the page`).toEqual(listed);
    expect(categories, `${format}: the typed category alone`).toEqual([categoryName]);
  }
});
