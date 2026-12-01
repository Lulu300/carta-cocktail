import { prisma } from '../lib/prisma';
import { computeAvailability, loadStock, type StockSnapshot } from './availabilityService';
import type { CocktailRef } from './recipeUsageService';

export interface IngredientAvailabilityImpact {
  /** The ingredients not in the state asked yet: those a switch would change. */
  ingredientIds: number[];
  /** Cocktails offered to guests (switch on) whose stock availability would flip, sorted by name. */
  cocktails: CocktailRef[];
}

function withIngredientsSwitched(
  stock: StockSnapshot,
  ingredientIds: number[],
  available: boolean,
): StockSnapshot {
  const ingredients = new Map(stock.ingredients);
  for (const id of ingredientIds) {
    const ingredient = ingredients.get(id);
    if (ingredient) ingredients.set(id, { ...ingredient, isAvailable: available });
  }
  return { ...stock, ingredients };
}

/**
 * What marking ingredients available or not would change, without writing anything.
 * `ids` limits it to these ingredients, all of them when omitted. A cocktail whose
 * own switch is off is left out: guests never see it, whatever the stock.
 */
export async function previewIngredientAvailability(
  available: boolean,
  ids?: number[],
): Promise<IngredientAvailabilityImpact> {
  const offeredCocktails = await prisma.cocktail.findMany({
    where: { isAvailable: true },
    select: { id: true, name: true },
  });
  const { recipes, stock } = await loadStock(
    prisma,
    offeredCocktails.map((cocktail) => cocktail.id),
  );

  const ingredientIds = [...stock.ingredients.values()]
    .filter((ingredient) => ingredient.isAvailable !== available)
    .filter((ingredient) => ids === undefined || ids.includes(ingredient.id))
    .map((ingredient) => ingredient.id)
    .sort((a, b) => a - b);
  const switchedStock = withIngredientsSwitched(stock, ingredientIds, available);

  const cocktails = offeredCocktails
    .filter((cocktail) => {
      const lines = recipes.get(cocktail.id)?.lines ?? [];
      const before = computeAvailability(cocktail.id, lines, stock).isAvailable;
      const after = computeAvailability(cocktail.id, lines, switchedStock).isAvailable;
      return before !== after;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return { ingredientIds, cocktails };
}

/**
 * Marks ingredients available or not, all of them when `ids` is omitted, and
 * returns the ids of those that changed: switching them back undoes the action
 * exactly, leaving alone the ingredients that were already in that state.
 */
export async function setIngredientsAvailability(
  available: boolean,
  ids?: number[],
): Promise<number[]> {
  return prisma.$transaction(async (tx) => {
    const changed = await tx.ingredient.findMany({
      where: { isAvailable: !available, ...(ids && { id: { in: ids } }) },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    const changedIds = changed.map((ingredient) => ingredient.id);
    await tx.ingredient.updateMany({
      where: { id: { in: changedIds } },
      data: { isAvailable: available },
    });
    return changedIds;
  });
}
