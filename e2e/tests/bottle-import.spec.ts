import type { Locator, Request } from '@playwright/test';
import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { expectAccessible } from '../support/a11y';
import { expectFitsScreen } from '../support/layout';
import { tabKey } from '../support/keyboard';

test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 812 } });

test('a refused bottle import keeps the choices and a lost reply requires another preview', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  // Both stock lists must wrap unbroken names even when the dialog itself fits.
  const original = uniqueName('Rum').replace(' ', '').padEnd(80, 'M');
  const other = uniqueName('Gold');
  const rum = await api.createCategory(original);
  const gold = await api.createCategory(other);
  const first = uniqueName('Reserve').replace(' ', '').padEnd(80, 'W');
  const second = uniqueName('Amber');

  const attempts: unknown[] = [];
  const uploads: string[] = [];
  let confirmationsSent = 0;
  let stockReadsStarted = 0;
  const completedStockStatuses: (number | undefined)[] = [];
  const isStockRead = (req: Request) =>
    req.method() === 'GET' && new URL(req.url()).pathname === '/api/bottles';
  let releaseReply!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseReply = resolve;
  });
  page.on('request', (req) => {
    if (isStockRead(req)) stockReadsStarted++;
    if (req.method() !== 'POST') return;
    const path = new URL(req.url()).pathname;
    if (path === '/api/bottles/import/preview') uploads.push(req.postDataBuffer()!.toString());
    if (path === '/api/bottles/import/confirm') confirmationsSent++;
  });
  // A read can be cancelled even after the browser receives HTTP 200 headers.
  page.on('requestfinished', (req) => {
    if (isStockRead(req)) completedStockStatuses.push(req.existingResponse()?.status());
  });
  await page.route('**/api/bottles/import/confirm', async (route) => {
    const body = route.request().postDataJSON();
    attempts.push(body.resolutions.bottles);
    if (attempts.length === 1) {
      // Make the server refuse this request before writing, without changing the file.
      const response = await route.fetch({
        postData: { ...body, payload: { ...body.payload, version: 0 } },
      });
      expect(response.status()).toBe(400);
      return route.fulfill({ response });
    }
    if (attempts.length === 2) {
      // Wait for the transaction to commit before dropping the response to the browser.
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      expect(await response.json()).toMatchObject({ created: { bottles: 2 } });
      await held;
      return route.abort('failed');
    }
    await route.continue();
  });

  await page.goto('/admin/bottles');
  const open = page.getByRole('button', { name: 'Import', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog');
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const focused = (name: string) =>
    expect(dialog.getByRole('region', { name, exact: true })).toBeFocused();
  const next = action('Next');
  const confirm = action('Confirm import');
  const categories = dialog.getByRole('combobox', { name: 'Category', exact: true });
  await focused('Choose a file');
  const choose = (category: string) =>
    dialog.locator('input[type="file"]').setInputFiles({
      name: 'stock.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        [
          'name,capacityMl,categoryName,quantity',
          `${first},700,${category},2`,
          `${second},700,${original},3`,
        ].join('\n'),
      ),
    });
  await choose(original);
  await next.click();
  await focused('Check the rows');
  await categories.first().selectOption({ label: other });
  await action(`Skip ${second}`).click();
  await next.press('Enter');
  await focused('Import summary');
  await page.keyboard.press('Enter');
  expect(attempts).toHaveLength(0);
  await focused('Import summary');
  const tab = tabKey(page);
  const back = action('Back');
  for (const target of [back, confirm]) {
    await page.keyboard.press(tab);
    await expect(target).toBeFocused();
  }
  for (const target of [back, action('Close')]) {
    await page.keyboard.press(`Shift+${tab}`);
    await expect(target).toBeFocused();
  }
  expect(attempts).toHaveLength(0);
  await confirm.click();
  await focused('Import error');
  await action('Edit choices').click();
  await focused('Check the rows');
  await expect(categories.first().locator('option:checked')).toHaveText(other);
  await expect(action(`Restore ${second}`)).toHaveAttribute('aria-pressed', 'true');
  expect(uploads).toHaveLength(1);
  expect(attempts).toEqual([
    { 0: { action: 'import', categoryId: gold.id }, 1: { action: 'skip' } },
  ]);

  await categories.first().selectOption({ label: original });
  await next.click();
  await confirm.dblclick();
  try {
    await focused('Importing...');
    await expect.poll(() => attempts.length).toBe(2);
    await action('Close').click();
    await expect(open).toBeFocused();
    await open.click();
    await focused('Importing...');
    await expect(confirm).toHaveCount(0);
    await expect(next).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    expect(stockReadsStarted).toBe(1);
  } finally {
    releaseReply();
  }
  await expect.poll(() => stockReadsStarted).toBe(2);
  await open.click();
  await focused('Import outcome unknown');
  await expect(dialog.getByRole('alert')).toContainText('The bottles may already be in stock.');
  const expectRecordedStock = async (list: Locator) => {
    const match = list.getByRole('listitem').filter({ hasText: first });
    await expect(match).toBeVisible();
    await expect(match).toContainText(original);
    await expect(match).toContainText('Total recorded 2 · Available 2 · Empty in history 0');
    const { clientWidth, scrollWidth } = await list.evaluate((node) => ({
      clientWidth: node.clientWidth,
      scrollWidth: node.scrollWidth,
    }));
    expect(scrollWidth, 'stock list width').toBeLessThanOrEqual(clientWidth);
  };
  const initialStock = dialog.locator('details').getByRole('list');
  await expectRecordedStock(initialStock);
  await expect(confirm).toHaveCount(0);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual({
    0: { action: 'import', categoryId: rum.id },
    1: { action: 'skip' },
  });
  expect(uploads).toHaveLength(1);
  await expectFitsScreen(page);
  await expectAccessible(page);

  await action('Preview again').click();
  await focused('Check the rows');
  await expect(dialog.getByText('2 existing duplicates')).toBeVisible();
  await next.click();
  await expect(dialog.getByText('Potential duplicates detected')).toBeVisible();
  await expect(dialog.getByRole('alert')).toContainText('The bottles may already be in stock.');
  await dialog.locator('summary').click();
  await expectRecordedStock(initialStock);
  expect(uploads).toHaveLength(2);
  expect(attempts).toHaveLength(2);
  await action('Back').click();
  // A second file with the same name puts the first row in a different category.
  // Its preview cannot see the earlier write in the original destination.
  await action('Back').click();
  await choose(other);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click();
  await next.click();
  await focused('Check the rows');
  await page.keyboard.press('Escape');
  await open.click();
  await focused('Choose a file');
  await expect(dialog.getByText('New file selection for this import — “stock.csv”')).toBeVisible();
  await next.click();
  await focused('Check the rows');
  expect(uploads).toHaveLength(4);
  expect(uploads[3]).toContain('filename="stock.csv"');
  expect(uploads[3]).toContain(`${first},700,${other},2`);
  await expect(dialog.getByText('2 existing duplicates')).toHaveCount(0);
  await categories.first().selectOption({ label: original });
  await next.click();
  await focused('Import summary');
  const current = dialog.getByRole('status').filter({ hasText: first });
  await expectRecordedStock(current.getByRole('list'));
  expect(stockReadsStarted).toBe(3);
  expect(attempts).toHaveLength(2);
  await action('Back').click();
  await action(`Skip ${first}`).click();
  await categories.last().selectOption({ label: other });
  await next.click();
  await focused('Import summary');
  await expect(dialog.getByText('Potential duplicates detected')).toHaveCount(0);
  await expect(dialog.getByText('No matching bottles found in those categories.')).toBeVisible();
  expect(stockReadsStarted).toBe(4);
  const updated = page.waitForResponse((response) => isStockRead(response.request()));
  await confirm.click();
  await focused('3 bottles imported');
  expect(attempts).toHaveLength(3);
  expect(attempts[2]).toEqual({
    0: { action: 'skip' },
    1: { action: 'import', categoryId: gold.id },
  });
  const stock: { name: string; categoryId: number }[] = await (await updated).json();
  expect(stockReadsStarted).toBe(5);
  const destinations = (name: string) =>
    stock.filter((row) => row.name === name).map((row) => row.categoryId);
  expect(destinations(first)).toEqual([rum.id, rum.id]);
  expect(destinations(second)).toEqual([gold.id, gold.id, gold.id]);
  await dialog.getByText('Close', { exact: true }).click();
  await page.getByRole('searchbox').fill(second);
  await expect(page.getByRole('button', { name: new RegExp(second) })).toContainText('×3');
  expect(uploads).toHaveLength(4);
  expect(confirmationsSent).toBe(3);
  expect(attempts).toHaveLength(3);
  expect(stockReadsStarted).toBe(5);
  expect(completedStockStatuses).toEqual([200, 200, 200, 200, 200]);
});
