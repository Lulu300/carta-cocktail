import type { CocktailAvailability, SourceType } from '../../../types';
import { isLowServings } from '../../../utils/servings';
import { bottleEditPath, newBottlePath } from '../bottles/bottleLinks';

const INGREDIENTS_PATH = '/admin/ingredients';

/**
 * What the admin sees of a cocktail, by the rule guests see:
 * - `emptyRecipe`: no line yet, nothing to serve;
 * - `withdrawn`: the admin switched it off, whatever the stock;
 * - `unavailable`: a line has no stock;
 * - `lowStock`: 1 to 3 servings left;
 * - `available`: more.
 */
export type AvailabilityStatus =
  'emptyRecipe' | 'withdrawn' | 'unavailable' | 'lowStock' | 'available';

export function availabilityStatus(availability: CocktailAvailability): AvailabilityStatus {
  // An empty recipe first: it says what to do, where "withdrawn" would hide it.
  if (availability.ingredients.length === 0) return 'emptyRecipe';
  if (!availability.offered) return 'withdrawn';
  if (!availability.isAvailable) return 'unavailable';
  return isLowServings(availability.maxServings) ? 'lowStock' : 'available';
}

/** The filters of the cocktail list: an empty recipe is one of the cocktails that cannot be made. */
export const AVAILABILITY_FILTERS = [
  'all',
  'available',
  'lowStock',
  'unavailable',
  'withdrawn',
] as const;
export type AvailabilityFilter = (typeof AVAILABILITY_FILTERS)[number];

export function matchesAvailabilityFilter(
  availability: CocktailAvailability | undefined,
  filter: AvailabilityFilter,
): boolean {
  if (filter === 'all') return true;
  if (!availability) return false;
  const status = availabilityStatus(availability);
  if (filter === 'unavailable') return status === 'unavailable' || status === 'emptyRecipe';
  return status === filter;
}

/** Servings guests can order, for the sort: a withdrawn cocktail comes after the empty ones. */
export function servingsRank(availability: CocktailAvailability | undefined): number {
  if (!availability || !availability.offered) return -1;
  return availability.maxServings;
}

/**
 * Where the admin acts on the source of a line: a bottle opens its form (to update
 * its level or replace it), a category the form of a new bottle in it (it has none
 * left, or too little), an ingredient the ingredients page (to switch it back on).
 */
export function stockSourcePath(sourceType: SourceType, sourceId: number): string {
  switch (sourceType) {
    case 'BOTTLE':
      return bottleEditPath(sourceId);
    case 'CATEGORY':
      return newBottlePath(sourceId);
    case 'INGREDIENT':
      return INGREDIENTS_PATH;
  }
}
