import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError } from '../../errors';
import { ImportRecipeV1, ImportResolutions } from '../../validation/cocktailImport';
import { importedCategoryTypePath } from '../../validation/categories';
import { SOURCE_KEYS, SourceType } from '../../validation/cocktails';
import { categoryTypeNameFor, createMissingCategoryType } from '../categoryTypeService';
import { parseNameTranslations, serializeTranslations } from '../../utils/translations';
import { CaseInsensitiveIndex, CaseInsensitiveMatch, previewMatch } from '../../utils/uniqueness';
import { nameToStore, translationsToStore } from '../../utils/storedNames';
import { defaultMenuDisplay } from '../../utils/unitMenuDisplay';
import { composeName } from '../../utils/invisibleCharacters';
import { createCocktailIn, IngredientLineValue } from './cocktailService';
import {
  collectImportReferences,
  ImportReferences,
  ImportedLine,
  lowercase,
} from './importReferences';

/**
 * Import of a cocktail exported as JSON (format version 1).
 *
 * The preview matches each unit, category, bottle and ingredient the recipe names
 * with an existing row. The admin then picks, for each one, an existing row, a new
 * one or nothing (`skip`), and the confirmation writes everything in one transaction.
 */

type ImportedRecipe = z.output<typeof ImportRecipeV1>['cocktail'];
type Resolutions = z.output<typeof ImportResolutions>;
type Db = Prisma.TransactionClient;

type EntityKind = 'unit' | 'category' | 'bottle' | 'ingredient';

/**
 * Detail of an `errors.importUnresolved` 400: `line` is the index of the recipe line,
 * `name` the unit abbreviation or the source name of the file (null for a line without unit).
 */
export interface UnresolvedReference {
  line: number;
  kind: EntityKind;
  name: string | null;
}

/** Ids of the matched or created entities, keyed like the references (lowercased). */
interface ResolvedIds {
  unit: Map<string, number>;
  category: Map<string, number>;
  bottle: Map<string, number>;
  ingredient: Map<string, number>;
}

const SOURCE_KIND: Record<z.output<typeof SourceType>, EntityKind> = {
  BOTTLE: 'bottle',
  CATEGORY: 'category',
  INGREDIENT: 'ingredient',
};

// --- Preview ---------------------------------------------------------------

/** Cocktail names are not unique (C-07): a same name, whatever its case, is only reported. */
async function cocktailNameExists(name: string): Promise<boolean> {
  const cocktails = await prisma.cocktail.findMany({ select: { name: true } });
  return cocktails.some((cocktail) => lowercase(cocktail.name) === lowercase(name));
}

// `name` is the compared field: the abbreviation for a unit
function existingRow<Row extends { id: number }>(row: Row, keyOf: (row: Row) => string) {
  return parseNameTranslations({ ...row, id: row.id, name: keyOf(row) });
}

/** Finds the existing row for a name or an abbreviation. */
interface RowMatcher<Row> {
  match(value: string): CaseInsensitiveMatch<Row>;
}

/** Pairs each reference with the existing row `rows` finds for its name (`refValue`). */
function matchReferences<Ref, Row extends { id: number }>(
  refs: Map<string, Ref>,
  refValue: (ref: Ref) => string,
  rows: RowMatcher<Row>,
  keyOf: (row: Row) => string,
) {
  return Array.from(refs.values()).map((ref) => ({
    ref,
    ...previewMatch(rows.match(refValue(ref)), (row) => existingRow(row, keyOf)),
  }));
}

/**
 * Bottle names repeat, and ingredient names may differ only by case: unlike categories and units,
 * nothing makes them unique ignoring case. The exact row is proposed first, else the first row
 * equal ignoring case, never an ambiguity (`matchFirst`).
 */
function exactOrFirst<Row>(rows: Row[], keyOf: (row: Row) => string): RowMatcher<Row> {
  const index = new CaseInsensitiveIndex(rows, keyOf);
  return { match: (value) => index.matchFirst(value) };
}

const byName = (row: { name: string }) => row.name;
const byAbbreviation = (row: { abbreviation: string }) => row.abbreviation;

export async function previewImport(recipe: ImportedRecipe) {
  const refs = collectImportReferences(recipe);
  const units = new CaseInsensitiveIndex(await prisma.unit.findMany(), byAbbreviation);
  const categories = new CaseInsensitiveIndex(await prisma.category.findMany(), byName);
  const bottles = exactOrFirst(
    await prisma.bottle.findMany({ include: { category: true } }),
    byName,
  );
  const ingredients = exactOrFirst(await prisma.ingredient.findMany(), byName);
  return {
    cocktail: {
      name: recipe.name,
      description: recipe.description,
      tags: recipe.tags || [],
      alreadyExists: await cocktailNameExists(recipe.name),
    },
    units: matchReferences(refs.units, (ref) => ref.abbreviation, units, byAbbreviation),
    categories: matchReferences(refs.categories, byName, categories, byName),
    bottles: matchReferences(refs.bottles, byName, bottles, byName),
    ingredients: matchReferences(refs.ingredients, byName, ingredients, byName),
  };
}

