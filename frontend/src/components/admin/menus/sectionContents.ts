import type { MenuDetail } from '../../../types';
import { isBottleMenu } from '../../../utils/menuType';
import { isEmptyBottle } from './menuBottleGroups';

/**
 * What guests get of a section: `empty` (no item), `nothingVisible` (every item
 * hidden, or an empty bottle) or `visible`. The public menu leaves out a section
 * without a visible item.
 */
export type SectionContent = 'empty' | 'nothingVisible' | 'visible';

interface SectionItem {
  sectionId: number | null;
  visible: boolean;
}

/** The items of the menu, with whether guests see them, by the rule of the public menu. */
function sectionItems(menu: MenuDetail): SectionItem[] {
  if (isBottleMenu(menu)) {
    return menu.bottles.map((entry) => ({
      sectionId: entry.menuSectionId,
      visible: !entry.isHidden && !isEmptyBottle(entry.bottle),
    }));
  }
  return menu.cocktails.map((entry) => ({
    sectionId: entry.menuSectionId,
    visible: !entry.isHidden,
  }));
}

/** What guests get of each section of the menu, by section id. */
export function sectionContents(menu: MenuDetail): Map<number, SectionContent> {
  const items = sectionItems(menu);
  return new Map(
    menu.sections.map((section) => {
      const inSection = items.filter((item) => item.sectionId === section.id);
      if (inSection.length === 0) return [section.id, 'empty'];
      return [section.id, inSection.some((item) => item.visible) ? 'visible' : 'nothingVisible'];
    }),
  );
}
