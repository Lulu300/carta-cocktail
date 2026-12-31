import type { Locator, Page } from '@playwright/test';
import { expect, test, type APIRequestContext } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, uniqueName } from '../support/api';
import { tabKey } from '../support/keyboard';
import { labelsFor, type Labels } from '../support/labels';
import { countLines, expectFitsScreen, expectTextFontLoaded, writeText } from '../support/layout';

/** The usual phone size, with a second pass at 320 px for tight layouts. */
const PHONE = { width: 375, height: 812 };

/** What a printed recipe card leaves to the page: 15 × 10 cm less its margins, in CSS pixels. */
const PAPER = { width: 529, height: 340 };

/** A section name without a space, wider than the screen once the text is twice as large. */
const UNBROKEN_SECTION = 'Classics'.padEnd(24, 'a');

/** A menu name of 63 characters without a space, as an import can bring. Unique, for its slug. */
function unbrokenName() {
  return uniqueName('Menu').replace(' ', '').padEnd(63, 'a');
}

/**
 * The element shows the whole name: its text lies within the sides of the screen, and no box
 * that clips, its own or an ancestor's, cuts it. The width of the document is not looked at.
 */
async function expectWholeName(element: Locator, name: string) {
  await expect(element).toBeVisible();
  await expect(element).toContainText(name, { useInnerText: true });
  await expectUnclippedText(element);
}

async function expectUnclippedText(element: Locator) {
  const cuts = await element.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = [...range.getClientRects()];
    const screen = document.documentElement.clientWidth;
    const found = text.some((r) => r.left < -0.5 || r.right > screen + 0.5) ? ['screen'] : [];
    for (let box: Element | null = node; box; box = box.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(box);
      const { left, right, top, bottom } = box.getBoundingClientRect();
      const cutsX =
        overflowX !== 'visible' && text.some((r) => r.left < left - 0.5 || r.right > right + 0.5);
      const cutsY =
        overflowY !== 'visible' && text.some((r) => r.top < top - 0.5 || r.bottom > bottom + 0.5);
      if (cutsX || cutsY) found.push(box.tagName);
    }
    return found;
  });
  expect(cuts, 'boxes that cut the text').toEqual([]);
}

/** The home and option rings are inset. A DOM focus check alone misses a clipped or absent outline. */
async function expectHeaderFocus(control: Locator) {
  await expect(control).toBeFocused();
  const focus = await control.evaluate((node) => {
    const { outlineStyle, outlineWidth, outlineOffset, outlineColor } = getComputedStyle(node);
    const width = parseFloat(outlineWidth);
    const reach = width + parseFloat(outlineOffset);
    const box = node.getBoundingClientRect();
    const parent = node.closest('[role="menu"], header')!;
    const clip = parent.getBoundingClientRect();
    // The language panel clips at the inside of its border.
    const inset = parent.clientTop;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const sides = [
      [box.left - reach + width / 2, y],
      [box.right + reach - width / 2, y],
      [x, box.top - reach + width / 2],
      [x, box.bottom + reach - width / 2],
    ];
    return {
      visible: node.matches(':focus-visible'),
      outlineStyle,
      outlineColor,
      width,
      space: Math.min(
        box.left - Math.max(clip.left + inset, 0),
        box.top - Math.max(clip.top + inset, 0),
        Math.min(clip.right - inset, document.documentElement.clientWidth) - box.right,
        Math.min(clip.bottom - inset, innerHeight) - box.bottom,
      ),
      reach,
      uncovered: sides.every(([left, top]) => {
        const painted = document.elementFromPoint(left, top);
        return node.contains(painted) || painted?.contains(node);
      }),
      box: { left: box.left, right: box.right, width: box.width, height: box.height },
    };
  });
  expect(focus.visible).toBe(true);
  expect(focus.outlineStyle).toBe('solid');
  expect(focus.outlineColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(focus.width).toBeGreaterThanOrEqual(2);
  expect(focus.space, 'room for the target and its outline').toBeGreaterThanOrEqual(
    Math.max(0, focus.reach),
  );
  expect(focus.uncovered).toBe(true);
  return focus.box;
}

async function expectLanguagePanel(page: Page, language: Locator, crossBreakpoints: boolean) {
  const banner = page.getByRole('banner');
  const menu = banner.getByRole('menu');
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused();
  // Keep the panel open across both changes of button layout and back to the phone.
  const widths = crossBreakpoints ? [320, 639, 640, 1023, 1024, 320] : [page.viewportSize()!.width];
  for (const width of widths) {
    if (width !== page.viewportSize()!.width) await page.setViewportSize({ ...PHONE, width });
    await expect(menu).toBeInViewport({ ratio: 1 });
    const header = (await banner.boundingBox())!;
    expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
    await expectUnclippedText(menu);
  }
  for (const name of ['English (US)', 'English (UK)', 'Français']) {
    await expectHeaderFocus(menu.getByRole('menuitemradio', { name }));
    await page.keyboard.press('ArrowDown');
  }
  await page.keyboard.press('Escape');
  await expectHeaderFocus(language);
}

async function tabThroughHeader(page: Page, home: Locator, controls: Locator[]) {
  const tab = tabKey(page);
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press(tab);
  let { right } = await expectHeaderFocus(home);
  await expectFitsScreen(page);
  await expectWholeName(home, 'Carta Cocktail');
  for (const control of controls) {
    await page.keyboard.press(tab);
    const box = await expectHeaderFocus(control);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.left).toBeGreaterThanOrEqual(right);
    right = box.right;
  }
}

