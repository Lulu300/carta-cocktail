import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError, NotFoundError } from '../../errors';
import { CocktailCreate, CocktailUpdate, IngredientLine, Tags } from '../../validation/cocktails';
import { deleteCocktailRow } from '../deletionService';
import { refuseNewRecipeDefects } from '../recipeDefectsService';
import { changesRow } from '../rowVersion';
import { removeImageFile } from './cocktailImage';
import { cocktailDetailInclude, cocktailInclude } from './includes';
import { claimRecipe, missingRecipeVersion, recordRecipeChange } from './recipeVersion';

type Db = Prisma.TransactionClient;
type CocktailInput = z.output<typeof CocktailCreate>;
type CocktailChanges = z.output<typeof CocktailUpdate>;

/** A recipe line once validated: by the create or update schema, or built by the import. */
export type IngredientLineValue = z.output<typeof IngredientLine>;

type ReferenceField = 'unitId' | 'bottleId' | 'categoryId' | 'ingredientId' | 'preferredBottleIds';
type ReferencedTable = 'units' | 'bottles' | 'categories' | 'ingredients';

const TABLE_OF_FIELD: Record<ReferenceField, ReferencedTable> = {
  unitId: 'units',
  bottleId: 'bottles',
  categoryId: 'categories',
  ingredientId: 'ingredients',
  preferredBottleIds: 'bottles',
};

const REFERENCE_FIELDS = Object.keys(TABLE_OF_FIELD) as ReferenceField[];

/** Detail of an `errors.unknownReference` 400: `line` is the index of the line in the request. */
export interface UnknownReference {
  line: number;
  field: ReferenceField;
  id: number;
}

/** Detail of an `errors.preferredBottleCategory` 400: `line` is the index of the line in the request. */
export interface ForeignPreference {
  line: number;
  categoryId: number;
  bottleId: number;
}

/** Maps a validated ingredient line to a nested Prisma create. The array index gives the position. */
export function toIngredientCreate(line: IngredientLineValue, index: number) {
  return {
    quantity: line.quantity,
    unitId: line.unitId,
    sourceType: line.sourceType,
    bottleId: line.bottleId ?? null,
    categoryId: line.categoryId ?? null,
    ingredientId: line.ingredientId ?? null,
    position: index,
    preferredBottles: line.preferredBottleIds
      ? { create: line.preferredBottleIds.map((bottleId) => ({ bottleId })) }
      : undefined,
  };
}

function toInstructionCreate(text: string, index: number) {
  return { stepNumber: index + 1, text };
}

// Tags are stored as a comma-separated string
function toTagsString(tags: z.output<typeof Tags> | undefined): string {
  return Array.isArray(tags) ? tags.join(',') : (tags ?? '');
}

function idsOf(line: IngredientLineValue, field: ReferenceField): number[] {
  const value = line[field];
  if (Array.isArray(value)) return value;
  return value == null ? [] : [value];
}

async function loadExistingIds(
  db: Db,
  lines: IngredientLineValue[],
): Promise<Record<ReferencedTable, Set<number>>> {
  const wanted = (table: ReferencedTable) =>
    REFERENCE_FIELDS.filter((field) => TABLE_OF_FIELD[field] === table).flatMap((field) =>
      lines.flatMap((line) => idsOf(line, field)),
    );
  const where = (table: ReferencedTable) => ({
    where: { id: { in: wanted(table) } },
    select: { id: true },
  });
  const toSet = (rows: { id: number }[]) => new Set(rows.map((row) => row.id));
  return {
    units: toSet(await db.unit.findMany(where('units'))),
    bottles: toSet(await db.bottle.findMany(where('bottles'))),
    categories: toSet(await db.category.findMany(where('categories'))),
    ingredients: toSet(await db.ingredient.findMany(where('ingredients'))),
  };
}

