import type { CocktailAvailability, IngredientAvailability } from '../types';
import { buildAvailability, buildIngredientAvailability } from './factories';

/** A line on a bottle whose volume limits the servings. */
export function buildMeasuredLine(availableCount: number): IngredientAvailability {
  return buildIngredientAvailability({
    sourceType: 'BOTTLE',
    name: 'Angostura',
    isAvailable: true,
    availableCount,
  });
}

function buildFreeLine(): IngredientAvailability {
  return buildIngredientAvailability({ isAvailable: true, name: 'Lime' });
}

/** A line whose bottle was deleted: missing, but it does not make the cocktail unavailable. */
function buildOrphanLine(): IngredientAvailability {
  return buildIngredientAvailability({
    sourceType: 'BOTTLE',
    sourceId: null,
    name: '',
    orphan: true,
    availableCount: null,
    missingReason: null,
  });
}

/** What a server from before C-78 answers: the same object, without `unlimitedServings`. */
export function buildFormerAvailability(
  overrides: Partial<Omit<CocktailAvailability, 'unlimitedServings'>> = {},
): CocktailAvailability {
  const former: Partial<CocktailAvailability> = buildAvailability(overrides);
  delete former.unlimitedServings;
  return former as CocktailAvailability;
}

interface FormerCase {
  /** What the response says, for the name of the test. */
  name: string;
  availability: CocktailAvailability;
  unlimited: boolean;
  en: string;
  fr: string;
}

interface OutOfStockCase extends FormerCase {
  /** The text of the admin badge, which says why rather than "0 servings". */
  admin: { en: string; fr: string };
}

const UNLIMITED = { unlimited: true, en: 'No stock limit', fr: 'Sans limite de stock' };

function measured(servings: number) {
  return { unlimited: false, en: `${servings} servings`, fr: `${servings} doses` };
}

/** Former responses that offer a cocktail in stock, with the text of its badge. */
export const FORMER_IN_STOCK: FormerCase[] = [
  {
    name: '999 on a measured line',
    availability: buildFormerAvailability({
      maxServings: 999,
      ingredients: [buildMeasuredLine(999)],
    }),
    ...measured(999),
  },
  {
    name: '999 without any measured line',
    availability: buildFormerAvailability({
      maxServings: 999,
      ingredients: [buildFreeLine(), buildFreeLine()],
    }),
    ...UNLIMITED,
  },
  {
    name: '999 on a measured line among a free and an orphan one',
    availability: buildFormerAvailability({
      maxServings: 999,
      ingredients: [buildFreeLine(), buildMeasuredLine(999), buildOrphanLine()],
    }),
    ...measured(999),
  },
  {
    name: '999 on a free and an orphan line',
    availability: buildFormerAvailability({
      maxServings: 999,
      ingredients: [buildFreeLine(), buildOrphanLine()],
    }),
    ...UNLIMITED,
  },
  {
    name: '1166 on a measured line',
    availability: buildFormerAvailability({
      maxServings: 1166,
      ingredients: [buildMeasuredLine(1166)],
    }),
    ...measured(1166),
  },
];

const OUT_OF_STOCK = { isAvailable: false, maxServings: 0, availableToGuests: false };
const NO_SERVINGS = { unlimited: false, en: '0 servings', fr: '0 dose' };

/** Former responses for a cocktail the stock does not allow. */
export const FORMER_OUT_OF_STOCK: OutOfStockCase[] = [
  {
    name: 'a missing free ingredient',
    availability: buildFormerAvailability({
      ...OUT_OF_STOCK,
      ingredients: [buildIngredientAvailability()],
    }),
    admin: { en: 'Unavailable', fr: 'Indisponible' },
    ...NO_SERVINGS,
  },
  {
    // Unavailable since E-66, though no line has a count
    name: 'an empty recipe',
    availability: buildFormerAvailability({ ...OUT_OF_STOCK, ingredients: [] }),
    admin: { en: 'Empty recipe', fr: 'Recette vide' },
    ...NO_SERVINGS,
  },
];
