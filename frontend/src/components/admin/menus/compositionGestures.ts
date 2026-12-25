import { menuBottles, menus, menuSections } from '../../../services/api';
import type { CompositionChange, MenuCocktail, MenuDetail, MenuSection } from '../../../types';
import { groupBySection, movePast, type Move } from './groupBySection';
import { groupMenuBottles, isSavedEntry } from './menuBottleGroups';

/**
 * One click whose request replaces a whole list of the menu, or sorts one (task C-76). It is
 * kept as the change itself, never as the resulting list: the list to send is made from the
 * state the server confirmed, and when the server refuses it because the menu changed
 * elsewhere, the same click can be made again on the state read since.
 */
export interface CompositionGesture {
  /** How to name the gesture to the admin: an i18n key and its values. */
  label: { key: string; values: Record<string, string> };
  /** The menu with the change; undefined when it is already made, or no longer possible. */
  apply: (menu: MenuDetail) => MenuDetail | undefined;
  /** Sends the changed list of this menu, with the version its composition was read at. */
  save: (menu: MenuDetail) => Promise<{ composition: CompositionChange }>;
}

function withPositions<T>(items: T[]): (T & { position: number })[] {
  return items.map((item, position) => ({ ...item, position }));
}

function hasSection(sections: MenuSection[], id: number | null): boolean {
  return id === null || sections.some((section) => section.id === id);
}

/** The server replaces the cocktails in one transaction, sections and visibility included. */
async function saveCocktails(menu: MenuDetail): Promise<{ composition: CompositionChange }> {
  const { compositionVersion: previousVersion } = menu;
  const updated = await menus.update(menu.id, {
    compositionVersion: previousVersion,
    cocktails: menu.cocktails.map(({ cocktailId, position, isHidden, menuSectionId }) => ({
      cocktailId,
      position,
      isHidden,
      menuSectionId,
    })),
  });
  return { composition: { previousVersion, version: updated.compositionVersion } };
}

/** `edit` returns undefined when it has nothing to change in the cocktails it receives. */
function cocktailsGesture(
  label: CompositionGesture['label'],
  edit: (cocktails: MenuCocktail[], menu: MenuDetail) => MenuCocktail[] | undefined,
): CompositionGesture {
  return {
    label,
    apply: (menu) => {
      const cocktails = edit(menu.cocktails, menu);
      return cocktails && { ...menu, cocktails: withPositions(cocktails) };
    },
    save: saveCocktails,
  };
}

/** Changes one cocktail, unless it left the menu or already has these values. */
function changeCocktail(
  cocktails: MenuCocktail[],
  cocktailId: number,
  changes: Partial<Pick<MenuCocktail, 'isHidden' | 'menuSectionId'>>,
): MenuCocktail[] | undefined {
  const isChanged = (item: MenuCocktail) =>
    item.cocktailId === cocktailId &&
    Object.entries(changes).some(([field, value]) => item[field as keyof MenuCocktail] !== value);
  if (!cocktails.some(isChanged)) return undefined;
  return cocktails.map((item) => (isChanged(item) ? { ...item, ...changes } : item));
}

function moveLabel({ direction }: Move, name: string): CompositionGesture['label'] {
  return { key: direction === 'up' ? 'menus.moveUp' : 'menus.moveDown', values: { name } };
}

export const cocktailGestures = {
  setHidden: (cocktailId: number, name: string, isHidden: boolean): CompositionGesture =>
    cocktailsGesture(
      { key: isHidden ? 'menus.hideItem' : 'menus.showItem', values: { name } },
      (cocktails) => changeCocktail(cocktails, cocktailId, { isHidden }),
    ),

  setSection: (
    cocktailId: number,
    name: string,
    menuSectionId: number | null,
    section: string,
  ): CompositionGesture =>
    cocktailsGesture(
      { key: 'menus.conflict.actions.section', values: { name, section } },
      (cocktails, { sections }) =>
        hasSection(sections, menuSectionId)
          ? changeCocktail(cocktails, cocktailId, { menuSectionId })
          : undefined,
    ),

  remove: (cocktailId: number, name: string): CompositionGesture =>
    cocktailsGesture({ key: 'menus.removeItem', values: { name } }, (cocktails) => {
      const kept = cocktails.filter((item) => item.cocktailId !== cocktailId);
      return kept.length < cocktails.length ? kept : undefined;
    }),

  add: (added: MenuCocktail, name: string): CompositionGesture =>
    cocktailsGesture({ key: 'menus.conflict.actions.add', values: { name } }, (cocktails) =>
      cocktails.some((item) => item.cocktailId === added.cocktailId)
        ? undefined
        : [...cocktails, added],
    ),

  move: (move: Move, name: string): CompositionGesture =>
    cocktailsGesture(moveLabel(move, name), (cocktails, { sections }) =>
      movePast(groupBySection(cocktails, sections), (item) => String(item.cocktailId), move),
    ),
};

/** Moves a group of identical bottles past another one of its section. */
export function moveBottles(move: Move, name: string): CompositionGesture {
  return {
    label: moveLabel(move, name),
    apply: (menu) => {
      const groups = groupBySection(groupMenuBottles(menu.bottles), menu.sections);
      const moved = movePast(groups, (group) => group.key, move);
      return moved && { ...menu, bottles: withPositions(moved.flatMap((group) => group.entries)) };
    },
    save: ({ id, bottles, compositionVersion }) =>
      menuBottles.reorder(id, {
        // An entry put back in the menu a moment ago has no id yet
        ids: bottles.filter(isSavedEntry).map((entry) => entry.id),
        compositionVersion,
      }),
  };
}

/** Moves a section past another one. */
export function moveSection(move: Move, name: string): CompositionGesture {
  return {
    label: moveLabel(move, name),
    apply: (menu) => {
      const groups = [{ section: null, items: menu.sections }];
      const sections = movePast(groups, (section) => String(section.id), move);
      return sections && { ...menu, sections: withPositions(sections) };
    },
    save: ({ id, sections, compositionVersion }) =>
      menuSections.reorder(id, {
        sectionIds: sections.map((section) => section.id),
        compositionVersion,
      }),
  };
}
