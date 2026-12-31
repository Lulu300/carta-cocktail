import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { ConflictError } from '../errors';
import {
  findChangedRecipes,
  recordRecipeChanges,
  type RecipeChange,
} from './cocktail/recipeVersion';
import { recordCompositionChange } from './compositionVersion';

/**
 * Deletion of the items that recipes reference (bottles, categories,
 * ingredients, units), and what deleting a cocktail or a bottle changes.
 *
 * The schema restricts these deletions: an item used by a recipe is refused
 * with a 409 that lists what it would break. `force` then deletes the recipe
 * lines that use it in the same transaction. The cascade stays in this code,
 * never implicit in the database.
 *
 * Menus never block a deletion: the item leaves them, published ones included,
 * and the impact names them so that the admin is told before and after.
 */

export interface ImpactedCocktail {
  id: number;
  name: string;
  /** Recipe lines of the cocktail that use the item: a forced deletion removes them. */
  removedLines: number;
}

export interface ImpactedBottle {
  id: number;
  name: string;
}

export interface ImpactedMenu {
  id: number;
  name: string;
  isPublic: boolean;
}

/** Sent as `details` of the 409, and as `impact` once a deletion is done. */
export interface DeletionImpact {
  cocktails: ImpactedCocktail[];
  bottles: ImpactedBottle[];
  /** Menus the deletion removes the item from: those of a cocktail, a bottle or the bottles of a category. */
  menus: ImpactedMenu[];
}

/** What a deletion changed, with the new version of every recipe it touched (task C-102). */
export interface SourceDeletion {
  impact: DeletionImpact;
  recipes: RecipeChange[];
}

type Db = Prisma.TransactionClient;

/** `?force=true` asks to delete an item that is in use, with what uses it. */
export function isForceRequested(value: unknown): boolean {
  return value === 'true';
}

async function findImpactedCocktails(
  db: Db,
  lines: Prisma.CocktailIngredientWhereInput,
): Promise<ImpactedCocktail[]> {
  const rows = await db.cocktailIngredient.findMany({
    where: lines,
    select: { cocktail: { select: { id: true, name: true } } },
    orderBy: { cocktailId: 'asc' },
  });
  const byCocktail = new Map<number, ImpactedCocktail>();
  for (const { cocktail } of rows) {
    const impacted = byCocktail.get(cocktail.id) ?? { ...cocktail, removedLines: 0 };
    impacted.removedLines += 1;
    byCocktail.set(cocktail.id, impacted);
  }
  return [...byCocktail.values()];
}

const IMPACTED_MENU_SELECT = { id: true, name: true, isPublic: true } satisfies Prisma.MenuSelect;

function findMenusListingBottles(db: Db, bottleIds: number[]): Promise<ImpactedMenu[]> {
  return db.menu.findMany({
    where: { bottles: { some: { bottleId: { in: bottleIds } } } },
    select: IMPACTED_MENU_SELECT,
    orderBy: { name: 'asc' },
  });
}

function findMenusListingCocktail(db: Db, cocktailId: number): Promise<ImpactedMenu[]> {
  return db.menu.findMany({
    where: { cocktails: { some: { cocktailId } } },
    select: IMPACTED_MENU_SELECT,
    orderBy: { name: 'asc' },
  });
}

async function findBottleImpact(db: Db, id: number): Promise<DeletionImpact> {
  return {
    // A bottle that is only a preferred bottle is not "in use": the preference goes with it.
    cocktails: await findImpactedCocktails(db, { bottleId: id }),
    bottles: [],
    menus: await findMenusListingBottles(db, [id]),
  };
}

/** What deleting the bottle would change, without deleting it. 404 for an unknown bottle. */
export async function previewBottleDeletion(id: number): Promise<DeletionImpact> {
  await prisma.bottle.findUniqueOrThrow({ where: { id }, select: { id: true } });
  return findBottleImpact(prisma, id);
}

/**
 * What deleting the cocktail would change: the menus that list it. Nothing blocks
 * the deletion of a cocktail. 404 for an unknown cocktail.
 */
export async function previewCocktailDeletion(id: number): Promise<DeletionImpact> {
  await prisma.cocktail.findUniqueOrThrow({ where: { id }, select: { id: true } });
  return { cocktails: [], bottles: [], menus: await findMenusListingCocktail(prisma, id) };
}

