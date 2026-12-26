import { menuBottles, menus, menuSections } from '../../../services/api';
import type { CompositionChange, MenuCocktail, MenuDetail, MenuSection } from '../../../types';
import { groupBySection, movePast, type Move, type NothingToDo } from './groupBySection';
import { groupMenuBottles } from './menuBottleGroups';

interface GestureLabel {
  key: string;
  values: Record<string, string>;
}

/**
 * One click whose request replaces a whole list of the menu, or sorts one (task C-76). It is
 * kept as the change itself, never as the resulting list: the list to send is made from the
 * state the server confirmed, and when the server refuses it because the menu changed
 * elsewhere, the same click can be made again on the state read since.
 */
export interface CompositionGesture {
  /** What the click decides, such as the visibility of one cocktail: a later one replaces it. */
  subject: string;
  /** How to name the gesture to the admin (i18n), with the names this menu shows now. */
  label: (menu: MenuDetail) => GestureLabel;
  /** The menu with the change, or why there is nothing to change. */
  apply: (menu: MenuDetail) => MenuDetail | NothingToDo;
  /** Sends the changed list of this menu, with the version its composition was read at. */
  save: (menu: MenuDetail) => Promise<{ composition?: CompositionChange }>;
}

/** The names of the moved item and of its neighbour, as the admin read them when clicking. */
export interface MoveNames {
  name: string;
  neighbour: string;
}

function withPositions<T>(items: T[]): (T & { position: number })[] {
  return items.map((item, position) => ({ ...item, position }));
}

/** Maps the changed items, and passes on the reason why nothing changed. */
function changed<T>(items: T[] | NothingToDo, toMenu: (items: T[]) => MenuDetail) {
  return typeof items === 'string' ? items : toMenu(items);
}

/** The label of a move names the neighbour: on a menu changed since, it may be several rows away. */
function moveLabel({ direction }: Move, names: MoveNames): GestureLabel {
  const key = direction === 'up' ? 'above' : 'below';
  return { key: `menus.conflict.actions.${key}`, values: { ...names } };
}

function sectionName(sections: MenuSection[], id: number | null, clicked: string): string {
  return sections.find((section) => section.id === id)?.name ?? clicked;
}

function cocktailName(menu: MenuDetail, id: number, clicked: string): string {
  return menu.cocktails.find((item) => item.cocktailId === id)?.cocktail?.name ?? clicked;
}

/** The server replaces the cocktails in one transaction, sections and visibility included. */
function saveCocktails({ id, compositionVersion, cocktails }: MenuDetail) {
  return menus.update(id, {
    compositionVersion,
    cocktails: cocktails.map(({ cocktailId, position, isHidden, menuSectionId }) => ({
      cocktailId,
      position,
      isHidden,
      menuSectionId,
    })),
  });
}

function cocktailsGesture(
  subject: string,
  label: CompositionGesture['label'],
  edit: (cocktails: MenuCocktail[], menu: MenuDetail) => MenuCocktail[] | NothingToDo,
): CompositionGesture {
  return {
    subject: `cocktail ${subject}`,
    label,
    apply: (menu) =>
      changed(edit(menu.cocktails, menu), (cocktails) => ({
        ...menu,
        cocktails: withPositions(cocktails),
      })),
    save: saveCocktails,
  };
}

/** Changes one cocktail, unless it left the menu or already has this value. */
function changeCocktail<Field extends 'isHidden' | 'menuSectionId'>(
  cocktails: MenuCocktail[],
  cocktailId: number,
  field: Field,
  value: MenuCocktail[Field],
): MenuCocktail[] | NothingToDo {
  const current = cocktails.find((item) => item.cocktailId === cocktailId);
  if (!current) return 'impossible';
  if (current[field] === value) return 'done';
  return cocktails.map((item) => (item === current ? { ...item, [field]: value } : item));
}

