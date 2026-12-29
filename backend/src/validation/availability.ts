import { z } from 'zod';
import { Id, StoredTranslations } from './common';
import { SourceType } from './cocktails';

// Responses of routes/availability.ts, built by services/availabilityService.ts.

/** A name the frontend localizes: `nameTranslations` is null when the row has none (bottles never do). */
const LocalizedName = z.strictObject({
  name: z.string(),
  nameTranslations: StoredTranslations,
});

/**
 * Why a line is missing: its category has no bottle (`noBottle`), its bottle or every bottle
 * of its category is empty (`emptyBottles`), its free ingredient is marked unavailable
 * (`unavailable`), or what is left is less than one serving (`notEnough`).
 */
export const MISSING_REASONS = ['noBottle', 'emptyBottles', 'unavailable', 'notEnough'] as const;
export const MissingReason = z.enum(MISSING_REASONS);

export const IngredientAvailability = LocalizedName.extend({
  cocktailIngredientId: Id,
  sourceType: SourceType,
  /** Id of the bottle, category or ingredient the line names; null for an orphan line. */
  sourceId: Id.nullable(),
  /** The source is gone or unreadable: `name` is empty. */
  orphan: z.boolean(),
  icon: z.string().nullable(),
  quantity: z.number(),
  /** Abbreviation of the line's unit. */
  unit: z.string(),
  isAvailable: z.boolean(),
  /** Servings this line's resource allows; null when unlimited or not measured. */
  availableCount: z.number().int().nullable(),
  /** Why the line is missing; null when it is available, and for an orphan line. */
  missingReason: MissingReason.nullable(),
  /** `emptyBottles` on a CATEGORY line: the names of its empty bottles. Empty otherwise. */
  emptyBottleNames: z.array(z.string()),
  /** CATEGORY lines with preferred bottles only: at least one preferred bottle is not empty. */
  preferredAvailable: z.boolean().optional(),
});

/** A bottle or a category that allows only a few servings; the frontend words the warning. */
export const LowStockResource = LocalizedName.extend({
  sourceType: z.enum(['BOTTLE', 'CATEGORY']),
  sourceId: Id,
  servings: z.number().int(),
});

/** The lines to flag as missing are the `ingredients` whose `isAvailable` is false. */
export const CocktailAvailability = z.strictObject({
  cocktailId: Id,
  /** What the stock allows: the recipe has at least one line, and every line has stock. */
  isAvailable: z.boolean(),
  /**
   * Servings the stock allows: 0 when unavailable, 999 when `unlimitedServings` is true. A
   * measured stock can also give 999 or more: never compare this number to 999.
   */
  maxServings: z.number().int(),
  /** The cocktail is available and no measured stock limits its servings. */
  unlimitedServings: z.boolean(),
  ingredients: z.array(IngredientAvailability),
  lowStock: z.array(LowStockResource),
  /** The manual switch of the admin (`isAvailable` of the cocktail). */
  offered: z.boolean(),
  /** What guests see on the menus: offered, and at least one serving in stock. */
  availableToGuests: z.boolean(),
});

/** Availability of every cocktail, keyed by cocktail id. */
export const CocktailAvailabilities = z.record(z.string(), CocktailAvailability);

export const MAX_EVENING_GLASSES = 999;

export const EveningPlan = z.object({
  recipes: z
    .array(
      z.object({
        cocktailId: Id.max(2_147_483_647),
        glasses: z.number().int().positive().max(MAX_EVENING_GLASSES),
      }),
    )
    .min(1),
});
export const eveningRequest = { body: EveningPlan };
export type EveningPlan = z.output<typeof EveningPlan>;

const EveningVolume = LocalizedName.extend({
  sourceType: z.enum(['BOTTLE', 'CATEGORY']),
  sourceId: Id,
  /** Category totals include the demands on named bottles in that category. */
  requiredMl: z.number().positive(),
  availableMl: z.number().nonnegative(),
  missingMl: z.number().nonnegative(),
});

const EveningCheck = z.union([
  z.strictObject({ cocktailId: Id, reason: z.literal('emptyRecipe') }),
  LocalizedName.extend({
    cocktailId: Id,
    cocktailIngredientId: Id,
    quantity: z.number(),
    unit: z.string(),
    abbreviationTranslations: StoredTranslations.optional(),
    bottleId: Id.optional(),
    reason: z.enum(['unknownSource', 'unmeasured', 'noStock', 'ingredient', 'unavailable']),
  }),
]);

export const EveningSimulation = z.strictObject({
  feasible: z.boolean(),
  volumes: z.array(EveningVolume),
  checks: z.array(EveningCheck),
});
export type EveningSimulation = z.output<typeof EveningSimulation>;
