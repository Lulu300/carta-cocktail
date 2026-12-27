import { describe, expect, it } from 'vitest';
import { renderHook } from '../../test/test-utils';
import {
  buildBottle,
  buildCategory,
  buildPublicMenu,
  buildPublicMenuBottle,
  buildPublicMenuCocktail,
  buildMenuSection,
} from '../../test/factories';
import type { PublicMenu, PublicMenuBottle, PublicMenuCocktail } from '../../types';
import { bottleGroupKey, groupBottles, isGroup } from '../../utils/bottleGrouping';
import { groupMenuBottles, useMenuFilter } from './useMenuFilter';

function cocktailMenu(
  cocktails: PublicMenuCocktail[],
  overrides: Partial<PublicMenu> = {},
): PublicMenu {
  return buildPublicMenu({ type: 'COCKTAILS', cocktails, ...overrides });
}

function filter(menu: PublicMenu, query = '', availableOnly = false) {
  return renderHook(() => useMenuFilter(menu, query, availableOnly)).result.current;
}

const amer = buildCategory({ id: 1, name: 'Amer' });
const gin = buildCategory({ id: 2, name: 'Gin' });

/** Entry `id` of a bottle menu, holding bottle `id`, an "Amer" unless told otherwise. */
function menuBottle(
  id: number,
  bottle: Partial<PublicMenuBottle['bottle']> = {},
): PublicMenuBottle {
  return buildPublicMenuBottle({ id, bottle: { id, name: 'Suze', category: amer, ...bottle } });
}

function bottleMenu(bottles: PublicMenuBottle[]): PublicMenu {
  return buildPublicMenu({ type: 'APEROS', bottles });
}

describe('useMenuFilter on a bottle menu', () => {
  it('groups bottles by category when the menu has no sections', () => {
    const menu = bottleMenu([
      menuBottle(1, { name: 'Suze' }),
      menuBottle(2, { name: 'Tanqueray', categoryId: 2, category: gin }),
      menuBottle(3, { name: 'Picon' }),
    ]);

    const { bottleBlocks, cocktailBlocks, resultCount, hasItems } = filter(menu);

    expect(cocktailBlocks).toEqual([]);
    expect(bottleBlocks.map((block) => [block.kind, block.title, block.anchorId])).toEqual([
      ['category', 'Amer', 'section-category-1'],
      ['category', 'Gin', 'section-category-2'],
    ]);
    expect(bottleBlocks[0]!.items.map((row) => row.name)).toEqual(['Suze', 'Picon']);
    expect(resultCount).toBe(3);
    expect(hasItems).toBe(true);
  });

  it('orders the category blocks like the admin, by their first bottle, not by name', () => {
    const menu = bottleMenu([
      menuBottle(1, { name: 'Tanqueray', categoryId: 2, category: gin }),
      menuBottle(2, { name: 'Suze' }),
      menuBottle(3, { name: "Hendrick's", categoryId: 2, category: gin }),
    ]);

    const { bottleBlocks } = filter(menu);

    expect(bottleBlocks.map((block) => block.title)).toEqual(['Gin', 'Amer']);
    expect(bottleBlocks[0]!.items.map((row) => row.name)).toEqual(['Tanqueray', "Hendrick's"]);
  });

  it('keeps the admin order of the bottles inside a block', () => {
    const menu = bottleMenu([
      menuBottle(1, { name: 'Zubrowka' }),
      menuBottle(2, { name: 'Aperol' }),
      menuBottle(3, { name: 'Zubrowka' }),
    ]);

    const rows = filter(menu).bottleBlocks[0]!.items;

    expect(rows.map((row) => [row.name, row.count])).toEqual([
      ['Zubrowka', 2],
      ['Aperol', 1],
    ]);
  });

  it('finds a bottle without typing its accents', () => {
    const menu = bottleMenu([
      menuBottle(1, { name: 'Apéro maison' }),
      menuBottle(2, { name: 'Lillet' }),
    ]);

    const { bottleBlocks, resultCount } = filter(menu, 'apero');

    expect(bottleBlocks[0]!.items.map((row) => row.name)).toEqual(['Apéro maison']);
    expect(resultCount).toBe(1);
  });

  it('also searches the category name', () => {
    const menu = bottleMenu([
      menuBottle(1, { name: 'Tanqueray', categoryId: 2, category: gin }),
      menuBottle(2, { name: 'Suze' }),
    ]);

    expect(filter(menu, 'gin').bottleBlocks.map((block) => block.title)).toEqual(['Gin']);
  });
});

