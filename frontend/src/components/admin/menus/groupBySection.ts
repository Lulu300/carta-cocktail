import type { MenuSection } from '../../../types';
import { moveItem } from './moveItem';

export interface SectionGroup<T> {
  /** Null for the items outside any section. */
  section: MenuSection | null;
  items: T[];
}

/**
 * The items of a menu under their section, in display order: the items outside
 * any section first, then every section in the given order, empty ones included.
 * An item whose section no longer exists counts as outside any section.
 */
export function groupBySection<T extends { menuSectionId: number | null }>(
  items: T[],
  sections: MenuSection[],
): SectionGroup<T>[] {
  const sectionIds = new Set(sections.map((section) => section.id));
  const isInSection = (item: T) =>
    item.menuSectionId !== null && sectionIds.has(item.menuSectionId);

  return [
    { section: null, items: items.filter((item) => !isInSection(item)) },
    ...sections.map((section) => ({
      section,
      items: items.filter((item) => item.menuSectionId === section.id),
    })),
  ];
}

/**
 * Every item of the menu in display order, after moving one item inside the
 * group at `groupIndex`: the full new order that the server stores.
 */
export function moveWithinGroup<T>(
  groups: SectionGroup<T>[],
  groupIndex: number,
  from: number,
  to: number,
): T[] {
  return groups.flatMap((group, index) =>
    index === groupIndex ? moveItem(group.items, from, to) : group.items,
  );
}

/** Why a change does nothing on a menu: it is already as wished, or what it needs is gone. */
export type NothingToDo = 'done' | 'impossible';

/** A click on an up or down button: the item goes past the neighbour it had on that side. */
export interface Move {
  key: string;
  neighbour: string;
  direction: 'up' | 'down';
}

/**
 * Every item of the menu in display order, after the move. It says "past this neighbour" rather
 * than "one place up", so it keeps its meaning on a menu that changed since. It is done when the
 * two are already in that order, and impossible when they no longer share a group.
 */
export function movePast<T>(
  groups: SectionGroup<T>[],
  keyOf: (item: T) => string,
  { key, neighbour, direction }: Move,
): T[] | NothingToDo {
  for (const [groupIndex, { items }] of groups.entries()) {
    const from = items.findIndex((item) => keyOf(item) === key);
    const to = items.findIndex((item) => keyOf(item) === neighbour);
    if (from === -1 || to === -1) continue;
    const isBehind = direction === 'up' ? to < from : from < to;
    return isBehind ? moveWithinGroup(groups, groupIndex, from, to) : 'done';
  }
  return 'impossible';
}
