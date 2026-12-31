import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client';
import {
  RECIPE_REFUSALS,
  type RecipeChange as RecipeChangeSchema,
} from '../../validation/recipeVersion';
import { rowVersion } from '../rowVersion';

/**
 * The version of a recipe (task C-102): the fields and the lists `PUT /cocktails/:id` writes.
 *
 * - A request that replaces the lines or the steps claims the version its client read
 *   (`claimRecipe`): it is refused when anything changed since.
 * - An update of the other fields, and a deletion that removes lines or preferred bottles, record
 *   a change (`recordRecipeChange`) in their own transaction.
 *
 * The photo has its own route and no update overwrites it: it leaves the version.
 */
export type RecipeChange = z.output<typeof RecipeChangeSchema>;

const recipe = rowVersion({
  table: 'Cocktail',
  column: 'recipeVersion',
  read: async (db, id) => {
    // An unknown cocktail ends in a 404 (Prisma P2025)
    const { recipeVersion } = await db.cocktail.findUniqueOrThrow({
      where: { id },
      select: { recipeVersion: true },
    });
    return recipeVersion;
  },
  missing: { message: 'errors.recipeVersionMissing', reason: RECIPE_REFUSALS.missing },
  stale: { message: 'errors.recipeVersionStale', reason: RECIPE_REFUSALS.stale },
});

/** Checks and replaces the version the client read. Call it first in the transaction. */
export const claimRecipe = recipe.claim;

export const missingRecipeVersion = recipe.missingVersion;

/** Gives the recipe a new version after a change, in the same transaction. */
export const recordRecipeChange = recipe.record;

/**
 * The recipes that hold one of these lines, or prefer one of these bottles. Read them before the
 * deletion: nothing tells afterwards which recipes it changed.
 */
export async function findChangedRecipes(
  tx: Prisma.TransactionClient,
  lines: Prisma.CocktailIngredientWhereInput,
  bottleIds: number[] = [],
): Promise<number[]> {
  const rows = await tx.cocktailIngredient.findMany({
    where: { OR: [lines, { preferredBottles: { some: { bottleId: { in: bottleIds } } } }] },
    select: { cocktailId: true },
    distinct: ['cocktailId'],
    orderBy: { cocktailId: 'asc' },
  });
  return rows.map(({ cocktailId }) => cocktailId);
}

export async function recordRecipeChanges(
  tx: Prisma.TransactionClient,
  ids: number[],
): Promise<RecipeChange[]> {
  const changes: RecipeChange[] = [];
  for (const id of ids) changes.push({ id, ...(await recordRecipeChange(tx, id)) });
  return changes;
}