describe('useMenuFilter on a bottle menu with sections', () => {
  it('counts matching visible products separately in each section and outside them', () => {
    const menu = buildPublicMenu({
      type: 'APEROS',
      sections: [buildMenuSection({ id: 20 }), buildMenuSection({ id: 10 })],
      bottles: [
        menuBottle(1),
        { ...menuBottle(2), menuSectionId: 10 },
        { ...menuBottle(3), menuSectionId: 20 },
        { ...menuBottle(4, { name: 'SUZE' }), menuSectionId: 10 },
        { ...menuBottle(5, { location: 'Cellar' }), menuSectionId: 10, isHidden: true },
        { ...menuBottle(6, { name: 'Picon' }), menuSectionId: 20 },
      ],
    });

    const { bottleBlocks, resultCount } = filter(menu, 'suze');

    expect(resultCount).toBe(3);
    expect(bottleBlocks).toMatchObject([
      { anchorId: 'section-20', items: [{ count: 1 }] },
      { anchorId: 'section-10', items: [{ count: 2, locations: [] }] },
      { anchorId: 'section-unsectioned', items: [{ count: 1 }] },
    ]);
  });

  it('puts the bottles out of every section last, untitled', () => {
    const menu = buildPublicMenu({
      type: 'APEROS',
      bottles: [
        buildPublicMenuBottle({ id: 1, bottle: { id: 1, name: 'Suze', category: amer } }),
        buildPublicMenuBottle({
          id: 2,
          menuSectionId: 10,
          bottle: { id: 2, name: 'Lillet', category: amer },
        }),
      ],
      sections: [buildMenuSection({ id: 10, name: 'Wines' })],
    });

    const { bottleBlocks } = filter(menu);

    expect(bottleBlocks.map((block) => [block.kind, block.title])).toEqual([
      ['section', 'Wines'],
      ['unsectioned', ''],
    ]);
    expect(bottleBlocks[1]!.items.map((row) => row.name)).toEqual(['Suze']);
  });
});

describe('useMenuFilter on a cocktail menu', () => {
  it('shows a menu without sections as one untitled list', () => {
    const menu = cocktailMenu([
      buildPublicMenuCocktail({ id: 1 }),
      buildPublicMenuCocktail({ id: 2, cocktail: { name: 'Negroni' } }),
    ]);

    const { cocktailBlocks } = filter(menu);

    expect(cocktailBlocks).toHaveLength(1);
    expect(cocktailBlocks[0]).toMatchObject({ kind: 'all', title: '', anchorId: 'section-all' });
    expect(cocktailBlocks[0]!.items).toHaveLength(2);
  });

  it('lists each section in order, then the unsectioned cocktails untitled, and drops empty sections', () => {
    const menu = cocktailMenu(
      [
        buildPublicMenuCocktail({ id: 1, menuSectionId: 20 }),
        buildPublicMenuCocktail({ id: 2, cocktail: { name: 'Negroni' } }),
        buildPublicMenuCocktail({ id: 3, cocktail: { name: 'Spritz' }, menuSectionId: 10 }),
      ],
      {
        sections: [
          buildMenuSection({ id: 10, name: 'Classics' }),
          buildMenuSection({ id: 20, name: 'Signatures' }),
          buildMenuSection({ id: 30, name: 'Empty' }),
        ],
      },
    );

    const { cocktailBlocks } = filter(menu);

    expect(cocktailBlocks.map((block) => [block.kind, block.title, block.anchorId])).toEqual([
      ['section', 'Classics', 'section-10'],
      ['section', 'Signatures', 'section-20'],
      ['unsectioned', '', 'section-unsectioned'],
    ]);
    expect(cocktailBlocks[2]!.items.map((item) => item.cocktail.name)).toEqual(['Negroni']);
  });

  it('keeps the unsectioned cocktails last when a search leaves them only', () => {
    const menu = cocktailMenu(
      [
        buildPublicMenuCocktail({ id: 1, menuSectionId: 10 }),
        buildPublicMenuCocktail({ id: 2, cocktail: { name: 'Negroni' } }),
      ],
      { sections: [buildMenuSection({ id: 10, name: 'Classics' })] },
    );

    expect(filter(menu, 'negroni').cocktailBlocks).toMatchObject([
      { kind: 'unsectioned', title: '' },
    ]);
  });

  it('ignores hidden items and reports a menu with nothing to show', () => {
    const menu = cocktailMenu([buildPublicMenuCocktail({ id: 1, isHidden: true })]);

    const { cocktailBlocks, resultCount, hasItems } = filter(menu);

    expect(cocktailBlocks).toEqual([]);
    expect(resultCount).toBe(0);
    expect(hasItems).toBe(false);
  });

  it('keeps only the matching cocktails and counts them', () => {
    const menu = cocktailMenu([
      buildPublicMenuCocktail({ id: 1, cocktail: { description: 'Frais et pétillant' } }),
      buildPublicMenuCocktail({ id: 2, cocktail: { name: 'Negroni', description: 'Amer' } }),
    ]);

    const { cocktailBlocks, resultCount, hasItems } = filter(menu, 'petillant');

    expect(cocktailBlocks[0]!.items.map((item) => item.cocktail?.name)).toEqual(['Mojito']);
    expect(resultCount).toBe(1);
    expect(hasItems).toBe(true);
  });
});

