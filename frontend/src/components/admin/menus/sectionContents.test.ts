import { describe, it, expect } from 'vitest';
import {
  buildMenu,
  buildMenuBottle,
  buildMenuCocktail,
  buildMenuSection,
} from '../../../test/factories';
import { sectionContents } from './sectionContents';

const shown = buildMenuSection({ id: 1, name: 'Shown' });
const hidden = buildMenuSection({ id: 2, name: 'Hidden' });
const empty = buildMenuSection({ id: 3, name: 'Empty' });

describe('sectionContents', () => {
  it('tells apart, in a cocktail menu, an empty section and one whose cocktails are all hidden', () => {
    const menu = buildMenu({
      type: 'COCKTAILS',
      sections: [shown, hidden, empty],
      cocktails: [
        buildMenuCocktail({ menuSectionId: shown.id }),
        buildMenuCocktail({ menuSectionId: shown.id, isHidden: true }),
        buildMenuCocktail({ menuSectionId: hidden.id, isHidden: true }),
        buildMenuCocktail({ menuSectionId: null }),
      ],
    });

    expect(sectionContents(menu)).toEqual(
      new Map([
        [shown.id, 'visible'],
        [hidden.id, 'nothingVisible'],
        [empty.id, 'empty'],
      ]),
    );
  });

  it('counts an empty bottle as not visible, as the public menu leaves it out', () => {
    const menu = buildMenu({
      type: 'APEROS',
      sections: [shown, hidden, empty],
      bottles: [
        buildMenuBottle({ menuSectionId: shown.id, bottle: { remainingPercent: 8 } }),
        buildMenuBottle({ menuSectionId: hidden.id, bottle: { remainingPercent: 0 } }),
        buildMenuBottle({ menuSectionId: hidden.id, isHidden: true }),
      ],
    });

    expect(sectionContents(menu)).toEqual(
      new Map([
        [shown.id, 'visible'],
        [hidden.id, 'nothingVisible'],
        [empty.id, 'empty'],
      ]),
    );
  });
});
