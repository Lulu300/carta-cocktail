// The backend caps the servings of a cocktail made only of unlimited ingredients.
export const UNLIMITED_SERVINGS = 999;
// At or under this many servings, the stock runs low.
const LOW_SERVINGS = 3;

export type ServingsTone = 'danger' | 'warning' | 'success';

export interface ServingsDescription {
  tone: ServingsTone;
  /** Picks the plural form of the label. */
  count: number;
  /** The number shown: "∞" for an unlimited cocktail. */
  servings: string;
}

/** Tone and text of a servings badge: the same rule on the public menu and in the admin. */
export function describeServings(maxServings: number): ServingsDescription {
  return {
    tone: servingsTone(maxServings),
    count: maxServings,
    servings: maxServings >= UNLIMITED_SERVINGS ? '∞' : String(maxServings),
  };
}

function servingsTone(maxServings: number): ServingsTone {
  if (maxServings <= 0) return 'danger';
  if (maxServings <= LOW_SERVINGS) return 'warning';
  return 'success';
}
