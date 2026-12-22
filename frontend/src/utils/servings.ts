import type { CocktailAvailability } from '../types';

// At or under this many servings, the stock runs low.
const LOW_SERVINGS = 3;

export type ServingsTone = 'danger' | 'warning' | 'success';

export interface ServingsDescription {
  tone: ServingsTone;
  /** Picks the plural form of the label. */
  count: number;
  /** Nothing in stock limits the cocktail: "No stock limit" rather than a number. */
  unlimited: boolean;
}

/** The availability of a cocktail, whose `unlimitedServings` a server from before C-78 leaves out. */
export type ServingsSource = Pick<
  CocktailAvailability,
  'isAvailable' | 'maxServings' | 'ingredients'
> &
  Partial<Pick<CocktailAvailability, 'unlimitedServings'>>;

/**
 * No measured stock limits the cocktail. `maxServings` cannot tell: a measured stock can give the
 * same number. Without the explicit flag, the lines answer: a single count means a measured stock.
 */
export function hasUnlimitedServings({
  isAvailable,
  ingredients,
  unlimitedServings,
}: ServingsSource): boolean {
  if (unlimitedServings !== undefined) return unlimitedServings;
  return isAvailable && ingredients.every(({ availableCount }) => availableCount === null);
}

/** Tone and text of a servings badge: the same rule on the public menu and in the admin. */
export function describeServings(availability: ServingsSource): ServingsDescription {
  const { maxServings } = availability;
  return {
    tone: servingsTone(maxServings),
    count: maxServings,
    unlimited: hasUnlimitedServings(availability),
  };
}

/** True at 1 to 3 servings: the stock runs low. */
export function isLowServings(maxServings: number): boolean {
  return servingsTone(maxServings) === 'warning';
}

function servingsTone(maxServings: number): ServingsTone {
  if (maxServings <= 0) return 'danger';
  if (maxServings <= LOW_SERVINGS) return 'warning';
  return 'success';
}
