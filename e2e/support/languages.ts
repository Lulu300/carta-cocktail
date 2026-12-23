import { expect, type Page } from '@playwright/test';
import { labelsFor } from './labels';

export const LANGUAGES = [
  { code: 'en', name: 'English (US)', labels: labelsFor('en') },
  { code: 'fr', name: 'Français', labels: labelsFor('fr') },
] as const;

export type Language = (typeof LANGUAGES)[number];

/** Picks a language in the page: loading it again would cost about 7 requests of the API quota. */
export async function pickLanguage(page: Page, from: Language, to: Language): Promise<void> {
  await page.getByRole('button', { name: from.labels.changeLanguage }).click();
  await page.getByRole('menuitemradio', { name: to.name, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', to.code);
}