/** The document can fit even when the home link is clipped or the language menu opens off the left. */
async function expectPhoneHeader(page: Page, signedIn: boolean) {
  const banner = page.getByRole('banner');
  const home = banner.getByRole('link', { name: 'Carta Cocktail' });
  const theme = banner.getByRole('button', { name: 'Light theme' });
  const language = banner.getByRole('button', { name: 'Change language' });
  const dashboard = banner.getByRole('link', { name: 'Dashboard' });
  await expect(home).toHaveAttribute('href', '/');
  if (signedIn) await expect(dashboard).toHaveAttribute('href', '/admin');
  else await expect(banner.getByRole('link')).toHaveCount(1);
  await expectTextFontLoaded(page);
  expect(
    await page.evaluate(() =>
      [...document.fonts].some(
        (face) => face.family.includes('Cormorant') && face.status === 'loaded',
      ),
    ),
  ).toBe(true);

  const viewport = page.viewportSize()!;
  const storedTheme = await page.evaluate(() => localStorage.getItem('theme'));
  const tab = tabKey(page);
  const back = () => page.keyboard.press('Shift+' + tab);
  const controls = signedIn ? [theme, language, dashboard] : [theme, language];
  // Both visits start in the default dark theme. Walk back to the skip link after
  // each pass and switch twice per size so the recipe journey keeps its theme.
  await page.keyboard.press(tab);
  for (const [width, size] of [
    [320, '14px'],
    [320, '12px'],
    [320, ''],
    [320, '200%'],
    [PHONE.width, ''],
    [PHONE.width, '200%'],
  ] as const) {
    await page.setViewportSize({ ...PHONE, width });
    await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
    for (const light of [false, true]) {
      await tabThroughHeader(page, home, controls);
      await expect(theme).toHaveAttribute('aria-pressed', String(light));
      expect(await page.evaluate(() => document.documentElement.dataset.theme === 'light')).toBe(
        light,
      );
      if (signedIn) await back();
      await expect(language).toBeFocused();
      await expectLanguagePanel(page, language, width === 320 && size === '' && !light);
      await back();
      await expect(theme).toBeFocused();
      await page.keyboard.press('Space');
      await expect(theme).toHaveAttribute('aria-pressed', String(!light));
      await back();
      await back();
    }
  }
  await page.evaluate((stored) => {
    document.documentElement.style.fontSize = '';
    if (stored === null) localStorage.removeItem('theme');
  }, storedTheme);
  await page.setViewportSize(viewport);
  await page.keyboard.press(tab);
}

