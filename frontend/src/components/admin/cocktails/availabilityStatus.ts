import type { CocktailAvailability, SourceType } from '../../../types';
import { describeServings, isLowServings } from '../../../utils/servings';
import { bottleEditPath, newBottlePath } from '../bottles/bottleLinks';

const INGREDIENTS_PATH = '/admin/ingredients';
const COCKTAILS_PATH = '/admin/cocktails';
const AVAILABILITY_PARAM = 'availability';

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

function isAvailabilityFilter(value: string | null): value is AvailabilityFilter {
  return AVAILABILITY_FILTERS.some((filter) => filter === value);
}

/** The cocktail list with one availability filter on (`?availability=`). */
export function cocktailsWithAvailabilityPath(filter: AvailabilityFilter): string {
  return `${COCKTAILS_PATH}?${AVAILABILITY_PARAM}=${filter}`;
}

/** The availability filter of the address: `all` when it names none. */
export function readAvailabilityFilter(search: string): AvailabilityFilter {
  const value = new URLSearchParams(search).get(AVAILABILITY_PARAM);
  return isAvailabilityFilter(value) ? value : 'all';
}

/** The query of the address with the availability filter set, or removed for `all`. */
export function withAvailabilityFilter(search: string, filter: AvailabilityFilter): string {
  const params = new URLSearchParams(search);
  if (filter === 'all') params.delete(AVAILABILITY_PARAM);
  else params.set(AVAILABILITY_PARAM, filter);
  return params.toString();
}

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

/**
 * Servings guests can order, for the sort: a cocktail without stock limit comes before any
 * number, a withdrawn one after the empty ones.
 */
export function servingsRank(availability: CocktailAvailability | undefined): number {
  if (!availability || !availability.offered) return -1;
  const { maxServings, unlimitedServings } = availability;
  const { unlimited } = describeServings(maxServings, unlimitedServings);
  // Not Infinity: the sort subtracts two ranks
  return unlimited ? Number.MAX_SAFE_INTEGER : maxServings;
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
