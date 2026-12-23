import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './a11y';
import { expectReadable } from './contrast';
import type { Labels } from './labels';

interface MenuItem {
  name: string;
  /** What its row shows between its name and its visibility button. */
  texts: string[];
  isHidden: boolean;
}

/** Checks the row of a cocktail or of a bottle in the editor of its menu, shown or hidden. */
export async function expectMenuItem(
  page: Page,
  labels: Labels,
  { name, texts, isHidden }: MenuItem,
): Promise<void> {
  const state = isHidden ? labels.hidden : labels.visible;
  const row = page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) });
  // Found by the text it shows: axe must be the one to refuse a name without that text. A row
  // still waiting for its id is disabled, which axe would skip.
  await expect(row.getByRole('button').filter({ hasText: state })).toBeEnabled();
  await expectAccessible(page);
  await expectReadable(row, [name, ...texts, state]);

  const action = isHidden ? labels.showMenuItem(name) : labels.hideMenuItem(name);
  await expect(row.getByRole('button', { name: action, exact: true })).toBeVisible();
  // Tells both states apart without relying on the colours
  await expect(row).toHaveCSS('border-top-style', isHidden ? 'dashed' : 'solid');
}

/** Clicks a button of a menu editor and waits for the API: the page shows the change before. */
export async function clickAndSave(page: Page, button: string): Promise<void> {
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() !== 'GET' && /\/api\/menu(s|-bottles)\//.test(response.url()),
  );
  await page.getByRole('button', { name: button, exact: true }).click();
  expect((await saved).ok()).toBe(true);
}
