import { z } from 'zod';
import { DeletionResponse, Id } from './common';

/**
 * Version of a recipe: every field and list `PUT /cocktails/{id}` writes, the photo excluded.
 * Opaque: a client sends back the one it read, and never makes one up.
 */
export const RecipeVersion = z.string().min(1);

/** The version a client read with the recipe it is about to replace. */
export const ReadRecipeVersion = RecipeVersion.describe(
  'The `recipeVersion` read with the cocktail (`getCocktail`), in the same answer as the recipe this request replaces. Required with `ingredients` or `instructions`.',
);

/**
 * What a deletion did to the version of a recipe. A client whose own version is
 * `previousVersion` missed no other change, and goes on with `version` once it has removed the
 * deleted item from its copy. Any other client must read the recipe again.
 */
export const RecipeChange = z.strictObject({
  id: Id,
  previousVersion: RecipeVersion,
  version: RecipeVersion,
});

/** Answer of the deletion of a bottle, a category or an ingredient. */
export const SourceDeletionResponse = DeletionResponse.extend({
  /**
   * Every recipe the deletion changed. `impact.cocktails` only lists the ones that lost a line,
   * not the ones that only preferred a deleted bottle.
   */
  recipes: z.array(RecipeChange),
});

/** `details.reason` of a refused update, which tells it apart from the other 400 and 409. */
export const RECIPE_REFUSALS = {
  missing: 'recipeVersionMissing',
  stale: 'recipeVersionStale',
} as const;