function unknownReferencesOf(
  line: IngredientLineValue,
  index: number,
  existing: Record<ReferencedTable, Set<number>>,
): UnknownReference[] {
  const unknown: UnknownReference[] = [];
  for (const field of REFERENCE_FIELDS) {
    for (const id of idsOf(line, field)) {
      if (!existing[TABLE_OF_FIELD[field]].has(id)) unknown.push({ line: index, field, id });
    }
  }
  return unknown;
}

/**
 * Throws a 400 listing every id of the lines that names no row. Without it, the
 * foreign key fails and the admin gets a bare "Validation error" with no line.
 * A NULL source key is not checked here: `refuseNewRecipeDefects` deals with it.
 */
export async function assertTargetsExist(db: Db, lines: IngredientLineValue[]): Promise<void> {
  if (lines.length === 0) return;
  const existing = await loadExistingIds(db, lines);
  const unknown = lines.flatMap((line, index) => unknownReferencesOf(line, index, existing));
  if (unknown.length > 0) throw new BadRequestError('errors.unknownReference', unknown);
}

function preferenceKey({ categoryId, bottleId }: Omit<ForeignPreference, 'line'>): string {
  return `${categoryId}:${bottleId}`;
}

/** The preferred bottles of the lines that are not in the category of their line. */
async function findForeignPreferences(
  db: Db,
  lines: IngredientLineValue[],
): Promise<ForeignPreference[]> {
  const preferences = lines.flatMap(({ categoryId, preferredBottleIds = [] }, line) =>
    // A line whose category was deleted has nothing to compare its bottles with
    categoryId == null
      ? []
      : preferredBottleIds.map((bottleId) => ({ line, categoryId, bottleId })),
  );
  if (preferences.length === 0) return [];
  const bottles = await db.bottle.findMany({
    where: { id: { in: preferences.map(({ bottleId }) => bottleId) } },
    select: { id: true, categoryId: true },
  });
  const categoryOf = new Map(bottles.map((bottle) => [bottle.id, bottle.categoryId]));
  return preferences.filter(({ categoryId, bottleId }) => categoryOf.get(bottleId) !== categoryId);
}