export const cocktailGestures = {
  setHidden: (cocktailId: number, name: string, isHidden: boolean): CompositionGesture =>
    cocktailsGesture(
      `${cocktailId} visibility`,
      (menu) => ({
        key: isHidden ? 'menus.hideItem' : 'menus.showItem',
        values: { name: cocktailName(menu, cocktailId, name) },
      }),
      (cocktails) => changeCocktail(cocktails, cocktailId, 'isHidden', isHidden),
    ),

  setSection: (
    cocktailId: number,
    name: string,
    menuSectionId: number | null,
    section: string,
  ): CompositionGesture =>
    cocktailsGesture(
      `${cocktailId} section`,
      (menu) => ({
        key: 'menus.conflict.actions.section',
        values: {
          name: cocktailName(menu, cocktailId, name),
          section: sectionName(menu.sections, menuSectionId, section),
        },
      }),
      (cocktails, { sections }) =>
        menuSectionId === null || sections.some(({ id }) => id === menuSectionId)
          ? changeCocktail(cocktails, cocktailId, 'menuSectionId', menuSectionId)
          : 'impossible',
    ),

  remove: (cocktailId: number, name: string): CompositionGesture =>
    cocktailsGesture(
      `${cocktailId} presence`,
      (menu) => ({
        key: 'menus.removeItem',
        values: { name: cocktailName(menu, cocktailId, name) },
      }),
      (cocktails) => {
        const kept = cocktails.filter((item) => item.cocktailId !== cocktailId);
        return kept.length < cocktails.length ? kept : 'done';
      },
    ),

  add: (added: MenuCocktail, name: string): CompositionGesture =>
    cocktailsGesture(
      `${added.cocktailId} presence`,
      () => ({ key: 'menus.conflict.actions.add', values: { name } }),
      (cocktails) =>
        cocktails.some((item) => item.cocktailId === added.cocktailId)
          ? 'done'
          : [...cocktails, added],
    ),

  move: (move: Move, clicked: MoveNames): CompositionGesture =>
    cocktailsGesture(
      `${move.key} order`,
      (menu) =>
        moveLabel(move, {
          name: cocktailName(menu, Number(move.key), clicked.name),
          neighbour: cocktailName(menu, Number(move.neighbour), clicked.neighbour),
        }),
      (cocktails, { sections }) =>
        movePast(groupBySection(cocktails, sections), (item) => String(item.cocktailId), move),
    ),
};

/** Moves a group of identical bottles past another one of its section. */
export function moveBottles(move: Move, clicked: MoveNames): CompositionGesture {
  return {
    subject: `bottles ${move.key} order`,
    // The name is part of the key of a group: a renamed bottle is in another one
    label: () => moveLabel(move, clicked),
    apply: (menu) => {
      const groups = groupBySection(groupMenuBottles(menu.bottles), menu.sections);
      return changed(
        movePast(groups, (group) => group.key, move),
        (moved) => ({ ...menu, bottles: withPositions(moved.flatMap((group) => group.entries)) }),
      );
    },
    save: ({ id, bottles, compositionVersion }) =>
      menuBottles.reorder(id, { ids: bottles.map((entry) => entry.id), compositionVersion }),
  };
}

/** Moves a section past another one. */
export function moveSection(move: Move, clicked: MoveNames): CompositionGesture {
  return {
    subject: `section ${move.key} order`,
    label: ({ sections }) =>
      moveLabel(move, {
        name: sectionName(sections, Number(move.key), clicked.name),
        neighbour: sectionName(sections, Number(move.neighbour), clicked.neighbour),
      }),
    apply: (menu) =>
      changed(
        movePast([{ section: null, items: menu.sections }], ({ id }) => String(id), move),
        (sections) => ({ ...menu, sections: withPositions(sections) }),
      ),
    save: ({ id, sections, compositionVersion }) =>
      menuSections.reorder(id, {
        sectionIds: sections.map((section) => section.id),
        compositionVersion,
      }),
  };
}
