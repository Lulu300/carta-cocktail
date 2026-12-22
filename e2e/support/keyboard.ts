import { expect, type Locator, type Page } from '@playwright/test';

/** WebKit on macOS keeps links out of the Tab order by default: Option+Tab goes through them. */
export function tabKey(page: Page) {
  const isWebKit = page.context().browser()?.browserType().name() === 'webkit';
  return isWebKit && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
}

/** Presses Tab until the element has the focus, as a guest without a pointer does. */
export async function tabTo(page: Page, target: Locator, limit = 10) {
  const isFocused = () => target.evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses < limit && !(await isFocused()); presses++) {
    await page.keyboard.press(tabKey(page));
  }
  await expect(target).toBeFocused();
}
