import { writeFile } from 'node:fs/promises';
import type { Locator } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, toSlug, uniqueName } from '../support/api';
import type { Labels } from '../support/labels';
import { expectAccessible } from '../support/a11y';
import { tabKey } from '../support/keyboard';
import { expectFitsScreen, isFocusRingCovered } from '../support/layout';

test.use({ storageState: ADMIN_STATE_FILE });

const focusRing = { focus: true, style: 'solid', width: '2px', offset: '2px' };

async function expectFocus(control: Locator, name: 'refusal' | 'save') {
  await expect(control).toBeFocused();
  await expect(control).toBeInViewport({ ratio: 1 });
  const state = await control.evaluate(async (node) => {
    // Measure the settled outline, including the colour transition after focus moves.
    const transitions = node
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition);
    await Promise.allSettled(transitions.map((animation) => animation.finished));
    const style = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    const dialog = node.closest('dialog')!.getBoundingClientRect();
    return {
      focus: node.matches(':focus'),
      focusVisible: node.matches(':focus-visible'),
      style: style.outlineStyle,
      width: style.outlineWidth,
      offset: style.outlineOffset,
      color: style.outlineColor,
      clearance: Math.min(
        box.left - dialog.left,
        box.top - dialog.top,
        dialog.right - box.right,
        dialog.bottom - box.bottom,
      ),
    };
  });
  await writeFile(test.info().outputPath(name + '.json'), JSON.stringify(state));
  await control.page().screenshot({ path: test.info().outputPath(name + '.png') });
  expect(state.clearance).toBeGreaterThanOrEqual(4);
  expect(await isFocusRingCovered(control)).toBe(false);
  return state;
}

async function expectRefusal(page: Page, labels: Labels, message: string) {
  const dialog = page.getByRole('dialog');
  const alert = dialog.getByRole('alert');
  const dismiss = dialog.getByRole('button', { name: labels.dismissError });
  // First establish the server refusal reached the page, even if an inert
  // toast outside the native dialog is the only copy.
  await expect(page.getByText(message, { exact: true })).toHaveCount(1);
  expect(await dialog.evaluate((node) => node.matches(':modal'))).toBe(true);
  const tree = await dialog.ariaSnapshot();
  await writeFile(test.info().outputPath('dialog.txt'), tree);
  await expect(alert).toHaveText(message);
  // Check visibility before a click or scroll could bring a hidden message into view.
  await expect(alert).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expectFitsScreen(page);
  expect(tree.match(/- alert/g)).toHaveLength(1);
  expect(tree).toContain(message);
  expect(tree).toContain(labels.dismissError);
  await expectAccessible(page);
  // Programmatic focus alone does not guarantee a visible keyboard target.
  const state = await expectFocus(dismiss, 'refusal');
  expect.soft(state).toMatchObject(focusRing);
  return dismiss;
}

async function submit(page: Page, path: string, action: () => Promise<void>, status: number) {
  const response = page.waitForResponse(
    (res) => res.request().method() === 'POST' && new URL(res.url()).pathname === path,
  );
  await action();
  expect((await response).status()).toBe(status);
}

