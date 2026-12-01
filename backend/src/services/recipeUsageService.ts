import { prisma } from '../lib/prisma';

export interface CocktailRef {
  id: number;
  name: string;
}

/** The column of a recipe line that names what it uses. */
export type RecipeSource = 'unitId' | 'ingredientId';

/**
 * The cocktails whose recipe uses each unit or ingredient, keyed by its id, each
 * cocktail once and sorted by name. An item no recipe uses has no entry.
 */
export async function cocktailsUsing(source: RecipeSource): Promise<Map<number, CocktailRef[]>> {
  const lines = await prisma.cocktailIngredient.findMany({
    select: { unitId: true, ingredientId: true, cocktail: { select: { id: true, name: true } } },
  });

  const byItem = new Map<number, Map<number, CocktailRef>>();
  for (const line of lines) {
    const itemId = line[source];
    if (itemId === null) continue;
    const cocktails = byItem.get(itemId) ?? new Map<number, CocktailRef>();
    cocktails.set(line.cocktail.id, line.cocktail);
    byItem.set(itemId, cocktails);
  }

  return new Map(
    [...byItem].map(([itemId, cocktails]) => [
      itemId,
      [...cocktails.values()].sort((a, b) => a.name.localeCompare(b.name)),
    ]),
  );
}