/** How many lines of the stored recipe hold each preference (`preferenceKey`). */
async function countStoredPreferences(db: Db, cocktailId: number): Promise<Map<string, number>> {
  const stored = await db.cocktailPreferredBottle.findMany({
    where: { cocktailIngredient: { cocktailId } },
    select: { bottleId: true, cocktailIngredient: { select: { categoryId: true } } },
  });
  const counts = new Map<string, number>();
  for (const { bottleId, cocktailIngredient } of stored) {
    if (cocktailIngredient.categoryId === null) continue;
    const key = preferenceKey({ categoryId: cocktailIngredient.categoryId, bottleId });
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Throws a 400 listing the preferred bottles that are not in the category of their line.
 * An update (`cocktailId`) may keep those its stored recipe already has: their bottle has moved
 * since, and the form sends them back with any edit. As for the recipe defects, the request lines
 * have no id: the update may hold as many of each as the stored recipe, not more.
 */
async function refuseNewForeignPreferences(
  db: Db,
  lines: IngredientLineValue[],
  cocktailId?: number,
): Promise<void> {
  const foreign = await findForeignPreferences(db, lines);
  if (foreign.length === 0) return;
  const allowed =
    cocktailId === undefined
      ? new Map<string, number>()
      : await countStoredPreferences(db, cocktailId);
  const added: ForeignPreference[] = [];
  for (const preference of foreign) {
    const key = preferenceKey(preference);
    const remaining = allowed.get(key) ?? 0;
    if (remaining > 0) allowed.set(key, remaining - 1);
    else added.push(preference);
  }
  if (added.length > 0) throw new BadRequestError('errors.preferredBottleCategory', added);
}

/** Creates a cocktail inside the caller's transaction (the import creates its entities first). */
export async function createCocktailIn(db: Db, input: CocktailInput) {
  const ingredients = input.ingredients ?? [];
  await assertTargetsExist(db, ingredients);
  await refuseNewForeignPreferences(db, ingredients);
  return db.cocktail.create({
    data: {
      name: input.name,
      description: input.description || null,
      notes: input.notes || null,
      tags: toTagsString(input.tags),
      isAvailable: input.isAvailable ?? true,
      recipeVersion: randomUUID(),
      ingredients: { create: ingredients.map(toIngredientCreate) },
      instructions: { create: (input.instructions ?? []).map(toInstructionCreate) },
    },
    include: cocktailInclude,
  });
}

export async function createCocktail(input: CocktailInput) {
  return prisma.$transaction((tx) => createCocktailIn(tx, input));
}

/** Longer than any write: the read then waits for it, as a query outside a transaction does. */
const READ_MAX_WAIT_MS = 60_000;

/**
 * The recipe, its menus and its version; null for an unknown cocktail.
 *
 * Prisma reads each list with a query of its own. The transaction makes them see the same
 * database: a write in between would answer the new lines with the version they replaced, and the
 * editor would take them for the recipe its draft comes from. It has to be interactive: Prisma
 * runs an array of one query without any transaction.
 */
export function readCocktailDetail(id: number) {
  return prisma.$transaction(
    (tx) => tx.cocktail.findUnique({ where: { id }, include: cocktailDetailInclude }),
    { maxWait: READ_MAX_WAIT_MS },
  );
}

/**
 * Writes only the fields present in `changes`, so a partial update such as
 * { isAvailable: false } keeps the recipe. Ingredients and instructions are
 * replaced only when their array is sent, in one transaction: if any part fails,
 * the stored recipe is left untouched. A line may keep a defect the stored recipe
 * already has (deleted source, quantity 0, preferred bottle moved to another category),
 * but not add a new one.
 *
 * Replacing a list requires `recipeVersion`, the version the client read. Without a list none is
 * asked for, and none is answered: the client may not have read the current recipe, and would
 * send an outdated list with it. A version sent anyway is checked.
 */
export async function updateCocktail(id: number, changes: CocktailChanges) {
  const { tags, ingredients, instructions, recipeVersion, ...texts } = changes;
  // Absent fields are undefined, which Prisma leaves untouched
  const fields = { ...texts, tags: tags === undefined ? undefined : toTagsString(tags) };
  const isVersioned = Boolean(ingredients ?? instructions ?? recipeVersion);

  return prisma.$transaction(async (tx) => {
    // A missing cocktail answers 404, even when the lines also name missing rows
    if (recipeVersion !== undefined) {
      // Before any read: SQLite refuses a write made after a read another connection outdated,
      // and the client would be told that the database is busy instead of what happened
      await claimRecipe(tx, id, recipeVersion);
    } else {
      const stored = await tx.cocktail.findUnique({ where: { id } });
      if (!stored) throw new NotFoundError();
      if (isVersioned) throw missingRecipeVersion();
      if (changesRow(stored, fields)) await recordRecipeChange(tx, id);
    }
    if (ingredients) {
      await refuseNewRecipeDefects(tx, id, ingredients);
      await assertTargetsExist(tx, ingredients);
      await refuseNewForeignPreferences(tx, ingredients, id);
    }
    return tx.cocktail.update({
      where: { id },
      data: {
        ...fields,
        ...(ingredients && {
          ingredients: { deleteMany: {}, create: ingredients.map(toIngredientCreate) },
        }),
        ...(instructions && {
          instructions: { deleteMany: {}, create: instructions.map(toInstructionCreate) },
        }),
      },
      include: cocktailInclude,
      omit: { recipeVersion: !isVersioned },
    });
  });
}

/**
 * Deletes a cocktail, then its photo. The row goes first: if the deletion fails,
 * the cocktail keeps its photo. A missing cocktail ends in a 404 (Prisma P2025).
 */
export async function removeCocktail(id: number): Promise<void> {
  const imagePath = await deleteCocktailRow(id);
  if (imagePath) await removeImageFile(imagePath);
}
