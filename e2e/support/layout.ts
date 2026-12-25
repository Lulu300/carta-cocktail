import { expect, type Locator, type Page } from '@playwright/test';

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

/** Whether something, such as a sticky toolbar, is painted over the top of the focus ring. */
export function isFocusRingCovered(control: Locator): Promise<boolean> {
  return control.evaluate((element) => {
    const ring = 4; // focusRingClasses: 2 px wide, 2 px away
    const { left, top, width } = element.getBoundingClientRect();
    const painted = document.elementFromPoint(left + width / 2, top - ring);
    return !painted?.contains(element);
  });
}

/** Writes a text in the page, without a request, and returns the one it replaces. */
export function writeText(element: Locator, text: string) {
  return element.evaluate((node, value) => {
    // The text node React wrote, changed in place: a new node would be lost at the next render
    const written = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode() as Text;
    const before = written.data;
    written.data = value;
    return before;
  }, text);
}

/** The lines the text of the element takes. */
export function countLines(element: Locator) {
  return element.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map(({ top }) => top)).size;
  });
}

/** The font of the texts is there: a fallback has other widths, so the lines would tell nothing. */
export async function expectTextFontLoaded(page: Page): Promise<void> {
  const inter = await page.evaluate(async () => {
    await document.fonts.ready;
    const faces = [...document.fonts].filter(({ family }) => family.includes('Inter Variable'));
    return faces.map(({ status }) => status);
  });
  expect(inter, 'Inter, the font of the texts').toContain('loaded');
}