/** Gives the header another name and icon, without a request: the settings have no icon here. */
async function writeSiteName(home: Locator, icon: string, name: string) {
  await home.evaluate((link) => link.querySelector('[aria-hidden]')?.remove());
  await writeText(home, name);
  if (!icon) return;
  await home.evaluate((link, value) => {
    const span = document.createElement('span');
    span.ariaHidden = 'true';
    span.className = 'mr-1';
    span.textContent = value;
    link.prepend(span);
  }, icon);
}

/** The name, its icon and the buttons of a signed-in admin are whole, side by side. */
async function expectNameBesideButtons(page: Page, icon: string, name: string) {
  const banner = page.getByRole('banner');
  const [home, dashboard] = await banner.getByRole('link').all();
  await expect(home!).toHaveAccessibleName(name);
  await expectWholeName(home!, name);
  if (icon) await expectWholeName(home!.locator('[aria-hidden]'), icon);
  expect(
    await dashboard!.evaluate((node) => node.scrollWidth - node.clientWidth),
    'width of the dashboard label out of its button',
  ).toBeLessThanOrEqual(0);
  await expectFitsScreen(page);
  let right = 0;
  const [theme, language] = await banner.getByRole('button').all();
  for (const control of [home!, theme!, language!, dashboard!]) {
    const box = (await control.boundingBox())!;
    expect(box.x, 'start of a control, after the previous one').toBeGreaterThanOrEqual(right);
    right = box.x + box.width;
  }
}

/**
 * The labels of the buttons come back at 40rem, a width that follows the default size of the
 * browser but not the size set on the page. Twice as large, they must leave ordinary names whole.
 */
async function expectNameAroundBreakpoint(page: Page, labels: Labels) {
  const banner = page.getByRole('banner');
  const home = banner.getByRole('link').first();
  const dashboard = banner.getByRole('link').last();
  const language = banner.getByRole('button', { name: labels.changeLanguage });
  const viewport = page.viewportSize()!;
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  for (const [standard, breakpoint, height] of [
    [16, 640, 553],
    [12, 480, 812],
  ] as const) {
    await cdp.send('Page.setFontSizes', { fontSizes: { standard } });
    for (const [icon, name] of [
      ['', 'Carta Cocktail'],
      ['🍹', 'Chez Lulu'],
      ['🍸', 'Carta'],
    ] as const) {
      await writeSiteName(home, icon, name);
      for (const width of [breakpoint - 1, breakpoint, breakpoint + 1]) {
        await page.setViewportSize({ width, height });
        const label = dashboard.locator('span');
        const isLabelShown = async () => (await label.boundingBox())!.width > 1;
        await expect.poll(isLabelShown, `label at ${width} px`).toBe(width >= breakpoint);
        await test.step(`${icon} ${name} at ${width} px, ${standard} px by default`, async () => {
          await expectNameBesideButtons(page, icon, name);
          for (const link of width === breakpoint ? [home, dashboard] : []) {
            await link.focus();
            await expectHeaderFocus(link);
          }
          await language.press('Enter');
          await expect(banner.getByRole('menu')).toBeInViewport({ ratio: 1 });
          await expectNameBesideButtons(page, icon, name);
          await page.keyboard.press('Escape');
        });
      }
    }
  }
  await writeSiteName(home, '', 'Carta Cocktail');
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16 } });
  await cdp.detach();
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await page.setViewportSize(viewport);
}

/** What the count of results covers, and whether the field leaves its place or its text no room. */
async function searchCollisions(page: Page, labels: Labels) {
  const toolbar = page.locator('.menu-toolbar');
  const field = toolbar.getByRole('searchbox', { name: labels.search });
  const box = (await field.boundingBox())!;
  const count = (await toolbar.locator('[aria-live]').boundingBox())!;
  const icon = (await toolbar.locator('svg').first().boundingBox())!;
  const clear = (await toolbar.getByRole('button', { name: labels.clearSearch }).boundingBox())!;
  const views = (await toolbar.getByRole('group', { name: labels.viewMode }).boundingBox())!;
  // Where the typed text shows: the field without its borders and padding
  const { start, end, rem } = await field.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      start: parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      end: parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight),
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    };
  });
  const text = { ...box, x: box.x + start, width: box.width - start - end };
  const overlap = (a: typeof box, b: typeof box) =>
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;
  const checks = {
    'count over the icon': overlap(count, icon),
    'count over the typed text': overlap(count, text),
    'count over the clear button': overlap(count, clear),
    'count over the view button': overlap(count, views),
    'field over the view button': overlap(box, views),
    // An empty area overlaps nothing. Half a rem holds about one letter.
    'no room for the typed text': text.width < rem / 2,
  };
  return Object.entries(checks).flatMap(([name, found]) => (found ? [name] : []));
}

