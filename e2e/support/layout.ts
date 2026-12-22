import { expect, type Page } from '@playwright/test';

/**
 * The page is laid out at the width of the screen and nothing sticks out sideways. A phone
 * profile widens its viewport to fit an overflow, so the real width is checked as well.
 */
export async function expectFitsScreen(page: Page): Promise<void> {
  const { innerWidth, scrollWidth, clientWidth } = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(innerWidth, 'width of the page').toBe(page.viewportSize()?.width);
  expect(scrollWidth, 'width of the content').toBeLessThanOrEqual(clientWidth);
}
