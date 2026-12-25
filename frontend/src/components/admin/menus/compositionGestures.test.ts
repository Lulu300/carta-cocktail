import { describe, expect, it } from 'vitest';
import {
  buildMenu,
  buildMenuBottle,
  buildMenuCocktail,
  buildMenuSection,
} from '../../../test/factories';
import type { MenuDetail } from '../../../types';
import { cocktailGestures, moveBottles, moveSection } from './compositionGestures';
import type { Move } from './groupBySection';

const classics = buildMenuSection({ id: 7, name: 'Classics' });
const signatures = buildMenuSection({ id: 8, name: 'Signatures' });
const entry = (id: number, menuSectionId: number | null = null) =>
  buildMenuCocktail({ id, menuSectionId });
const menuOf = (...cocktails: MenuDetail['cocktails']) =>
  buildMenu({ sections: [classics, signatures], cocktails });
const past = (key: number, neighbour: number, direction: Move['direction']): Move => ({
  key: String(key),
  neighbour: String(neighbour),
  direction,
});
const ids = (menu: MenuDetail | undefined) => menu?.cocktails.map((item) => item.cocktailId);

describe('gestures on cocktails', () => {
  it('move a cocktail past its neighbour, wherever both are now', () => {
    const up = cocktailGestures.move(past(3, 2, 'up'), 'C');
    const down = cocktailGestures.move(past(1, 2, 'down'), 'A');

    expect(ids(up.apply(menuOf(entry(1), entry(2), entry(3))))).toEqual([1, 3, 2]);
    expect(ids(up.apply(menuOf(entry(2), entry(4), entry(3))))).toEqual([3, 2, 4]);
    expect(ids(down.apply(menuOf(entry(1), entry(4), entry(2))))).toEqual([4, 2, 1]);
    expect(up.apply(menuOf(entry(1), entry(2), entry(3)))?.cocktails[1]?.position).toBe(1);
  });

  it('have nothing to move when the order is already the wished one, or the neighbour is gone', () => {
    const up = cocktailGestures.move(past(3, 2, 'up'), 'C');

    expect(up.apply(menuOf(entry(3), entry(1), entry(2)))).toBeUndefined();
    expect(up.apply(menuOf(entry(1), entry(3)))).toBeUndefined();
    expect(up.apply(menuOf(entry(2, 7), entry(3)))).toBeUndefined();
  });

  it('have nothing to do on a cocktail already changed or gone', () => {
    const menu = menuOf(entry(1), entry(2, 7));

    expect(cocktailGestures.setHidden(1, 'A', false).apply(menu)).toBeUndefined();
    expect(cocktailGestures.setHidden(9, 'I', true).apply(menu)).toBeUndefined();
    expect(cocktailGestures.setSection(2, 'B', 7, 'Classics').apply(menu)).toBeUndefined();
    expect(cocktailGestures.remove(9, 'I').apply(menu)).toBeUndefined();
    expect(cocktailGestures.add(entry(1), 'A').apply(menu)).toBeUndefined();
  });

  it('never put a cocktail in a section that no longer exists', () => {
    const menu = menuOf(entry(1), entry(2, 7));

    expect(cocktailGestures.setSection(1, 'A', 99, 'Gone').apply(menu)).toBeUndefined();
    expect(
      cocktailGestures.setSection(2, 'B', null, 'No section').apply(menu)?.cocktails[1],
    ).toMatchObject({ menuSectionId: null });
  });
});

describe('gestures on the other lists', () => {
  it('move a group of identical bottles as one', () => {
    const rum = { name: 'Rum', categoryId: 1 };
    const menu = buildMenu({
      type: 'APEROS',
      bottles: [
        buildMenuBottle({ id: 1, bottle: { name: 'Gin', categoryId: 1 } }),
        buildMenuBottle({ id: 2, bottle: rum }),
        buildMenuBottle({ id: 3, bottle: rum }),
      ],
    });
    const { capacityMl, alcoholPercentage } = menu.bottles[0]!.bottle;
    const key = (name: string) => `${name}|${capacityMl}|1|${alcoholPercentage ?? ''}|`;

    const moved = moveBottles(
      { key: key('rum'), neighbour: key('gin'), direction: 'up' },
      'Rum',
    ).apply(menu);

    expect(moved?.bottles.map(({ id }) => id)).toEqual([2, 3, 1]);
  });

  it('move a section', () => {
    const gesture = moveSection(past(8, 7, 'up'), 'Signatures');

    const moved = gesture.apply(menuOf());
    expect(moved?.sections.map(({ id }) => id)).toEqual([8, 7]);
    expect(gesture.apply(moved!)).toBeUndefined();
  });
});
