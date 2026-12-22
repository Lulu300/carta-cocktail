import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError } from '../../errors';
import { ImportRecipeV1, ImportResolutions } from '../../validation/cocktailImport';
import { importedCategoryTypePath } from '../../validation/categories';
import type { ValidationIssue } from '../../validation/validate';
import { SOURCE_KEYS, SourceType } from '../../validation/cocktails';
import { categoryTypeNameFor, createMissingCategoryType } from '../categoryTypeService';
import { parseNameTranslations, serializeTranslations } from '../../utils/translations';
import { CaseInsensitiveIndex, CaseInsensitiveMatch, previewMatch } from '../../utils/uniqueness';
import { nameToStore, translationsToStore } from '../../utils/storedNames';
import { defaultMenuDisplay } from '../../utils/unitMenuDisplay';
import { caseInsensitiveKey, composeName } from '../../utils/invisibleCharacters';
import { createCocktailIn, IngredientLineValue } from './cocktailService';
import {
  bottleKey,
  collectImportReferences,
  ImportReferences,
  ImportedLine,
  lowercase,
  matchBottles,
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

/** Bottle ids by occurrence, other ids by lowercased name or abbreviation. */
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

// --- Quantities ------------------------------------------------------------

/**
 * Files written before C-04 may hold a negative quantity, which the recipe form cannot save.
 * The file still reads; zero stays accepted (C-21).
 */
function negativeQuantities(recipe: ImportedRecipe) {
  return (recipe.ingredients ?? []).flatMap((line, index) =>
    line.quantity < 0
      ? [
          {
            line: index,
            sourceName: line.sourceName,
            quantity: line.quantity,
            unitAbbreviation: line.unit?.abbreviation ?? null,
          },
        ]
      : [],
  );
}

/** Same `details` as a validation 400, so that each refused row is named. */
function refuseNegativeQuantities(recipe: ImportedRecipe): void {
  const issues: ValidationIssue[] = negativeQuantities(recipe).map(({ line }) => ({
    path: `body.recipe.cocktail.ingredients.${line}.quantity`,
    code: 'too_small',
    message: 'Quantity must not be negative',
  }));
  if (issues.length > 0) throw new BadRequestError('errors.importNegativeQuantity', issues);
}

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
 * Ingredient names may differ only by case. Unlike categories and units,
 * nothing makes them unique ignoring case. The exact row is proposed first, else the first row
 * equal ignoring case, never an ambiguity (`matchFirst`).
 */
function exactOrFirst<Row>(rows: Row[], keyOf: (row: Row) => string): RowMatcher<Row> {
  const index = new CaseInsensitiveIndex(rows, keyOf);
  return { match: (value) => index.matchFirst(value) };
}

const byName = (row: { name: string }) => row.name;
const byAbbreviation = (row: { abbreviation: string }) => row.abbreviation;

/** Before C-07, Rum and RUM could coexist. Check every source spelling before
 * accepting one resolution for the whole key. Null means a choice is required. */
function matchCategories<Row extends { id: number }>(
  refs: ImportReferences,
  rows: RowMatcher<Row>,
) {
  const targets = new Map<string, number | null>();
  const matches = new Map<string, CaseInsensitiveMatch<Row>>();
  for (const [key, spellings] of refs.categorySpellings) {
    const candidates = Array.from(spellings, (name) => rows.match(name));
    const ids = new Set(
      candidates.flatMap((candidate) => (candidate.status === 'found' ? [candidate.row.id] : [])),
    );
    if (ids.size > 1) throw new BadRequestError('errors.importCategoryCollision');
    // An ambiguous spelling must not disappear behind a later exact one.
    const match = candidates.find((candidate) => candidate.status === 'ambiguous') ?? candidates[0];
    matches.set(key, match);
    if (match.status === 'found') targets.set(key, match.row.id);
    if (match.status === 'ambiguous') targets.set(key, null);
  }
  return { targets, match: (name: string) => matches.get(lowercase(name))! };
}

export async function previewImport(recipe: ImportedRecipe) {
  const refs = collectImportReferences(recipe);
  const units = new CaseInsensitiveIndex(await prisma.unit.findMany(), byAbbreviation);
  const categories = matchCategories(
    refs,
    new CaseInsensitiveIndex(await prisma.category.findMany(), byName),
  );
  const bottles = await prisma.bottle.findMany({ include: { category: true } });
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
    bottles: matchBottles(refs.bottles, bottles, categories.targets).map(({ ref, match }) => ({
      ref,
      ...previewMatch(match, (row) => existingRow(row, byName)),
    })),
    ingredients: matchReferences(refs.ingredients, byName, ingredients, byName),
    negativeQuantities: negativeQuantities(recipe),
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

/** Repeat the preview lookup inside the transaction, before creating any bottles. */
async function resolveBottles(
  db: Db,
  refs: ImportReferences['bottles'],
  resolutions: Resolutions | undefined,
  categories: Map<string, number>,
  targets: Map<string, number | null>,
) {
  const ids = new Map<string, number>();
  if (!refs.length) return ids;
  const choices = resolutions?.bottleOccurrences;
  const legacy = byLowercaseKey(resolutions?.bottles);
  if ((choices && legacy.size) || legacy.size !== Object.keys(resolutions?.bottles ?? {}).length)
    throw new BadRequestError('errors.importAmbiguousBottle');

  const rows = await db.bottle.findMany({
    select: { id: true, name: true, categoryId: true, category: { select: { name: true } } },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const createdByKey = new Map<string, { id: number; categoryId: number }>();
  for (const { ref, match, categoryId, uniqueName } of matchBottles(refs, rows, targets)) {
    const choice = choices ? choices[ref.key] : legacy.get(lowercase(ref.name));
    const explicit = choices?.[ref.key]?.explicit;
    if (
      categoryId === null ||
      (!choices && !uniqueName) ||
      (!explicit && match.status === 'ambiguous')
    )
      throw new BadRequestError('errors.importAmbiguousBottle');

    // Only an intentional skip may fall back on a category or drop a preference.
    if (choice?.action === 'skip') continue;
    const missing = () => unresolved([{ line: ref.line, kind: 'bottle', name: ref.name }]);
    if (choice?.action === 'reuse_created') {
      const previous = createdByKey.get(choice.createdKey);
      if (!previous) throw missing();
      if (previous.categoryId !== categoryId)
        throw new BadRequestError('errors.importBottleCategory');
      ids.set(ref.key, previous.id);
    } else if (choice?.action === 'use_existing' && choice.existingId) {
      const selected = byId.get(choice.existingId);
      if (!selected) throw missing();
      if (
        categoryId
          ? selected.categoryId !== categoryId
          : ref.categoryName &&
            caseInsensitiveKey(selected.category.name) !== caseInsensitiveKey(ref.categoryName)
      )
        throw new BadRequestError('errors.importBottleCategory');
      if (!explicit && (match.status !== 'found' || match.row.id !== selected.id))
        throw new BadRequestError('errors.importAmbiguousBottle');
      ids.set(ref.key, selected.id);
    } else if (choice?.action === 'create' && choice.data) {
      if (!explicit && match.status !== 'none')
        throw new BadRequestError('errors.importAmbiguousBottle');
      const { name, categoryName, capacityMl, remainingPercent, alcoholPercentage } = choice.data;
      const target = categories.get(lowercase(categoryName || ref.categoryName));
      if (!target) throw missing();
      if (ref.categoryName && categoryId !== target)
        throw new BadRequestError('errors.importBottleCategory');
      const created = await db.bottle.create({
        data: {
          name: name || ref.name,
          categoryId: target,
          capacityMl,
          remainingPercent,
          alcoholPercentage,
        },
      });
      ids.set(ref.key, created.id);
      createdByKey.set(ref.key, created);
    } else throw missing();
  }
  return ids;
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
async function resolveAll(db: Db, refs: ImportReferences, resolutions: Resolutions | undefined) {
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
  const { targets } = matchCategories(refs, categories);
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

  for (const [key, id] of category) targets.set(key, id);
  const bottle = await resolveBottles(db, refs.bottles, resolutions, category, targets);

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
function resolveSource(line: ImportedLine, index: number, ids: ResolvedIds): LineSource | null {
  const key = line.sourceType === 'BOTTLE' ? bottleKey(index) : lowercase(line.sourceName);
  const id = ids[SOURCE_KIND[line.sourceType]].get(key);
  if (id) return { sourceType: line.sourceType, [SOURCE_KEYS[line.sourceType]]: id };

  const categoryName = line.sourceType === 'BOTTLE' ? line.sourceDetail?.categoryName : undefined;
  const categoryId = categoryName ? ids.category.get(lowercase(categoryName)) : undefined;
  return categoryId ? { sourceType: 'CATEGORY', categoryId } : null;
}

// Preferred bottles only mean something on a CATEGORY line; a skipped one is dropped
function preferredBottleIds(
  line: ImportedLine,
  index: number,
  ids: ResolvedIds,
): number[] | undefined {
  if (line.sourceType !== 'CATEGORY') return undefined;
  const preferred = (line.preferredBottles ?? [])
    .map((_, position) => ids.bottle.get(bottleKey(index, position)))
    .filter((id): id is number => id !== undefined);
  if (new Set(preferred).size !== preferred.length)
    throw new BadRequestError('errors.importDuplicatePreference');
  return preferred;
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
    const source = resolveSource(line, index, ids);
    missing.push(...missingReferences(line, index, unitId, source));
    if (unitId && source) {
      recipeLines.push({
        ...source,
        quantity: line.quantity,
        unitId,
        preferredBottleIds: preferredBottleIds(line, index, ids),
      });
    }
  });
  if (missing.length > 0) throw unresolved(missing);
  return recipeLines;
}

// --- Confirmation ----------------------------------------------------------

/** Creates the entities the admin asked for, then the cocktail, in one transaction. */
export async function confirmImport(recipe: ImportedRecipe, resolutions: Resolutions | undefined) {
  refuseNegativeQuantities(recipe);
  const refs = collectImportReferences(recipe);
  return prisma.$transaction(async (tx) => {
    const ids = await resolveAll(tx, refs, resolutions);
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