/** At the normal size, the count stays on one line in the field, before the clear button. */
async function expectCountInField(field: Locator, count: Locator) {
  const box = (await field.boundingBox())!;
  const text = (await count.boundingBox())!;
  expect(await countLines(count), 'lines of the count').toBe(1);
  expect(box.height, 'height of the field').toBe(48);
  expect(box.x + box.width - text.x - text.width, 'space after the count').toBeCloseTo(44, 0);
  expect(text.y + text.height / 2, 'middle of the count').toBeCloseTo(box.y + box.height / 2, 0);
}

/**
 * The count leaves the search usable, without and with a result, at the normal size and with the
 * text twice as large. The search filters in the page, without a request.
 */
async function expectSearchCountFits(page: Page, labels: Labels, cocktailName: string) {
  const toolbar = page.locator('.menu-toolbar');
  const field = toolbar.getByRole('searchbox', { name: labels.search });
  const count = toolbar.locator('[aria-live="polite"]');
  const before = await page.evaluate(() => document.documentElement.style.fontSize);
  for (const size of ['', '200%']) {
    await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
    const { height } = (await toolbar.boundingBox())!;
    for (const [query, results] of [
      ['zzzz', 0],
      [cocktailName, 1],
    ] as const) {
      await field.fill(query);
      await expect(count).toHaveText(labels.results(results), { useInnerText: true });
      await expect(count).toBeVisible();
      const found = await searchCollisions(page, labels);
      expect(found, `${labels.results(results)}, text at ${size || '100%'}`).toEqual([]);
      await expectUnclippedText(count);
      await expectFitsScreen(page);
      // A taller toolbar would cover the title that a section link brings under it
      expect((await toolbar.boundingBox())!.height, 'height of the toolbar').toBe(height);
      if (size === '') await expectCountInField(field, count);
    }
    await toolbar.getByRole('button', { name: labels.clearSearch }).click();
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await expect(count).toBeEmpty();
    await expectFitsScreen(page);
  }
  await page.evaluate((value) => (document.documentElement.style.fontSize = value), before);
}

