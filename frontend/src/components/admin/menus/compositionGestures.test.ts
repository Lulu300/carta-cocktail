import { describe, expect, it } from 'vitest';
import {
  buildMenu,
  buildMenuBottle,
  buildMenuCocktail,
  buildMenuSection,
} from '../../../test/factories';
import type { MenuDetail } from '../../../types';
import {
  cocktailGestures,
  moveBottles,
  moveSection,
  type CompositionGesture,
} from './compositionGestures';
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
/** The menu a gesture gives; fails when there was nothing to do. */
const menuAfter = (gesture: CompositionGesture, menu: MenuDetail): MenuDetail => {
  const changed = gesture.apply(menu);
  if (typeof changed === 'string') throw new Error(`Nothing to do: ${changed}`);
  return changed;
};
const ids = (gesture: CompositionGesture, menu: MenuDetail) =>
  menuAfter(gesture, menu).cocktails.map((item) => item.cocktailId);

describe('gestures on cocktails', () => {
  it('move a cocktail past its neighbour, wherever both are now', () => {
    const up = cocktailGestures.move(past(3, 2, 'up'), { name: 'C', neighbour: 'B' });
    const down = cocktailGestures.move(past(1, 2, 'down'), { name: 'A', neighbour: 'B' });

    expect(ids(up, menuOf(entry(1), entry(2), entry(3)))).toEqual([1, 3, 2]);
    expect(ids(up, menuOf(entry(2), entry(4), entry(3)))).toEqual([3, 2, 4]);
    expect(ids(down, menuOf(entry(1), entry(4), entry(2)))).toEqual([4, 2, 1]);
    expect(menuAfter(up, menuOf(entry(1), entry(2), entry(3))).cocktails[1]?.position).toBe(1);
  });

  it('tell a move already done from one that lost its neighbour', () => {
    const up = cocktailGestures.move(past(3, 2, 'up'), { name: 'C', neighbour: 'B' });

    expect(up.apply(menuOf(entry(3), entry(1), entry(2)))).toBe('done');
    expect(up.apply(menuOf(entry(1), entry(3)))).toBe('impossible');
    expect(up.apply(menuOf(entry(2, 7), entry(3)))).toBe('impossible');
  });

  it('tell a change already made from one on a cocktail that left the menu', () => {
    const menu = menuOf(entry(1), entry(2, 7));

    expect(cocktailGestures.setHidden(1, 'A', false).apply(menu)).toBe('done');
    expect(cocktailGestures.setHidden(9, 'I', true).apply(menu)).toBe('impossible');
    expect(cocktailGestures.setSection(2, 'B', 7, 'Classics').apply(menu)).toBe('done');
    expect(cocktailGestures.remove(9, 'I').apply(menu)).toBe('done');
    expect(cocktailGestures.add(entry(1), 'A').apply(menu)).toBe('done');
  });

  it('never put a cocktail in a section that no longer exists', () => {
    const menu = menuOf(entry(1), entry(2, 7));

    expect(cocktailGestures.setSection(1, 'A', 99, 'Gone').apply(menu)).toBe('impossible');
    expect(
      menuAfter(cocktailGestures.setSection(2, 'B', null, 'No section'), menu).cocktails[1],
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

    const past = { key: key('rum'), neighbour: key('gin'), direction: 'up' } as const;
    const moved = menuAfter(moveBottles(past, { name: 'Rum', neighbour: 'Gin' }), menu);

    expect(moved.bottles.map(({ id }) => id)).toEqual([2, 3, 1]);
  });

  it('move a section', () => {
    const gesture = moveSection(past(8, 7, 'up'), { name: 'Signatures', neighbour: 'Classics' });

    const moved = menuAfter(gesture, menuOf());
    expect(moved.sections.map(({ id }) => id)).toEqual([8, 7]);
    expect(gesture.apply(moved)).toBe('done');
  });
});

describe('the name of a gesture', () => {
  const renamed = buildMenu({
    sections: [{ ...classics, name: 'Archives' }, signatures],
    cocktails: [buildMenuCocktail({ id: 1, cocktail: { name: 'Mojito royal' } }), entry(2)],
  });

  it('uses the names the menu shows now, not the ones read when clicking', () => {
    const inSection = cocktailGestures.setSection(1, 'Mojito', 7, 'Classics');
    const down = moveSection(past(8, 7, 'down'), { name: 'Signatures', neighbour: 'Classics' });

    expect(inSection.label(renamed).values).toEqual({ name: 'Mojito royal', section: 'Archives' });
    expect(cocktailGestures.setHidden(1, 'Mojito', true).label(renamed).values).toEqual({
      name: 'Mojito royal',
    });
    expect(down.label(renamed)).toEqual({
      key: 'menus.conflict.actions.below',
      values: { name: 'Signatures', neighbour: 'Archives' },
    });
  });

  it('keeps the name read when clicking for what left the menu', () => {
    const gone = cocktailGestures.move(past(9, 8, 'up'), { name: 'Bramble', neighbour: 'Spritz' });

    expect(gone.label(renamed)).toEqual({
      key: 'menus.conflict.actions.above',
      values: { name: 'Bramble', neighbour: 'Spritz' },
    });
    expect(cocktailGestures.setSection(1, 'Mojito', 99, 'Tiki').label(renamed).values.section).toBe(
      'Tiki',
    );
    expect(cocktailGestures.remove(9, 'Bramble').label(renamed).values.name).toBe('Bramble');
  });
});
