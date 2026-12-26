import { z } from 'zod';
import { Id, Position, RequiredText, Timestamp } from './common';
import { Bottle, BottleRow } from './bottles';
import { CocktailIngredient, CocktailRow } from './cocktails';
import { CompositionChange, CompositionVersion, ReadCompositionVersion } from './menuComposition';
import { MenuSection } from './menuSections';

export const MENU_TYPES = ['COCKTAILS', 'APEROS', 'DIGESTIFS'] as const;
export const MenuType = z.enum(MENU_TYPES);
export type MenuType = z.output<typeof MenuType>;

const MenuItem = z.object({
  position: Position.optional(),
  isHidden: z.boolean().optional(),
  menuSectionId: Id.nullish(),
});

export const MenuCreate = z.object({
  name: RequiredText,
  slug: RequiredText,
  description: z.string().nullish(),
  isPublic: z.boolean().optional(),
  type: MenuType.optional(),
});

/**
 * When `cocktails` or `bottles` is sent, it replaces the whole list of the menu, and
 * `compositionVersion` is required (services/menuComposition.ts refuses its absence).
 */
export const MenuUpdate = MenuCreate.partial().extend({
  cocktails: z.array(MenuItem.extend({ cocktailId: Id })).optional(),
  bottles: z.array(MenuItem.extend({ bottleId: Id })).optional(),
  compositionVersion: ReadCompositionVersion.describe(
    'Required with `cocktails` or `bottles`: the `compositionVersion` read with the menu (`getMenu`), in the same answer as the list this one replaces.',
  ).optional(),
});

/** A menu as stored, without its items. */
export const MenuRow = z.strictObject({
  id: Id,
  name: z.string(),
  description: z.string().nullable(),
  slug: z.string(),
  type: MenuType,
  isPublic: z.boolean(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});

/** Answer of POST /menus, with the version to send with the first list of the menu. */
export const CreatedMenu = MenuRow.extend({ compositionVersion: CompositionVersion });

/** The fields shared by the cocktails and the bottles of a menu. */
export const MenuItemRow = z.strictObject({
  id: Id,
  menuId: Id,
  menuSectionId: Id.nullable(),
  position: z.number().int(),
  isHidden: z.boolean(),
});

const MenuItemCounts = z.strictObject({ cocktails: z.number().int(), bottles: z.number().int() });

/** A published menu in the public list, with the items guests see counted. */
export const MenuSummary = MenuRow.extend({
  _count: MenuItemCounts,
});

/**
 * A menu in the admin list: every item counted (`_count`), and the items guests
 * see (`visibleCount`: not hidden, bottles not empty), as the public list counts them.
 */
export const MenuOverview = MenuSummary.extend({
  visibleCount: MenuItemCounts,
});

/** A bottle of a menu, with its category (menu editor and /menu-bottles routes). */
export const MenuBottle = MenuItemRow.extend({
  bottleId: Id,
  bottle: Bottle,
});

/** A recipe line as the menu editor loads it: without preferred bottles, its bottle without category. */
export const MenuCocktailIngredient = CocktailIngredient.omit({ preferredBottles: true }).extend({
  bottle: BottleRow.nullable(),
});

/** A cocktail of a menu, with its recipe lines but not its steps (GET /menus/:id). */
export const MenuCocktail = MenuItemRow.extend({
  cocktailId: Id,
  cocktail: CocktailRow.extend({ ingredients: z.array(MenuCocktailIngredient) }),
});

/** Answer of the creation and of the update of one bottle of a menu. */
export const MenuBottleWrite = MenuBottle.extend({ composition: CompositionChange });

/** A menu in the admin's editor, with its sections and all its items, hidden ones included. */
export const MenuDetail = MenuRow.extend({
  compositionVersion: CompositionVersion,
  sections: z.array(MenuSection),
  cocktails: z.array(MenuCocktail),
  bottles: z.array(MenuBottle),
});

/**
 * Answer of PUT /menus/:id: the menu and its items, the cocktails without their recipe. Without
 * a list there is no version: a client could send the outdated list it read before with it.
 */
export const UpdatedMenu = MenuRow.extend({
  composition: CompositionChange.optional().describe(
    'Only when the request replaced a list. To replace or sort one after any other update, read the menu (`getMenu`).',
  ),
  cocktails: z.array(MenuItemRow.extend({ cocktailId: Id, cocktail: CocktailRow })),
  bottles: z.array(MenuBottle),
});
