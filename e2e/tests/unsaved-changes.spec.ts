import type { Request } from '@playwright/test';
import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, adminToken, uniqueName } from '../support/api';
import { expectAccessible } from '../support/a11y';
import { expectFitsScreen } from '../support/layout';
import { tabKey } from '../support/keyboard';

test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 667 } });

test('a selected recipe survives declined Escape and browser Back @matrix', async ({
  page,
  labels,
}) => {
  await page.goto('/admin/units');
  await page.getByRole('button', { name: labels.navigationMenu }).click();
  await page.locator('aside a[href="/admin/cocktails"]').click();
  const open = page.getByRole('button', { name: labels.importFile, exact: true });
  await open.press('Enter');
  const wizard = page.getByRole('dialog');
  const choose = () =>
    wizard.locator('input[type="file"]').setInputFiles({
      name: 'recipe.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          cocktail: { name: 'Fizz', ingredients: [], instructions: [] },
        }),
      ),
    });
  await choose();
  const selected = wizard.getByText('recipe.json');
  await expect(selected).toBeVisible();
  await expectFitsScreen(page);
  await expectAccessible(page);
  const question = page.getByRole('alertdialog');
  const stay = question.getByRole('button', { name: labels.stay });
  await page.keyboard.press('Escape');
  await expect(stay).toBeFocused();
  await expectFitsScreen(page);
  await expectAccessible(page);
  await page.keyboard.press('Enter');
  await expect(selected).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(stay).toBeFocused();
  await page.keyboard.press(tabKey(page));
  await expect(question.getByRole('button', { name: labels.discard })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(open).toBeFocused();
  await open.press('Enter');
  await choose();
  await expect(selected).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(stay).toBeFocused();
  await expect(page).toHaveURL(/\/admin\/cocktails$/);
  await page.keyboard.press('Escape');
  await expect(selected).toBeVisible();
  await page.evaluate(() => history.back());
  await question.getByRole('button', { name: labels.leave }).click();
  await expect(page).toHaveURL(/\/admin\/units$/);
  await expect(wizard).toBeHidden();
});

test('staying keeps the draft across links, history and reload, leaving replays one traversal', async ({
  page,
}) => {
  const menu = page.getByRole('button', { name: 'Navigation menu' });
  const navigate = async (name: string) => {
    await menu.click();
    await page.getByRole('link', { name, exact: true }).click();
  };
  const site = page.getByRole('textbox', { name: 'Site Name' });
  const dialog = page.getByRole('alertdialog', { name: 'Leave this page?' });
  const stay = dialog.getByRole('button', { name: 'Stay' });
  const units = page.getByRole('heading', { name: 'Units', exact: true });
  await page.goto('/admin/units?first');
  await navigate('Settings');
  await expect(site).toBeEditable();
  const original = await site.inputValue();
  const draft = uniqueName('Draft');
  await site.fill(draft);
  await navigate('Units');
  await expect(stay).toBeFocused();
  await expectFitsScreen(page);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(site).toHaveValue(draft);

  // The text belongs to the browser. Dismiss its real document-exit prompt.
  const prompted = page.waitForEvent('dialog');
  const reload = page.evaluate(() => window.location.reload());
  const prompt = await prompted;
  await prompt.dismiss();
  expect(prompt.type()).toBe('beforeunload');
  await reload;
  await expect(site).toHaveValue(draft);

  // An undo permits leaving. Return to the middle of the history stack.
  await site.fill(original);
  await navigate('Units');
  await expect(units).toBeVisible();
  await page.goBack();
  await expect(site).toHaveValue(original);
  await site.fill(draft);
  await page.evaluate(() => history.back());
  await expect(stay).toBeFocused();
  await expect(page).toHaveURL(/\/admin\/settings$/);
  await stay.click();
  await expect(site).toHaveValue(draft);
  await page.evaluate(() => history.forward());
  await dialog.getByRole('button', { name: 'Leave' }).click();
  await expect(page).toHaveURL(/\/admin\/units$/);
  await expect(units).toBeVisible();
  await page.goBack();
  await expect(site).toHaveValue(original);
});

test('a note entered while creating a cocktail is saved on the same recipe', async ({
  page,
  request,
  baseURL,
}) => {
  const name = uniqueName('Spritz');
  const note = uniqueName('Garnish');
  const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
  const save = page.getByRole('button', { name: /Save$/ });
  const dialog = page.getByRole('alertdialog', { name: 'Leave this page?' });
  const nativeDialogs: string[] = [];
  page.on('dialog', async (prompt) => {
    nativeDialogs.push(prompt.type());
    await prompt.dismiss();
  });

  const collection = '/api/cocktails';
  const endpoint = new URL(collection, baseURL);
  const isWrite = (req: Request) => req.method() !== 'GET' && req.url().startsWith(endpoint.href);
  const writes: string[] = [];
  page.on('request', (req) => {
    if (isWrite(req)) writes.push(`${req.method()} ${new URL(req.url()).pathname}`);
  });

  // Hold only delivery of the committed response. Never forward a second creation.
  let posted = false;
  let failure: unknown;
  await page.route(endpoint.href, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    if (posted) return route.abort();
    posted = true;
    try {
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      expect(response.status()).toBe(201);
      await expect(save).toBeDisabled();
      await expect(notes).toBeEditable();
      await notes.fill(note);
      await expect(notes).toHaveValue(note);
      await route.fulfill({ response });
    } catch (error) {
      // Settle the browser request and report the original error in submit().
      failure = error;
      await route.abort().catch(() => {});
    }
  });

  const submit = async () => {
    await expect(save).toBeEnabled();
    const [write] = await Promise.all([page.waitForRequest(isWrite), save.press('Enter')]);
    const response = await write.response();
    if (failure) throw failure;
    if (!response) throw new Error(`No response to ${write.method()} ${write.url()}`);
    return response;
  };

  await page.goto('/admin/cocktails/new');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  const created = await submit();
  expect(created.status()).toBe(201);
  expect(created.request().postDataJSON()).toMatchObject({ name, notes: null });
  const { id }: { id: number } = await created.json();
  expect(id).toBeGreaterThan(0);
  await expect(page).toHaveURL(`/admin/cocktails/${id}`);
  await expect(page.getByRole('heading', { name: 'Edit Cocktail' })).toBeVisible();
  await expect(notes).toHaveValue(note);
  await page.getByRole('button', { name: 'Navigation menu' }).click();
  await page.getByRole('link', { name: 'Units', exact: true }).click();
  await dialog.getByRole('button', { name: 'Stay' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(`/admin/cocktails/${id}`);
  await expect(notes).toHaveValue(note);

  const updated = await submit();
  expect(updated.status()).toBe(200);
  expect(updated.request().postDataJSON()).toMatchObject({ name, notes: note });
  expect(await updated.json()).toMatchObject({ id, notes: note });
  await expect(page).toHaveURL('/admin/cocktails');
  await expect(page.getByRole('heading', { name: 'Cocktails', exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();

  // One independent read checks both persistence and uniqueness outside the page cache.
  const list = await request.get(collection, {
    headers: { Authorization: `Bearer ${adminToken()}` },
  });
  expect(list.status()).toBe(200);
  const recipes: { name: string }[] = await list.json();
  expect(recipes.filter((row) => row.name === name)).toMatchObject([{ id, notes: note }]);
  expect(writes).toEqual([`POST ${collection}`, `PUT ${collection}/${id}`]);
  expect(nativeDialogs).toEqual([]);
});
