import { Prisma } from '../generated/prisma/client';

// Hidden menu items and empty bottles are never served, even in admin preview:
// the public page does not display them either.
export const VISIBLE_MENU_COCKTAIL_WHERE = {
  isHidden: false,
} satisfies Prisma.MenuCocktailWhereInput;
export const VISIBLE_MENU_BOTTLE_WHERE = {
  isHidden: false,
  bottle: { remainingPercent: { gt: 0 } },
} satisfies Prisma.MenuBottleWhereInput;

/** The items of a menu that guests see, counted: the public list and the admin list show the same numbers. */
export const VISIBLE_ITEMS_COUNT = {
  select: {
    cocktails: { where: VISIBLE_MENU_COCKTAIL_WHERE },
    bottles: { where: VISIBLE_MENU_BOTTLE_WHERE },
  },
} satisfies Prisma.MenuCountOutputTypeDefaultArgs;