// --- Entity resolution -----------------------------------------------------

interface Resolution<Data> {
  action: 'use_existing' | 'create' | 'skip';
  existingId?: number | null;
  data?: Data;
}

// The wizard keys resolutions by lowercased name, like the references; older clients may not
function byLowercaseKey<T>(resolutions: Record<string, T> | undefined): Map<string, T> {
  return new Map(Object.entries(resolutions ?? {}).map(([key, value]) => [lowercase(key), value]));
}

/**
 * Applies the admin's choice to every entity the recipe refers to and returns the ids
 * found or created. A skipped entity, or one without a usable choice, is left out:
 * the recipe lines that need it are refused or fall back later (`toRecipeLine`).
 */
async function resolveEntities<Ref, Data>(
  refs: Map<string, Ref>,
  resolutions: Record<string, Resolution<Data>> | undefined,
  create: (data: Data, ref: Ref, key: string) => Promise<number>,
): Promise<Map<string, number>> {
  const choices = byLowercaseKey(resolutions);
  const ids = new Map<string, number>();
  for (const [key, ref] of refs) {
    const choice = choices.get(key);
    if (choice?.action === 'use_existing' && choice.existingId) {
      ids.set(key, choice.existingId);
    } else if (choice?.action === 'create' && choice.data) {
      ids.set(key, await create(choice.data, ref, key));
    }
  }
  return ids;
}

function unresolved(details: UnresolvedReference[]): BadRequestError {
  return new BadRequestError('errors.importUnresolved', details);
}

// The first recipe line that names this bottle, as its source or as a preferred bottle
function firstLineUsingBottle(recipe: ImportedRecipe, key: string): number {
  return (recipe.ingredients ?? []).findIndex((line) => {
    if (line.sourceType === 'BOTTLE') return lowercase(line.sourceName) === key;
    return (
      line.sourceType === 'CATEGORY' &&
      (line.preferredBottles ?? []).some((bottle) => lowercase(bottle.name) === key)
    );
  });
}

interface IngredientRow {
  id: number;
  name: string;
}

/**
 * Ingredients by the name a new one would be stored under (composed, `nameToStore`): the unique
 * index refuses a second ingredient of that name, so an ingredient to create that one already holds,
 * existing or created earlier by this import, is used as it is, as a category or a unit that exists
 * ignoring case is. The row stored exactly under that name comes first; else a row whose name is
 * only its decomposed form, which looks the same. Unlike categories and units, the case counts:
 * ingredient names may differ only by case (C-19).
 */
function ingredientsByStoredName(rows: IngredientRow[]) {
  const byName = new Map<string, IngredientRow>();
  const add = (row: IngredientRow) => {
    const name = composeName(row.name);
    if (!byName.has(name) || row.name === name) byName.set(name, row);
  };
  rows.forEach(add);
  return { add, get: (name: string) => byName.get(name) };
}

// A name the admin cleared in the wizard falls back on the one in the file. A unit or category
// to create that already exists ignoring case is used as it is (`findOrCreate`). The names of a
// created unit, category or ingredient are stored composed, like the routes store them
async function resolveAll(
  db: Db,
  recipe: ImportedRecipe,
  refs: ImportReferences,
  resolutions: Resolutions | undefined,
) {
  const units = new CaseInsensitiveIndex(await db.unit.findMany(), byAbbreviation);
  const unit = await resolveEntities(refs.units, resolutions?.units, async (data, ref, key) => {
    const abbreviation = data.abbreviation || ref.abbreviation || key;
    const row = await units.findOrCreate(abbreviation, 'errors.ambiguousUnitAbbreviation', () =>
      db.unit.create({
        data: {
          // A hand-made file may give no unit name: the abbreviation names it then
          name: nameToStore(data.name || ref.name || abbreviation),
          abbreviation: nameToStore(abbreviation),
          conversionFactorToMl: data.conversionFactorToMl ?? null,
          nameTranslations: serializeTranslations(translationsToStore(data.nameTranslations)),
          menuDisplay: defaultMenuDisplay(data.conversionFactorToMl),
        },
      }),
    );
    return row.id;
  });

  const categories = new CaseInsensitiveIndex(await db.category.findMany(), byName);
  const category = await resolveEntities(
    refs.categories,
    resolutions?.categories,
    async (data, ref, key) => {
      const name = data.name || ref.name || key;
      // The schema defaults the type to SPIRIT. The wizard keys resolutions by lowercased name, like `key`.
      // Checked before the lookup, so the request is refused or not whatever the database holds
      const typeName = await categoryTypeNameFor(db, data.type, importedCategoryTypePath(key));
      const row = await categories.findOrCreate(name, 'errors.ambiguousCategoryName', async () => {
        await createMissingCategoryType(db, typeName);
        return db.category.create({
          data: {
            name: nameToStore(name),
            type: typeName,
            desiredStock: data.desiredStock,
            minimumPercent: data.minimumPercent,
            nameTranslations: serializeTranslations(translationsToStore(data.nameTranslations)),
          },
        });
      });
      return row.id;
    },
  );

  const bottle = await resolveEntities(
    refs.bottles,
    resolutions?.bottles,
    async (data, ref, key) => {
      const categoryName = data.categoryName || ref.categoryName;
      const categoryId = categoryName ? category.get(lowercase(categoryName)) : undefined;
      // Named as in the file, like every other unresolved reference
      if (!categoryId)
        throw unresolved([
          { line: firstLineUsingBottle(recipe, key), kind: 'bottle', name: ref.name },
        ]);
      const { capacityMl, remainingPercent, alcoholPercentage } = data;
      const created = await db.bottle.create({
        data: {
          name: data.name || ref.name || key,
          categoryId,
          capacityMl,
          remainingPercent,
          alcoholPercentage,
        },
      });
      return created.id;
    },
  );

  const ingredients = ingredientsByStoredName(await db.ingredient.findMany());
  const ingredient = await resolveEntities(
    refs.ingredients,
    resolutions?.ingredients,
    async (data, ref, key) => {
      const name = nameToStore(data.name || ref.name || key);
      const existing = ingredients.get(name);
      if (existing) return existing.id;
      const created = await db.ingredient.create({
        data: {
          name,
          icon: data.icon ?? null,
          nameTranslations: serializeTranslations(translationsToStore(data.nameTranslations)),
        },
      });
      ingredients.add(created);
      return created.id;
    },
  );

  return { unit, category, bottle, ingredient };
}

