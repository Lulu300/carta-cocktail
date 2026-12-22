// What the backend sends as `maxServings` when no measured stock limits the cocktail.
const UNLIMITED_SERVINGS = 999;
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

/**
 * Tone and text of a servings badge: the same rule on the public menu and in the admin.
 *
 * `unlimited` is the `unlimitedServings` of the API. A response from before that field lacks it:
 * any other number than 999 was measured, and 999, which could be either, keeps its former label.
 */
export function describeServings(
  maxServings: number,
  unlimited: boolean = maxServings === UNLIMITED_SERVINGS,
): ServingsDescription {
  return {
    tone: servingsTone(maxServings),
    count: maxServings,
    unlimited,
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