/** An outdated list of these menus must not bring the deleted item back, nor hide its removal. */
async function recordRemovalFrom(tx: Db, menus: ImpactedMenu[]): Promise<void> {
  for (const menu of menus) await recordCompositionChange(tx, menu.id);
}

/**
 * Deletes a cocktail, which leaves its menus with it (onDelete: Cascade), and returns the name of
 * its photo. A missing cocktail ends in a 404 (Prisma P2025).
 */
export async function deleteCocktailRow(id: number): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    const menus = await findMenusListingCocktail(tx, id);
    const { imagePath } = await tx.cocktail.delete({ where: { id }, select: { imagePath: true } });
    await recordRemovalFrom(tx, menus);
    return imagePath;
  });
}

function refuseUnlessForced(impact: DeletionImpact, force: boolean, conflictKey: string): void {
  const isInUse = impact.cocktails.length > 0 || impact.bottles.length > 0;
  if (isInUse && !force) throw new ConflictError(conflictKey, impact);
}

/** Removes everything that references the bottles, but not the bottles themselves. */
async function deleteBottleReferences(tx: Db, bottleIds: number[]): Promise<void> {
  const where = { bottleId: { in: bottleIds } };
  await tx.cocktailIngredient.deleteMany({ where });
  await tx.cocktailPreferredBottle.deleteMany({ where });
  await tx.menuBottle.deleteMany({ where });
}

export async function deleteBottle(id: number, force: boolean): Promise<SourceDeletion> {
  return prisma.$transaction(async (tx) => {
    const impact = await findBottleImpact(tx, id);
    refuseUnlessForced(impact, force, 'errors.inUseByCocktails');
    const changed = await findChangedRecipes(tx, { bottleId: id }, [id]);
    await deleteBottleReferences(tx, [id]);
    await tx.bottle.delete({ where: { id } });
    await recordRemovalFrom(tx, impact.menus);
    return { impact, recipes: await recordRecipeChanges(tx, changed) };
  });
}

export async function deleteIngredient(id: number, force: boolean): Promise<SourceDeletion> {
  return prisma.$transaction(async (tx) => {
    const impact = {
      cocktails: await findImpactedCocktails(tx, { ingredientId: id }),
      bottles: [],
      menus: [],
    };
    refuseUnlessForced(impact, force, 'errors.inUseByCocktails');
    const changed = await findChangedRecipes(tx, { ingredientId: id });
    await tx.cocktailIngredient.deleteMany({ where: { ingredientId: id } });
    await tx.ingredient.delete({ where: { id } });
    return { impact, recipes: await recordRecipeChanges(tx, changed) };
  });
}

export async function deleteCategory(id: number, force: boolean): Promise<SourceDeletion> {
  return prisma.$transaction(async (tx) => {
    const bottles = await tx.bottle.findMany({
      where: { categoryId: id },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    const bottleIds = bottles.map((bottle) => bottle.id);
    const lines = { OR: [{ categoryId: id }, { bottleId: { in: bottleIds } }] };
    const cocktails = await findImpactedCocktails(tx, lines);
    const impact = { cocktails, bottles, menus: await findMenusListingBottles(tx, bottleIds) };
    refuseUnlessForced(
      impact,
      force,
      bottles.length > 0 ? 'errors.categoryNotEmpty' : 'errors.inUseByCocktails',
    );

    const changed = await findChangedRecipes(tx, lines, bottleIds);
    await deleteBottleReferences(tx, bottleIds);
    await tx.bottle.deleteMany({ where: { categoryId: id } });
    await tx.cocktailIngredient.deleteMany({ where: { categoryId: id } });
    await tx.category.delete({ where: { id } });
    await recordRemovalFrom(tx, impact.menus);
    return { impact, recipes: await recordRecipeChanges(tx, changed) };
  });
}

/**
 * Units cannot be force-deleted: a recipe line has no meaning without a unit,
 * so the admin first changes the unit of the lines that use it.
 */
export async function deleteUnit(id: number): Promise<void> {
  const impact = {
    cocktails: await findImpactedCocktails(prisma, { unitId: id }),
    bottles: [],
    menus: [],
  };
  refuseUnlessForced(impact, false, 'errors.inUseByCocktails');
  await prisma.unit.delete({ where: { id } });
}
