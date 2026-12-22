import { expect, type Page } from '@playwright/test';
import axe from 'axe-core';

/**
 * Serious and critical axe violations of the page as the browser renders it, colours included:
 * the page tests of the frontend run in jsdom, which computes none.
 */
export async function seriousViolations(page: Page): Promise<string[]> {
  // Evaluated rather than added as a script tag, which the CSP of nginx refuses.
  await page.evaluate(axe.source);
  return page.evaluate(async () => {
    const { axe: runner } = window as unknown as { axe: typeof import('axe-core') };
    const { violations } = await runner.run(document, { resultTypes: ['violations'] });
    return violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .flatMap(({ id, nodes }) => nodes.map(({ target }) => `${id}: ${target.join(' ')}`));
  });
}

export async function expectAccessible(page: Page): Promise<void> {
  // A colour halfway through its transition is not the one a guest reads.
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished)),
  );
  expect(await seriousViolations(page)).toEqual([]);
}
