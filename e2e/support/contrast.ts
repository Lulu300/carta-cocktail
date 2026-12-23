import { expect, type Locator } from '@playwright/test';
import type AxeCore from 'axe-core';

/** WCAG AA for a text of normal size. */
const MINIMUM_CONTRAST = 4.5;

/**
 * Every text of an element with the contrast axe computed for it, once `expectAccessible` has
 * loaded axe in the page. A text axe skipped, found hidden or could not decide has no contrast:
 * `expectAccessible` alone would let all three through. A list counts for the choice it shows.
 */
function textContrasts(box: Locator) {
  return box.evaluate(async (element) => {
    const { axe } = window as unknown as { axe: typeof AxeCore };
    const { passes, violations } = await axe.run(document, {
      runOnly: ['color-contrast'],
      elementRef: true,
    });
    const nodes = [...passes, ...violations].flatMap((rule) => rule.nodes);
    const ownText = (candidate: Element) => {
      if (candidate instanceof HTMLOptionElement) return undefined;
      if (candidate instanceof HTMLSelectElement) return candidate.selectedOptions[0]?.label;
      const hasOwnText = [...candidate.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      return hasOwnText ? candidate.textContent?.trim() : undefined;
    };
    return [...element.querySelectorAll('*')].flatMap((candidate) => {
      const text = ownText(candidate);
      if (!text) return [];
      const data = nodes.find((node) => node.element === candidate)?.any[0]?.data as
        { contrastRatio?: number; bgColor?: string } | undefined;
      return [{ text, contrast: data?.contrastRatio, background: data?.bgColor }];
    });
  });
}

/**
 * Checks that an element shows these texts and no other, in this order, each one readable.
 * Call `expectAccessible` first. Gives the background of the first text.
 */
export async function expectReadable(box: Locator, texts: string[]): Promise<string | undefined> {
  const measured = await textContrasts(box);
  expect(measured.map(({ text }) => text)).toEqual(texts);
  expect(measured.filter(({ contrast }) => !(contrast && contrast >= MINIMUM_CONTRAST))).toEqual(
    [],
  );
  return measured[0]?.background;
}