describe('useMenuFilter on the available cocktails', () => {
  const cocktail = (
    id: number,
    name: string,
    menuSectionId: number | null,
    available = true,
  ): PublicMenuCocktail =>
    buildPublicMenuCocktail({ id, menuSectionId, cocktail: { name, available } });

  // Out of alphabetical and id order, as an admin may leave them
  const sixCocktails = cocktailMenu(
    [
      cocktail(6, 'Spritz', 10),
      cocktail(2, 'Negroni', 10, false),
      cocktail(5, 'Americano', 10),
      cocktail(1, 'Gin Sour', 20, false),
      cocktail(4, 'Pisco Sour', 30),
      cocktail(3, 'Daiquiri', null),
    ],
    {
      sections: [
        buildMenuSection({ id: 10, name: 'Classics' }),
        buildMenuSection({ id: 20, name: 'Signatures' }),
        buildMenuSection({ id: 30, name: 'Sours' }),
      ],
    },
  );

  const outline = (menu: PublicMenu, query: string, availableOnly: boolean) =>
    filter(menu, query, availableOnly).cocktailBlocks.map((block) => [
      block.title,
      block.items.map((item) => item.cocktail.name),
    ]);

  it('shows the whole menu unless asked otherwise', () => {
    expect(filter(sixCocktails).resultCount).toBe(6);
  });

  it('keeps four cocktails out of six, in the admin order and without the emptied section', () => {
    expect(outline(sixCocktails, '', true)).toEqual([
      ['Classics', ['Spritz', 'Americano']],
      ['Sours', ['Pisco Sour']],
      ['', ['Daiquiri']],
    ]);
    expect(filter(sixCocktails, '', true).resultCount).toBe(4);
  });

  it('combines with the search', () => {
    expect(outline(sixCocktails, 'sour', false)).toEqual([
      ['Signatures', ['Gin Sour']],
      ['Sours', ['Pisco Sour']],
    ]);
    expect(outline(sixCocktails, 'sour', true)).toEqual([['Sours', ['Pisco Sour']]]);
  });

  it('counts zero, on a menu that still has items, when the search leaves unavailable ones', () => {
    expect(filter(sixCocktails, 'negroni', true)).toMatchObject({
      cocktailBlocks: [],
      resultCount: 0,
      hasItems: true,
    });
  });

  it('leaves a bottle menu whole', () => {
    expect(filter(bottleMenu([menuBottle(1), menuBottle(2)]), '', true).bottleBlocks).toEqual(
      filter(bottleMenu([menuBottle(1), menuBottle(2)])).bottleBlocks,
    );
  });
});

describe('groupMenuBottles', () => {
  it('keeps the same products in the same order as stock for a given selection', () => {
    const zero = { name: 'Suze', category: amer, alcoholPercentage: 0 };
    const stock = [
      buildBottle(zero),
      buildBottle({ ...zero, alcoholPercentage: null }),
      buildBottle({ ...zero, name: 'SUZE' }),
      buildBottle({ ...zero, alcoholPercentage: 20 }),
      buildBottle({ ...zero, capacityMl: 350 }),
      buildBottle({ ...zero, category: gin }),
    ];
    const entries = stock.map(({ id, name, category, capacityMl, alcoholPercentage }) =>
      menuBottle(id, { name, category, capacityMl, alcoholPercentage }),
    );

    const groups = groupMenuBottles(entries);

    expect(groups.map((group) => group.count)).toEqual([2, 1, 1, 1, 1]);
    expect(groups.map((group) => group.key)).toEqual(
      groupBottles(stock).map((item) => (isGroup(item) ? item.key : bottleGroupKey(item))),
    );
  });

  it('merges identical bottles and sorts their locations by count', () => {
    const groups = groupMenuBottles([
      menuBottle(1, { name: 'Suze', location: 'Cave' }),
      menuBottle(2, { name: 'suze', location: 'Bar' }),
      menuBottle(3, { name: 'Suze', location: 'bar' }),
      menuBottle(4, { name: 'Suze', capacityMl: 350 }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ name: 'Suze', count: 3 });
    expect(groups[0]!.locations).toEqual([
      { name: 'Bar', count: 2 },
      { name: 'Cave', count: 1 },
    ]);
    expect(groups[1]).toMatchObject({ capacityMl: 350, count: 1, locations: [] });
  });
});