test('a type conflict fits the manager on a 320 px screen', async ({ page, labels }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: 'Manage Types' }).click();
  const dialog = page.getByRole('dialog', { name: 'Category Types' });
  const name = dialog.getByRole('textbox');
  // SPIRIT is a seeded type. Long type rows must not scroll the alert sideways.
  await name.fill('SPIRIT');
  await submit(page, '/api/category-types', () => name.press('Enter'), 409);
  await expectRefusal(page, labels, labels.duplicateEntry);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeFocused();
  await expect(name).toHaveValue('SPIRIT');
});

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 1280, height: 900 },
]) {
  const size = `${viewport.width} × ${viewport.height}`;
  test.describe(size, () => {
    test.use({ viewport });

    test(`slug conflict at ${size} is dismissible and correctable by keyboard @matrix`, async ({
      page,
      request,
      labels,
    }) => {
      const existing = await new AdminApi(request).createPublicMenu(uniqueName('Summer'), []);
      const draft = uniqueName('Winter');
      await page.goto('/admin/menus');
      await page.getByRole('button', { name: labels.addMenu }).click();
      const dialog = page.getByRole('dialog');
      const name = dialog.getByRole('textbox', { name: labels.name, exact: true });
      const slug = dialog.getByRole('textbox', { name: labels.menuAddress });
      await name.fill(draft);
      await slug.fill(existing.slug);
      await submit(page, '/api/menus', () => slug.press('Enter'), 409);
      await expectRefusal(page, labels, labels.duplicateEntry);
      await page.keyboard.press('Enter');
      const save = dialog.getByRole('button', { name: labels.save });
      expect(await expectFocus(save, 'save')).toMatchObject(focusRing);
      await expect(dialog.getByRole('alert')).toBeEmpty();
      await expect(name).toHaveValue(draft);
      await expect(slug).toHaveValue(existing.slug);
      await slug.fill(toSlug(draft));
      await submit(page, '/api/menus', () => slug.press('Enter'), 201);
      await expect(page).toHaveURL(/\/admin\/menus\/\d+$/);
      await expect(page.getByText(labels.duplicateEntry)).toHaveCount(0);
    });

    test(`bottle refusal at ${size} preserves the draft until confirmed discard @matrix`, async ({
      page,
      request,
      labels,
    }) => {
      const { id } = await new AdminApi(request).createCategory(uniqueName('Gin'));
      const shelf = uniqueName('Shelf');
      await page.goto(`/admin/bottles?newInCategory=${id}`);
      const dialog = page.getByRole('dialog');
      const name = dialog.getByRole('textbox', { name: labels.bottleName });
      const location = dialog.getByRole('textbox', { name: labels.location });
      const save = dialog.getByRole('button', { name: labels.save, exact: true });
      // HTML required accepts spaces. The API trims the name and rejects it.
      await name.fill('   ');
      await location.fill(shelf);
      await submit(page, '/api/bottles', () => save.click(), 400);
      const dismiss = await expectRefusal(page, labels, labels.nameRequired);
      await dismiss.click();
      await expectFocus(save, 'save');
      await expect(name).toHaveValue('   ');
      await expect(location).toHaveValue(shelf);
      await expect(dialog.getByRole('alert')).toBeEmpty();
      await submit(page, '/api/bottles', () => save.click(), 400);
      await expect(dismiss).toBeFocused();
      await page.keyboard.press('Escape');
      const question = page.getByRole('alertdialog');
      const stay = question.getByRole('button', { name: labels.stay });
      await expect(stay).toBeFocused();
      await expectFitsScreen(page);
      await expectAccessible(page);
      await page.keyboard.press('Escape');
      await expect(dismiss).toBeFocused();
      await expect(location).toHaveValue(shelf);
      await expect(dialog.getByRole('alert')).toHaveText(labels.nameRequired);
      await page.keyboard.press('Escape');
      await expect(stay).toBeFocused();
      await page.keyboard.press(tabKey(page));
      await expect(question.getByRole('button', { name: labels.discard })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden();
      await page.getByRole('button', { name: labels.addBottle }).click();
      await expect(dialog.getByRole('alert')).toBeEmpty();
      await expect(name).toHaveValue('');
      await name.fill('   ');
      await submit(page, '/api/bottles', () => save.click(), 400);
      await expect(dismiss).toBeFocused();
      await name.fill(uniqueName('Dry Gin'));
      await expect(dialog.getByRole('alert')).toHaveText(labels.nameRequired);
      await submit(page, '/api/bottles', () => save.click(), 201);
      await expect(dialog).toBeHidden();
      await expect(page.getByText(labels.nameRequired)).toHaveCount(0);
    });
  });
}