/** The list can extend down the page. Tab must reach every choice without scrolling sideways. */
async function expectUnitListFits(page: Page) {
  const trigger = page.getByRole('term').getByRole('button', { expanded: true });
  await expect(trigger).toBeVisible();
  const panel = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`);
  const options = panel.getByRole('button');
  // The original and at least one conversion are both present before we walk the list.
  await expect(options.nth(1)).toBeVisible();
  await expectFitsScreen(page);

  const quantity = await trigger.boundingBox();
  const list = await panel.boundingBox();
  const rem = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  expect(list!.x).toBeCloseTo(quantity!.x, 1);
  expect(list!.x).toBeGreaterThanOrEqual(0);
  expect(list!.x + list!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(list!.y).toBeCloseTo(quantity!.y + quantity!.height + rem / 4, 1);
  if (rem === 16) expect(list!.width).toBe(192);

  for (const option of await options.all()) {
    await page.keyboard.press('Tab');
    await expect(option).toBeFocused();
    const box = await option.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(list!.x);
    expect(box!.x + box!.width).toBeLessThanOrEqual(list!.x + list!.width);
    await expectUnclippedText(option);
  }
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
}

async function checkUnitListByKeyboard(page: Page, quantity: Locator) {
  await quantity.press('Enter');
  await expectUnitListFits(page);
  await page.keyboard.press('Escape');
  await expect(quantity).toBeFocused();
}

/** Whether the ingredient's name is under its quantity, rather than beside it. */
async function isNameUnderQuantity(page: Page) {
  const quantity = await page.getByRole('term').boundingBox();
  const name = await page.getByRole('definition').boundingBox();
  return name!.y >= quantity!.y + quantity!.height;
}

/** The arrow of a quantity on several lines stays beside its last word, at its size. */
async function expectArrowAfterLastWord(quantity: Locator) {
  const { lines, pose, ...arrow } = await quantity.evaluate(async (button) => {
    // Closing the list turns the arrow, and its box is wider halfway: read it at rest. As in
    // expectAccessible, neither a cancelled transition nor an endless animation decides the result.
    // Asked again after each wait: a transition that replaces a cancelled one counts too.
    const moving = () =>
      button
        .getAnimations({ subtree: true })
        .filter(
          ({ playState, effect }) =>
            playState === 'running' && effect?.getComputedTiming().endTime !== Infinity,
        );
    for (let left = moving(); left.length > 0; left = moving()) {
      await Promise.allSettled(left.map(({ finished }) => finished));
    }

    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const range = document.createRange();
    range.selectNodeContents(button.querySelector('span')!);
    const words = [...range.getClientRects()];
    const last = words.at(-1)!;
    const svg = button.querySelector('svg')!;
    const { left, top, width, height } = svg.getBoundingClientRect();
    const { rotate, transform } = getComputedStyle(svg);
    return {
      lines: new Set(words.map(({ top }) => top)).size,
      gap: (left - last.right) / rem,
      offCentre: (top + height / 2 - (last.top + last.height / 2)) / rem,
      width: width / rem,
      pose: `box of ${width} x ${height} px, rotate ${rotate}, transform ${transform}`,
    };
  });
  expect(lines, 'lines of the quantity').toBeGreaterThan(1);
  expect(arrow.gap, `gap before the arrow, in rem (${pose})`).toBeCloseTo(0.25, 1);
  expect(arrow.offCentre, `arrow on the line of the last word, in rem (${pose})`).toBeCloseTo(0, 1);
  expect(arrow.width, `width of the arrow, in rem (${pose})`).toBeCloseTo(0.75, 1);
}

/** On paper with the text twice as large, the number of glasses grows inside the card, by the title. */
async function expectPrintedCountInCard(page: Page, count: Locator) {
  await page.setViewportSize(PAPER);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const card = await page.locator('#recipe-card').boundingBox();
  const title = await page.getByRole('heading', { name: 'Ingredients' }).boundingBox();
  const number = await count.boundingBox();
  expect(number!.x + number!.width).toBeLessThan(card!.x + card!.width);
  expect(number!.y).toBeLessThan(title!.y + title!.height);
  await expect(count).toHaveCSS('font-size', '28px');
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await page.setViewportSize(PHONE);
}

/** The recipe with the text twice as large: the page fits, and its long names are whole. */
async function expectLargeTextFits(page: Page, cocktailName: string) {
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expectFitsScreen(page);
  await expectWholeName(page.getByRole('heading', { level: 1 }), cocktailName);
  await expectWholeName(page.getByRole('definition'), 'Lime');

  // Leaving the field clears its error, which must not move the button pressed next
  const glasses = page.getByRole('spinbutton');
  const next = page.getByRole('term').getByRole('button');
  await glasses.fill('');
  await expect(glasses).toHaveAttribute('aria-invalid', 'true');
  await expectFitsScreen(page);
  const pressed = await next.boundingBox();
  await glasses.blur();
  await expect(glasses).not.toHaveAttribute('aria-invalid');
  expect(await next.boundingBox()).toEqual(pressed);
  await checkUnitListByKeyboard(page, next);

  // On the narrowest phone, a quantity of three figures wraps within the screen
  const count = await glasses.inputValue();
  await page.setViewportSize({ width: 320, height: PHONE.height });
  await glasses.fill('999');
  await expect(next).toContainText('999');
  await expectFitsScreen(page);
  await expectArrowAfterLastWord(next);
  await checkUnitListByKeyboard(page, next);
  await glasses.fill(count);
  await page.setViewportSize(PHONE);
}

/**
 * The recipe with the text of the browser twice as large. Unlike a size set on the page, the media
 * queries follow it: the name of the ingredient goes under its quantity.
 */
async function expectLargeBrowserTextFits(page: Page, cocktailName: string) {
  const cdp = await page.context().newCDPSession(page);
  const setTextSize = (standard: number) =>
    cdp.send('Page.setFontSizes', { fontSizes: { standard } });

  expect(await isNameUnderQuantity(page), 'name under its quantity at normal size').toBe(false);
  await setTextSize(32);
  await expect.poll(() => isNameUnderQuantity(page), 'name under its quantity').toBe(true);
  await expectFitsScreen(page);
  await expectWholeName(page.getByRole('heading', { level: 1 }), cocktailName);
  await expectWholeName(page.getByRole('definition'), 'Lime');
  await setTextSize(16);
  await expect.poll(() => isNameUnderQuantity(page), 'name back beside its quantity').toBe(false);
  await cdp.detach();
}

/** The recipe at the normal size on the narrowest phone: the name stays beside its quantity. */
async function expectNarrowPhoneFits(page: Page) {
  await page.setViewportSize({ width: 320, height: PHONE.height });
  await expectFitsScreen(page);
  expect(await isNameUnderQuantity(page), 'name under its quantity at 320 px').toBe(false);
  await page.setViewportSize(PHONE);
}

/** A quantity in a unit of the user, without conversion or arrow, stays on one line beside "Gin". */
async function expectCustomQuantityFits(page: Page) {
  const term = page.getByRole('term');
  // Added beside the trigger, hidden meanwhile: React keeps the nodes it wrote
  await term.evaluate((node) => {
    (node.firstElementChild as HTMLElement).style.display = 'none';
    const quantity = document.createElement('span');
    quantity.textContent = '3 grandes pincées généreuses';
    node.append(quantity);
  });
  for (const width of [320, PHONE.width]) {
    await page.setViewportSize({ width, height: PHONE.height });
    await expectFitsScreen(page);
    const lines = await countLines(term.locator('span').last());
    expect(lines, `lines of a custom quantity at ${width} px`).toBe(1);
  }
  await term.evaluate((node) => {
    node.lastElementChild!.remove();
    (node.firstElementChild as HTMLElement).style.display = '';
  });
}

/**
 * With a word too long for the window, the list ends exactly at the edge of the page, also when a
 * scrollbar takes some of it. A headless browser hides its own: a margin of the body stands for it,
 * which 100vw does not see either.
 */
async function expectListReachesPageEdge(page: Page) {
  for (const scrollbar of [0, 34]) {
    await page.evaluate((width) => (document.body.style.marginRight = `${width}px`), scrollbar);
    await expectFitsScreen(page);
    const list = await page.locator('#recipe-card dl').boundingBox();
    const edge = page.viewportSize()!.width - scrollbar;
    expect(list!.x + list!.width, `end of the list, scrollbar of ${scrollbar} px`).toBeCloseTo(
      edge,
      0,
    );
  }
  await page.evaluate(() => (document.body.style.marginRight = ''));
}

/**
 * At the normal size, a word that fits in the window beside its quantity stays whole, even past the
 * recipe, and one that cannot fit breaks within the screen. A short name leaves its quantity on one
 * line.
 */
async function expectLongWordsFit(page: Page) {
  const quantity = page.getByRole('term').getByRole('button').locator('span').first();
  const name = page.getByRole('definition');
  const quantityBefore = await writeText(quantity, '2½ cuillères à soupe');
  const nameBefore = await writeText(name, 'Passionsfruchtsirup');
  await expectFitsScreen(page);
  await expectWholeName(name, 'Passionsfruchtsirup');
  expect(await countLines(name), 'lines of a word that fits').toBe(1);
  expect(await countLines(quantity), 'lines of the quantity beside it').toBe(1);

  const tooWide = 'Passionsfruchtsirup'.padEnd(63, 'e');
  await writeText(name, tooWide);
  await expectFitsScreen(page);
  await expectWholeName(name, tooWide);
  expect(await countLines(name), 'lines of a word that cannot fit').toBeGreaterThan(1);
  await expectArrowAfterLastWord(page.getByRole('term').getByRole('button'));

  await page.setViewportSize({ width: 816, height: 900 });
  await expectListReachesPageEdge(page);
  expect(await countLines(name), 'lines of the same word at 816 px').toBeGreaterThan(1);

  await page.setViewportSize({ width: 1280, height: 900 });
  await expectFitsScreen(page);
  await expectWholeName(name, tooWide);
  expect(await countLines(name), 'lines of the same word in a wide window').toBe(1);

  await page.setViewportSize({ width: 320, height: PHONE.height });
  await writeText(quantity, '10 cuillères à soupe');
  await writeText(name, 'Gin');
  await expectFitsScreen(page);
  expect(await countLines(quantity), 'lines of a quantity beside a short name').toBe(1);
  await expectCustomQuantityFits(page);

  await writeText(quantity, quantityBefore);
  await writeText(name, nameBefore);
  await page.setViewportSize(PHONE);
}

async function createMenuWith(
  request: APIRequestContext,
  cocktailName: string,
  menuName = uniqueName('Layout'),
  sectionName?: string,
) {
  const api = new AdminApi(request);
  const cocktail = await api.createCocktail(cocktailName, 'trait');
  return api.createPublicMenu(menuName, [cocktail.id], sectionName ?? {});
}

test.describe('on a 375 px phone', () => {
  test.use({ viewport: PHONE });

  test('the public pages fit the screen, from compact rows to a printable recipe', async ({
    page,
    request,
  }) => {
    const cocktailName = uniqueName('Le Grand Voyageur du Bout du Monde');
    const menuName = unbrokenName();
    const menu = await createMenuWith(request, cocktailName, menuName, UNBROKEN_SECTION);
    const menuCard = page.getByRole('heading', { level: 2, name: menuName });
    const menuTitle = page.getByRole('heading', { level: 1, name: menuName });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectWholeName(menuCard, menuName);
    await expectFitsScreen(page);

    await page.goto(`/menu/${menu.slug}`);
    await expectWholeName(menuTitle, menuName);
    const cocktailTitle = page.getByRole('heading', { level: 2, name: cocktailName });
    await expectWholeName(cocktailTitle, cocktailName);
    await expect(page.getByTestId('public-cocktails-list-view')).toBeVisible();
    await expectPhoneHeader(page, false);
    await expectSearchCountFits(page, labelsFor('en'), cocktailName);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await expectWholeName(cocktailTitle, cocktailName);
    await expectFitsScreen(page);
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    // On a phone, only the button of the other view shows: one tap switches
    await expect(page.getByRole('button', { name: 'List view' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expectFitsScreen(page);

    await page.getByRole('button', { name: 'Grid view' }).click();
    await expect(page.getByTestId('public-cocktails-grid-view')).toBeVisible();
    await expectFitsScreen(page);

    await page.getByText(cocktailName).click();
    await expect(page.getByRole('heading', { level: 1, name: cocktailName })).toBeVisible();
    await expectWholeName(page.getByRole('link', { name: `Back to menu, ${menuName}` }), menuName);
    await expectFitsScreen(page);

    await page.getByRole('button', { name: '1 dash' }).click();
    await expectUnitListFits(page);
    const cup = page.getByRole('button', { name: '0.0024 cup' });
    await cup.click();
    await expect(cup).toBeVisible();
    await page.getByRole('button', { name: 'Light theme' }).click();
    await expectFitsScreen(page);

    const glasses = page.getByRole('spinbutton', { name: 'Number of glasses' });
    await glasses.fill('');
    await expect(glasses).toHaveAccessibleDescription('Whole number from 1 to 999');
    await expectFitsScreen(page);
    await glasses.fill('4');
    const scaledCup = page.getByRole('button', { name: '0.0096 cup' });
    await expect(scaledCup).toBeVisible();

    // A keyboard print shortcut can leave the list open. Only the chosen dose should print, with
    // the number of glasses it is for.
    await scaledCup.click();
    const original = page.getByRole('button', { name: '4 dashes' });
    await expect(original).toBeVisible();
    const printedCount = page.getByText('4', { exact: true });
    await expect(printedCount).toBeHidden();
    const banner = page.getByRole('banner');
    const navigation = page.getByRole('navigation');
    const footer = page.getByRole('contentinfo');
    await expect(banner).toBeVisible();
    await expect(navigation).toBeVisible();
    await expect(footer).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(banner).toBeHidden();
    await expect(navigation).toBeHidden();
    await expect(footer).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: cocktailName })).toBeVisible();
    await expect(scaledCup).toBeVisible();
    await expect(page.getByRole('term')).toHaveText('0.0096 cup', { useInnerText: true });
    await expect(page.getByText('Number of glasses')).toBeVisible();
    await expect(printedCount).toBeVisible();
    await expect(glasses).toBeHidden();
    // Beside the title: a line of its own would push an ingredient or a step to the next small page
    const title = await page.getByRole('heading', { name: 'Ingredients' }).boundingBox();
    const count = await printedCount.boundingBox();
    expect(count!.y).toBeLessThan(title!.y + title!.height);
    await expectPrintedCountInCard(page, printedCount);

    await page.emulateMedia({ media: 'screen' });
    await original.click();
    await expect(original).toBeVisible();
    await expectLargeTextFits(page, cocktailName);
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    await expectLargeBrowserTextFits(page, cocktailName);
    await expectNarrowPhoneFits(page);
    await expectLongWordsFit(page);

    // The same name on the way back, in French, then with the text twice as large
    await page.getByRole('button', { name: /Change language/ }).click();
    await page.getByRole('menuitemradio', { name: 'Français' }).click();
    const back = page.getByRole('link', { name: `Retour à la carte, ${menuName}` });
    await expectWholeName(back, menuName);
    await expectFitsScreen(page);
    await expectLargeTextFits(page, cocktailName);
    await expectWholeName(back, menuName);

    await back.click();
    await expectWholeName(menuTitle, menuName);
    await expectWholeName(page.getByRole('heading', { name: UNBROKEN_SECTION }), UNBROKEN_SECTION);
    await expectFitsScreen(page);
    await expectSearchCountFits(page, labelsFor('fr'), cocktailName);

    await page.getByRole('banner').getByRole('link').click();
    await expectWholeName(menuCard, menuName);
    await expectFitsScreen(page);
  });
});

test.describe('with the dashboard link', () => {
  test.use({ storageState: ADMIN_STATE_FILE });

  test('a menu opens as photo cards on a wider screen', async ({ page, request }) => {
    const cocktailName = uniqueName('Negroni');
    const menu = await createMenuWith(request, cocktailName);

    await page.goto(`/menu/${menu.slug}`);
    await expect(page.getByText(cocktailName)).toBeVisible();
    await expect(page.getByTestId('public-cocktails-grid-view')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectPhoneHeader(page, true);
    // French has the longest label, "Tableau de bord"
    await page.getByRole('button', { name: /Change language/ }).click();
    await page.getByRole('menuitemradio', { name: 'Français' }).click();
    await expectNameAroundBreakpoint(page, labelsFor('fr'));
  });
});

test('the photo grid holds 1, 2, 4 and 4 columns at 375, 768, 1280 and 1920 px', async ({
  page,
  request,
}) => {
  const menu = await createMenuWith(request, uniqueName('Spritz'));
  const grid = page.getByTestId('public-cocktails-grid-view');

  for (const [width, columns] of [
    [375, 1],
    [768, 2],
    [1280, 4],
    [1920, 4],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/menu/${menu.slug}`);
    // A phone opens the menu as rows: its only toggle button switches to the grid
    if (width < 640) await page.getByRole('button', { name: 'Grid view' }).click();
    await expect(grid).toBeVisible();
    const tracks = await grid.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
    );
    expect(tracks, `columns at ${width} px`).toBe(columns);
  }
});
