import { z } from 'zod';
import {
  CocktailRef,
  Id,
  RequiredText,
  StoredTranslations,
  Timestamp,
  Translations,
} from './common';

export const IngredientCreate = z.object({
  name: RequiredText,
  icon: z.string().nullish(),
  nameTranslations: Translations.optional(),
});

export const IngredientUpdate = IngredientCreate.partial().extend({
  isAvailable: z.boolean().optional(),
});

/** `ids` limits the switch to these ingredients: an undo switches back only what an action changed. */
export const BulkAvailability = z.object({
  available: z.boolean(),
  ids: z.array(Id).optional(),
});

/** Ids in a query string, separated by commas: `3,8,12`. */
const IdListQuery = z
  .string()
  .regex(/^\d+(,\d+)*$/, { message: 'Expected ids separated by commas' })
  .transform((value) => value.split(',').map(Number));

/** The state asked for (`available=true` or `false`) and, optionally, the only ingredients to switch. */
export const AvailabilityImpactQuery = z.object({
  available: z.enum(['true', 'false']).transform((value) => value === 'true'),
  ids: IdListQuery.optional(),
});

export const Ingredient = z.strictObject({
  id: Id,
  name: z.string(),
  nameTranslations: StoredTranslations,
  icon: z.string().nullable(),
  isAvailable: z.boolean(),
  createdAt: Timestamp,
});

/** An ingredient in the list of the ingredients page, with the cocktails that use it, sorted by name. */
export const IngredientListItem = Ingredient.extend({ cocktails: z.array(CocktailRef) });

/** What the public pages get of an ingredient: its stock switch stays on the server. */
export const PublicIngredient = Ingredient.pick({
  id: true,
  name: true,
  nameTranslations: true,
  icon: true,
});

/** Answer of the bulk availability switch: the ingredients it changed, the ones an undo switches back. */
export const BulkAvailabilityResponse = z.strictObject({
  message: z.string(),
  updated: z.number().int(),
  ids: z.array(Id),
});

/**
 * What switching ingredients would change, without writing anything: `ingredientIds` are the
 * ingredients not in that state yet, `cocktails` the cocktails offered to guests (switch on)
 * that the stock would make available, or unavailable.
 */
export const IngredientAvailabilityImpact = z.strictObject({
  ingredientIds: z.array(Id),
  cocktails: z.array(CocktailRef),
});
