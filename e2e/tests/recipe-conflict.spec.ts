import type { Page } from '@playwright/test';
import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { expectAccessible } from '../support/a11y';
import { expectFitsScreen } from '../support/layout';

test.use({ storageState: ADMIN_STATE_FILE });

test('two tabs change the same recipe: the second one compares before saving @matrix', async ({
  page: first,
  context,
  request,
  labels,
}) => {
  const api = new AdminApi(request);
  const name = uniqueName('Shared recipe');
  const { id } = await api.createUnavailableCocktail(name);
  const second = await context.newPage();
  const field = (tab: Page, label: string) => tab.getByRole('textbox', { name: label });
  for (const tab of [first, second]) {
    await tab.goto(`/admin/cocktails/${id}`);
    await expect(field(tab, labels.name)).toHaveValue(name);
  }

  /** Saves the recipe and returns the status of the answer. */
  async function save(tab: Page): Promise<number> {
    const answered = tab.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && response.url().endsWith(`/api/cocktails/${id}`),
    );
    await tab.getByRole('button', { name: labels.save, exact: true }).click();
    return (await answered).status();
  }

  await field(second, labels.recipeNotes).fill('Small glass');
  await field(second, labels.recipeDescription).fill('Bitter');
  await field(first, labels.recipeDescription).fill('Sparkling');
  expect(await save(first)).toBe(200);
  await expect(first).toHaveURL(/\/admin\/cocktails$/);

  // The refused tab shows what is saved, and keeps what was typed there
  expect(await save(second)).toBe(409);
  const conflict = second.getByRole('group', { name: labels.recipeChangedElsewhere });
  const resume = conflict.getByRole('button', { name: labels.resumeWithMyChanges });
  await expect(conflict).toContainText('Sparkling');
  await expect(conflict).toBeInViewport();
  await expect(resume).toBeDisabled();
  await expect(field(second, labels.recipeDescription)).toHaveValue('Bitter');
  await expectFitsScreen(second);
  await expectAccessible(second);

  await conflict.getByRole('radio', { name: labels.takeSavedValue }).check();
  await resume.click();
  await expect(conflict).toHaveCount(0);
  await expect(second.getByRole('button', { name: labels.save, exact: true })).toBeFocused();
  await expect(field(second, labels.recipeDescription)).toHaveValue('Sparkling');
  expect(await save(second)).toBe(200);
  await expect(second).toHaveURL(/\/admin\/cocktails$/);

  // Both changes are saved
  await first.goto(`/admin/cocktails/${id}`);
  await expect(field(first, labels.recipeDescription)).toHaveValue('Sparkling');
  await expect(field(first, labels.recipeNotes)).toHaveValue('Small glass');
});
