import type { CocktailAvailability, MenuCocktail } from '../../../types';

/**
 * The cocktails of a menu that guests see listed but cannot order: shown, and
 * unavailable to guests (switched off, an empty recipe or missing stock). A hidden
 * cocktail is left out: guests do not see it at all. None while the availability loads.
 */
export function countUnavailableToGuests(
  cocktails: Pick<MenuCocktail, 'cocktailId' | 'isHidden'>[],
  availabilities: Record<number, CocktailAvailability> | undefined,
): number {
  if (!availabilities) return 0;
  return cocktails.filter(
    (item) => !item.isHidden && availabilities[item.cocktailId]?.availableToGuests === false,
  ).length;
}
