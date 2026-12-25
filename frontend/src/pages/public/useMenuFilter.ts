import { useDeferredValue, useMemo } from 'react';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import type { MenuSection, PublicMenu, PublicMenuBottle, PublicMenuCocktail } from '../../types';
import {
  getBottleSearchText,
  getCocktailSearchText,
  matchesSearchText,
  type LocalizeName,
} from '../../utils/cocktailSearch';
import { isBottleMenu } from '../../utils/menuType';

type MenuItem = PublicMenuCocktail | PublicMenuBottle;

/**
 * - `section`: a section defined by the admin;
 * - `unsectioned`: items left out of every section, shown last and untitled;
 * - `category`: default grouping of a bottle menu without sections;
 * - `all`: a cocktail menu without sections, shown as one untitled list.
 */
export type MenuBlockKind = 'section' | 'unsectioned' | 'category' | 'all';

export interface MenuBlock<Item> {
  /** DOM id of the block, the target of the section navigation. */
  anchorId: string;
  title: string;
  kind: MenuBlockKind;
  items: Item[];
}

/** Identical bottles (same name, capacity, category and strength) shown as one row. */
export interface BottleGroupEntry {
  key: string;
  name: string;
  alcoholPercentage: number | null;
  capacityMl: number;
  count: number;
  locations: { name: string; count: number }[];
}

export interface MenuFilterResult {
  cocktailBlocks: MenuBlock<PublicMenuCocktail>[];
  bottleBlocks: MenuBlock<BottleGroupEntry>[];
  /** Cocktails or bottle rows left once the search and the filter are applied. */
  resultCount: number;
  /** False when the menu has nothing to show, whatever the search or the filter. */
  hasItems: boolean;
}

interface IndexedMenu {
  cocktailBlocks: MenuBlock<PublicMenuCocktail>[];
  bottleBlocks: MenuBlock<PublicMenuBottle>[];
  /** Normalized searchable text of each menu item, by menu item id. */
  searchTexts: Map<number, string>;
}

/**
 * Each section in the admin's order, then the items left out of every section.
 * "Without a section" is the admin's word: a guest would read it as the first chapter
 * of the menu, so these items close the menu, untitled and out of the section navigation.
 */
function splitBySection<Item extends MenuItem>(
  items: Item[],
  sections: MenuSection[],
): MenuBlock<Item>[] {
  return [
    ...sections.map((section): MenuBlock<Item> => ({
      anchorId: `section-${section.id}`,
      title: section.name,
      kind: 'section',
      items: items.filter((item) => item.menuSectionId === section.id),
    })),
    {
      anchorId: 'section-unsectioned',
      title: '',
      kind: 'unsectioned',
      items: items.filter((item) => !item.menuSectionId),
    },
  ];
}

/**
 * One block per category name. Bottles arrive in the admin's order (position),
 * so each block takes the place of its first bottle.
 */
function splitByCategory(
  bottles: PublicMenuBottle[],
  localize: LocalizeName,
): MenuBlock<PublicMenuBottle>[] {
  const blocks = new Map<string, MenuBlock<PublicMenuBottle>>();
  for (const menuBottle of bottles) {
    // Every bottle has a category: the public route always sends it (PublicMenuBottle)
    const { category } = menuBottle.bottle;
    const title = localize(category);
    let block = blocks.get(title);
    if (!block) {
      block = {
        anchorId: `section-category-${category.id}`,
        title,
        kind: 'category',
        items: [],
      };
      blocks.set(title, block);
    }
    block.items.push(menuBottle);
  }
  return [...blocks.values()];
}

function indexMenu(menu: PublicMenu, localize: LocalizeName): IndexedMenu {
  const { sections } = menu;
  const searchTexts = new Map<number, string>();

  if (isBottleMenu(menu)) {
    const bottles = menu.bottles.filter((item) => !item.isHidden);
    bottles.forEach((item) => searchTexts.set(item.id, getBottleSearchText(item.bottle, localize)));
    const bottleBlocks =
      sections.length > 0 ? splitBySection(bottles, sections) : splitByCategory(bottles, localize);
    return { cocktailBlocks: [], bottleBlocks, searchTexts };
  }

  const cocktails = menu.cocktails.filter((item) => !item.isHidden);
  cocktails.forEach((item) =>
    searchTexts.set(item.id, getCocktailSearchText(item.cocktail, localize)),
  );
  const cocktailBlocks =
    sections.length > 0
      ? splitBySection(cocktails, sections)
      : [{ anchorId: 'section-all', title: '', kind: 'all' as const, items: cocktails }];
  return { cocktailBlocks, bottleBlocks: [], searchTexts };
}

/**
 * Groups identical bottles, keeping the order of the menu (bottle positions):
 * a group takes the place of its first bottle.
 */
export function groupMenuBottles(bottles: PublicMenuBottle[]): BottleGroupEntry[] {
  const groups = new Map<string, BottleGroupEntry>();
  for (const { bottle } of bottles) {
    const key = `${bottle.name.toLowerCase()}|${bottle.capacityMl}|${bottle.categoryId}|${bottle.alcoholPercentage ?? ''}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        name: bottle.name,
        alcoholPercentage: bottle.alcoholPercentage,
        capacityMl: bottle.capacityMl,
        count: 0,
        locations: [],
      };
      groups.set(key, group);
    }
    group.count++;
    if (bottle.location) addLocation(group, bottle.location);
  }
  for (const group of groups.values()) {
    group.locations.sort((a, b) => b.count - a.count);
  }
  return [...groups.values()];
}

function addLocation(group: BottleGroupEntry, location: string) {
  const existing = group.locations.find(
    (item) => item.name.toLowerCase() === location.toLowerCase(),
  );
  if (existing) existing.count++;
  else group.locations.push({ name: location, count: 1 });
}

function keepMatches<Item extends MenuItem>(
  blocks: MenuBlock<Item>[],
  matches: (item: Item) => boolean,
): MenuBlock<Item>[] {
  return blocks
    .map((block) => ({ ...block, items: block.items.filter(matches) }))
    .filter((block) => block.items.length > 0);
}

function filterMenu(indexed: IndexedMenu, query: string, availableOnly: boolean): MenuFilterResult {
  const matches = (item: MenuItem) =>
    matchesSearchText(indexed.searchTexts.get(item.id) ?? '', query);
  const cocktailBlocks = keepMatches(
    indexed.cocktailBlocks,
    (item) => (!availableOnly || item.cocktail.available) && matches(item),
  );
  const bottleBlocks = keepMatches(indexed.bottleBlocks, matches).map((block) => ({
    ...block,
    items: groupMenuBottles(block.items),
  }));
  const resultCount = [...cocktailBlocks, ...bottleBlocks].reduce(
    (total, block) => total + block.items.length,
    0,
  );
  return { cocktailBlocks, bottleBlocks, resultCount, hasItems: indexed.searchTexts.size > 0 };
}

/**
 * Blocks of a public menu filtered by the search and, for cocktails, by what the bar can
 * make now. The searchable text is built once per menu and language; typing only runs the
 * matching, with a deferred query so the input stays responsive on a slow phone.
 */
export function useMenuFilter(
  menu: PublicMenu,
  query: string,
  availableOnly = false,
): MenuFilterResult {
  const localize = useLocalizedName();
  const deferredQuery = useDeferredValue(query);

  const indexed = useMemo(() => indexMenu(menu, localize), [menu, localize]);
  return useMemo(
    () => filterMenu(indexed, deferredQuery, availableOnly),
    [indexed, deferredQuery, availableOnly],
  );
}