// --- Recipe lines ----------------------------------------------------------

type LineSource = Pick<
  IngredientLineValue,
  'sourceType' | 'bottleId' | 'categoryId' | 'ingredientId'
>;

/**
 * The source of an imported line. A skipped bottle falls back on its category
 * (any bottle of the category will do) when the category is resolved.
 */
function resolveSource(line: ImportedLine, ids: ResolvedIds): LineSource | null {
  const id = ids[SOURCE_KIND[line.sourceType]].get(lowercase(line.sourceName));
  if (id) return { sourceType: line.sourceType, [SOURCE_KEYS[line.sourceType]]: id };

  const categoryName = line.sourceType === 'BOTTLE' ? line.sourceDetail?.categoryName : undefined;
  const categoryId = categoryName ? ids.category.get(lowercase(categoryName)) : undefined;
  return categoryId ? { sourceType: 'CATEGORY', categoryId } : null;
}

// Preferred bottles only mean something on a CATEGORY line; a skipped one is dropped
function preferredBottleIds(
  line: ImportedLine,
  source: LineSource,
  ids: ResolvedIds,
): number[] | undefined {
  if (source.sourceType !== 'CATEGORY') return undefined;
  return (line.preferredBottles ?? [])
    .map((bottle) => ids.bottle.get(lowercase(bottle.name)))
    .filter((id): id is number => id !== undefined);
}

/** Lists what the line misses: its unit, its source, or both. */
function missingReferences(
  line: ImportedLine,
  index: number,
  unitId: number | undefined,
  source: LineSource | null,
) {
  const missing: UnresolvedReference[] = [];
  if (!unitId) missing.push({ line: index, kind: 'unit', name: line.unit?.abbreviation ?? null });
  if (!source)
    missing.push({ line: index, kind: SOURCE_KIND[line.sourceType], name: line.sourceName });
  return missing;
}

/**
 * Builds the recipe lines from the resolved ids. Every line must end with a unit and
 * the key of its source type: otherwise nothing is written and the 400 lists them all.
 */
function toRecipeLines(lines: ImportedLine[], ids: ResolvedIds): IngredientLineValue[] {
  const missing: UnresolvedReference[] = [];
  const recipeLines: IngredientLineValue[] = [];
  lines.forEach((line, index) => {
    const unitId = line.unit ? ids.unit.get(lowercase(line.unit.abbreviation)) : undefined;
    const source = resolveSource(line, ids);
    missing.push(...missingReferences(line, index, unitId, source));
    if (unitId && source) {
      recipeLines.push({
        ...source,
        quantity: line.quantity,
        unitId,
        preferredBottleIds: preferredBottleIds(line, source, ids),
      });
    }
  });
  if (missing.length > 0) throw unresolved(missing);
  return recipeLines;
}

// --- Confirmation ----------------------------------------------------------

/** Creates the entities the admin asked for, then the cocktail, in one transaction. */
export async function confirmImport(recipe: ImportedRecipe, resolutions: Resolutions | undefined) {
  const refs = collectImportReferences(recipe);
  return prisma.$transaction(async (tx) => {
    const ids = await resolveAll(tx, recipe, refs, resolutions);
    return createCocktailIn(tx, {
      name: recipe.name,
      description: recipe.description,
      notes: recipe.notes,
      tags: recipe.tags,
      isAvailable: true,
      ingredients: toRecipeLines(recipe.ingredients ?? [], ids),
      instructions: (recipe.instructions ?? []).map((step) => step.text),
    });
  });
}
