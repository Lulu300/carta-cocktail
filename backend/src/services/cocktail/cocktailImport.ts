import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError } from '../../errors';
import { ImportRecipeV1, ImportResolutions } from '../../validation/cocktailImport';
import { importedCategoryTypePath } from '../../validation/categories';
import type { ValidationIssue } from '../../validation/validate';
import { SOURCE_KEYS, SourceType } from '../../validation/cocktails';
import { categoryTypeNameFor, createMissingCategoryType } from '../categoryTypeService';
import { importedTranslations } from '../importedTranslations';
import { parseNameTranslations } from '../../utils/translations';
import { CaseInsensitiveIndex, CaseInsensitiveMatch, previewMatch } from '../../utils/uniqueness';
import { nameToStore } from '../../utils/storedNames';
import { defaultMenuDisplay } from '../../utils/unitMenuDisplay';
import { caseInsensitiveKey, composeName } from '../../utils/invisibleCharacters';
import { createCocktailIn, IngredientLineValue } from './cocktailService';
import {
  bottleKey,
  collectImportReferences,
  ImportReferences,
  ImportedLine,
  ingredientKey,
  isKeptApart,
  lowercase,
  matchBottles,
  Mention,
  spellingsOf,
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

/**
 * Detail of an `errors.importPreferenceConflict` 400: a preferred bottle the file puts outside the
 * category of its line, without an explicit choice. Both indexes are those of the file.
 */
export interface UnsettledPreference {
  line: number;
  preferredIndex: number;
  name: string;
}

/** Bottle ids by occurrence, other ids by key (`ingredientKey`, else the lowercased name or abbreviation). */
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
 * equal ignoring case, never an ambiguity (`matchFirst`). When the file itself names `Lime` and
 * `lime`, only the exact row is proposed: another one would silently make them one ingredient (C-88).
 */
function exactOrFirst<Row extends IngredientRow>(
  refs: ImportReferences,
  rows: Row[],
): RowMatcher<Row> {
  const index = new CaseInsensitiveIndex(rows, byName);
  const stored = ingredientsByStoredName(rows);
  return {
    match: (name) => {
      if (!isKeptApart(refs, name)) return index.matchFirst(name);
      const row = stored.get(composeName(name));
      return row ? { status: 'found', row } : { status: 'none' };
    },
  };
}

const byName = (row: { name: string }) => row.name;
const byAbbreviation = (row: { abbreviation: string }) => row.abbreviation;

/** The names or abbreviations a refusal gives, and the lines of the file that hold them, from 1. */
function collisionDetails(mentions: Mention[]) {
  const lines = [...new Set(mentions.map(({ line }) => line + 1))];
  return { names: spellingsOf(mentions).join(', '), lines: lines.join(', ') };
}

const categoryCollision = () => new BadRequestError('errors.importCategoryCollision');
const unitCollision = (mentions: Mention[]) =>
  new BadRequestError('errors.importUnitCollision', collisionDetails(mentions));

/** Before C-07, Rum and RUM could coexist. Check every source spelling before
 * accepting one resolution for the whole key. Null means a choice is required. */
function matchSpellings<Row extends { id: number }>(
  mentionsByKey: Map<string, Mention[]>,
  rows: RowMatcher<Row>,
  collision: (mentions: Mention[]) => BadRequestError,
) {
  const targets = new Map<string, number | null>();
  const matches = new Map<string, CaseInsensitiveMatch<Row>>();
  for (const [key, mentions] of mentionsByKey) {
    const candidates = spellingsOf(mentions).map((name) => rows.match(name));
    const ids = new Set(
      candidates.flatMap((candidate) => (candidate.status === 'found' ? [candidate.row.id] : [])),
    );
    if (ids.size > 1) throw collision(mentions);
    // An ambiguous spelling must not disappear behind a later exact one.
    const match = candidates.find((candidate) => candidate.status === 'ambiguous') ?? candidates[0];
    matches.set(key, match);
    if (match.status === 'found') targets.set(key, match.row.id);
    if (match.status === 'ambiguous') targets.set(key, null);
  }
  return { targets, match: (name: string) => matches.get(lowercase(name))! };
}

function matchCategories<Row extends { id: number }>(
  refs: ImportReferences,
  rows: RowMatcher<Row>,
) {
  return matchSpellings(refs.categoryMentions, rows, categoryCollision);
}

/**
 * `CL` and `Cl` share one unit, as the routes refuse a second one. With different conversion
 * factors that would change the quantities of a line, so the file is refused instead (C-88).
 */
function matchUnits<Row extends { id: number }>(refs: ImportReferences, rows: RowMatcher<Row>) {
  for (const mentions of refs.unitMentions.values()) {
    const factors = new Set(mentions.map(({ details }) => details.conversionFactorToMl ?? null));
    if (spellingsOf(mentions).length > 1 && factors.size > 1) throw unitCollision(mentions);
  }
  return matchSpellings(refs.unitMentions, rows, unitCollision);
}

/**
 * A merged unit takes the conversion of the stock while the quantities stay as they are, which
 * changes the doses of lines the admin may not know are concerned: the preview says so (C-88).
 */
function markStockConversions(
  refs: ImportReferences,
  units: RowMatcher<{ conversionFactorToMl: number | null }>,
): void {
  for (const ref of refs.units.values()) {
    const match = units.match(ref.abbreviation);
    if (!ref.merged || match.status !== 'found') continue;
    const inFile = ref.conversionFactorToMl ?? null;
    const inStock = match.row.conversionFactorToMl;
    if (inFile !== inStock) ref.merged.stockConversion = { inFile, inStock };
  }
}

export async function previewImport(recipe: ImportedRecipe) {
  const refs = collectImportReferences(recipe);
  const units = matchUnits(
    refs,
    new CaseInsensitiveIndex(await prisma.unit.findMany(), byAbbreviation),
  );
  markStockConversions(refs, units);
  const categories = matchCategories(
    refs,
    new CaseInsensitiveIndex(await prisma.category.findMany(), byName),
  );
  const bottles = await prisma.bottle.findMany({ include: { category: true } });
  const ingredients = exactOrFirst(refs, await prisma.ingredient.findMany());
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

/** What a choice does: data sent with an existing row or a skip is ignored. */
function effectOf({ action, existingId, data }: Resolution<unknown>) {
  if (action === 'create') return { action, data };
  return action === 'use_existing' ? { action, existingId } : { action };
}

/**
 * The choices of units or categories. Those that differ only by case share one: a request that
 * gives several, under each spelling, must repeat the same, or one would silently win (C-88).
 */
function sharedChoices<Data>(
  refs: Map<string, { merged?: object }>,
  resolutions: Record<string, Resolution<Data>> | undefined,
): Map<string, Resolution<Data>> {
  for (const [key, { merged }] of refs) {
    if (!merged) continue;
    const sent = Object.entries(resolutions ?? {}).filter(([name]) => lowercase(name) === key);
    const effects = sent.map(([, choice]) => effectOf(choice));
    if (effects.some((effect) => !isDeepStrictEqual(effect, effects[0]))) {
      const names = sent.map(([name]) => name).join(', ');
      throw new BadRequestError('errors.importConflictingChoices', { names });
    }
  }
  return byLowercaseKey(resolutions);
}

/**
 * The choice of each ingredient. Those the file names in several ways that differ only by case need
 * one each, under their exact name: a client that lowercases every key sends a single one, which
 * would put the same ingredient on all their lines (C-88).
 */
function ingredientChoices(refs: ImportReferences, resolutions: Resolutions['ingredients']) {
  const choices = byLowercaseKey(resolutions);
  const byExactName = new Map(Object.entries(resolutions ?? {}));
  for (const [key, names] of refs.ingredientSpellings) {
    if (names.length === 1 || !choices.has(key)) continue;
    if (!names.every((name) => byExactName.has(name)))
      throw new BadRequestError('errors.importIngredientSpellings', { names: names.join(', ') });
    choices.delete(key);
    for (const name of names) choices.set(name, byExactName.get(name)!);
  }
  return choices;
}

/**
 * Applies the admin's choice to every entity the recipe refers to and returns the ids
 * found or created. A skipped entity, or one without a usable choice, is left out:
 * the recipe lines that need it are refused or fall back later (`toRecipeLine`).
 */
async function resolveEntities<Ref, Data>(
  refs: Map<string, Ref>,
  choices: ReadonlyMap<string, Resolution<Data>>,
  create: (data: Data, ref: Ref, key: string) => Promise<number>,
): Promise<Map<string, number>> {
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

// --- Bottle choices --------------------------------------------------------

type BottleChoice = NonNullable<Resolutions['bottleOccurrences']>[string];
type NewBottleData = NonNullable<NonNullable<Resolutions['bottles']>[string]['data']>;

interface BottleRow {
  id: number;
  name: string;
  categoryId: number;
  category: { name: string };
}

type BottleEntry = ReturnType<typeof matchBottles<BottleRow>>[number];

/** What an accepted choice is checked against: the stock and what this import already wrote. */
interface BottleContext {
  bottles: ReadonlyMap<number, BottleRow>;
  /** Resolved categories, by lowercased name of the file. */
  categories: ReadonlyMap<string, number>;
  /** Bottles this import created for earlier occurrences, by occurrence key. */
  created: ReadonlyMap<string, { id: number; categoryId: number }>;
}

/** What an accepted choice does. Only `create` writes to the stock. */
type BottleAction =
  | { type: 'skip' }
  | { type: 'use'; id: number }
  | { type: 'create'; data: Prisma.BottleUncheckedCreateInput };

const ambiguousBottle = () => new BadRequestError('errors.importAmbiguousBottle');
const wrongBottleCategory = () => new BadRequestError('errors.importBottleCategory');
const missingBottle = ({ ref }: BottleEntry) =>
  unresolved([{ line: ref.line, kind: 'bottle', name: ref.name }]);

/**
 * Finds the choice sent for an occurrence: by its preview key or, from older clients, by bottle
 * name. A name cannot tell two occurrences apart, so it only serves a bottle named once.
 */
function bottleChoiceReader(resolutions: Resolutions | undefined) {
  const byOccurrence = resolutions?.bottleOccurrences;
  const byName = byLowercaseKey(resolutions?.bottles);
  const mergedNames = byName.size !== Object.keys(resolutions?.bottles ?? {}).length;
  if ((byOccurrence && byName.size > 0) || mergedNames) throw ambiguousBottle();
  return ({ ref, uniqueName }: BottleEntry): BottleChoice | undefined => {
    if (byOccurrence) return byOccurrence[ref.key];
    if (!uniqueName) throw ambiguousBottle();
    return byName.get(lowercase(ref.name));
  };
}

/**
 * A preference the file puts outside the category of its line is never dropped nor replaced on its
 * own (C-86). Only two choices settle it, sent by hand for this very occurrence: a skip, or an
 * existing bottle, whose category `checkExistingBottle` verifies. All the others are listed.
 */
function refuseUnsettledPreferences(
  refs: ImportReferences['bottles'],
  resolutions: Resolutions | undefined,
): void {
  const isSettled = (key: string) => {
    const choice = resolutions?.bottleOccurrences?.[key];
    if (!choice?.explicit) return false;
    return choice.action === 'skip' || (choice.action === 'use_existing' && !!choice.existingId);
  };
  const unsettled = refs.flatMap(
    ({ key, line, preferredIndex, name, conflictingCategoryName }): UnsettledPreference[] =>
      conflictingCategoryName === undefined || preferredIndex === undefined || isSettled(key)
        ? []
        : [{ line, preferredIndex, name }],
  );
  if (unsettled.length > 0) throw new BadRequestError('errors.importPreferenceConflict', unsettled);
}

/** Another occurrence reuses the bottle this import created earlier, in the same category. */
function checkReusedCreation(
  entry: BottleEntry,
  createdKey: string,
  { created }: BottleContext,
): BottleAction {
  const previous = created.get(createdKey);
  if (!previous) throw missingBottle(entry);
  if (previous.categoryId !== entry.categoryId) throw wrongBottleCategory();
  return { type: 'use', id: previous.id };
}

/** Without a resolved category, the names are compared. A file without category accepts any. */
function isInReferenceCategory({ ref, categoryId }: BottleEntry, bottle: BottleRow): boolean {
  if (categoryId) return bottle.categoryId === categoryId;
  return (
    !ref.categoryName ||
    caseInsensitiveKey(bottle.category.name) === caseInsensitiveKey(ref.categoryName)
  );
}

/** A choice the admin did not make by hand must still be the one the current stock suggests. */
function checkExistingBottle(
  entry: BottleEntry,
  existingId: number,
  explicit: boolean,
  { bottles }: BottleContext,
): BottleAction {
  const selected = bottles.get(existingId);
  if (!selected) throw missingBottle(entry);
  if (!isInReferenceCategory(entry, selected)) throw wrongBottleCategory();
  const isSuggested = entry.match.status === 'found' && entry.match.row.id === selected.id;
  if (!explicit && !isSuggested) throw ambiguousBottle();
  return { type: 'use', id: selected.id };
}

function checkNewBottle(
  entry: BottleEntry,
  data: NewBottleData,
  explicit: boolean,
  { categories }: BottleContext,
): BottleAction {
  const { ref, match, categoryId } = entry;
  if (!explicit && match.status !== 'none') throw ambiguousBottle();
  const target = categories.get(lowercase(data.categoryName || ref.categoryName));
  if (!target) throw missingBottle(entry);
  if (ref.categoryName && categoryId !== target) throw wrongBottleCategory();
  const { name, capacityMl, remainingPercent, alcoholPercentage } = data;
  return {
    type: 'create',
    data: {
      name: name || ref.name,
      categoryId: target,
      capacityMl,
      remainingPercent,
      alcoholPercentage,
    },
  };
}

/** Accepts the choice made for one occurrence, or throws. Reads and writes nothing. */
function checkBottleChoice(
  entry: BottleEntry,
  choice: BottleChoice | undefined,
  context: BottleContext,
): BottleAction {
  const explicit = choice?.explicit === true;
  // Even an explicit choice or a skip needs a category the file and the admin leave no doubt about
  const isUnclear = entry.categoryId === null || (!explicit && entry.match.status === 'ambiguous');
  if (isUnclear) throw ambiguousBottle();
  switch (choice?.action) {
    // Only an intentional skip may fall back on a category or drop a preference
    case 'skip':
      return { type: 'skip' };
    case 'reuse_created':
      return checkReusedCreation(entry, choice.createdKey, context);
    case 'use_existing':
      if (choice.existingId)
        return checkExistingBottle(entry, choice.existingId, explicit, context);
      break;
    case 'create':
      if (choice.data) return checkNewBottle(entry, choice.data, explicit, context);
      break;
  }
  throw missingBottle(entry);
}

/**
 * Repeats the preview lookup inside the transaction, then checks and applies the choices one
 * occurrence at a time. The order matters: a later line may reuse a bottle created here, and
 * the first line at fault, refused by a check or by the database, gives the error.
 */
async function resolveBottles(
  db: Db,
  refs: ImportReferences['bottles'],
  resolutions: Resolutions | undefined,
  categories: Map<string, number>,
  targets: Map<string, number | null>,
) {
  const ids = new Map<string, number>();
  if (!refs.length) return ids;
  const choiceFor = bottleChoiceReader(resolutions);
  const rows = await db.bottle.findMany({
    select: { id: true, name: true, categoryId: true, category: { select: { name: true } } },
  });
  const created = new Map<string, { id: number; categoryId: number }>();
  const context = { bottles: new Map(rows.map((row) => [row.id, row])), categories, created };
  for (const entry of matchBottles(refs, rows, targets)) {
    const action = checkBottleChoice(entry, choiceFor(entry), context);
    if (action.type === 'use') ids.set(entry.ref.key, action.id);
    if (action.type === 'create') {
      const bottle = await db.bottle.create({ data: action.data });
      created.set(entry.ref.key, bottle);
      ids.set(entry.ref.key, bottle.id);
    }
  }
  return ids;
}

// --- All entities ----------------------------------------------------------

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
function ingredientsByStoredName<Row extends IngredientRow>(rows: Row[]) {
  const byName = new Map<string, Row>();
  const add = (row: Row) => {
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
  // Read first: a choice missing or contradicted refuses the request before any write
  refuseUnsettledPreferences(refs.bottles, resolutions);
  const chosenIngredients = ingredientChoices(refs, resolutions?.ingredients);
  const chosenUnits = sharedChoices(refs.units, resolutions?.units);
  const chosenCategories = sharedChoices(refs.categories, resolutions?.categories);
  const units = new CaseInsensitiveIndex(await db.unit.findMany(), byAbbreviation);
  // Refuses the units that cannot share one row, before any write
  matchUnits(refs, units);
  const unit = await resolveEntities(refs.units, chosenUnits, async (data, ref, key) => {
    const abbreviation = data.abbreviation || ref.abbreviation || key;
    // Checked before each lookup, so the request is refused or not whatever the database holds
    const nameTranslations = importedTranslations(
      data.nameTranslations,
      [ref.nameTranslations],
      'units',
      key,
    );
    const row = await units.findOrCreate(abbreviation, 'errors.ambiguousUnitAbbreviation', () =>
      db.unit.create({
        data: {
          // A hand-made file may give no unit name: the abbreviation names it then
          name: nameToStore(data.name || ref.name || abbreviation),
          abbreviation: nameToStore(abbreviation),
          conversionFactorToMl: data.conversionFactorToMl ?? null,
          nameTranslations,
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
    chosenCategories,
    async (data, ref, key) => {
      const name = data.name || ref.name || key;
      // The schema defaults the type to SPIRIT. The wizard keys resolutions by lowercased name, like `key`.
      // Checked before the lookup, so the request is refused or not whatever the database holds
      const typeName = await categoryTypeNameFor(db, data.type, importedCategoryTypePath(key));
      const nameTranslations = importedTranslations(
        data.nameTranslations,
        [ref.nameTranslations],
        'categories',
        key,
      );
      const row = await categories.findOrCreate(name, 'errors.ambiguousCategoryName', async () => {
        await createMissingCategoryType(db, typeName);
        return db.category.create({
          data: {
            name: nameToStore(name),
            type: typeName,
            desiredStock: data.desiredStock,
            minimumPercent: data.minimumPercent,
            nameTranslations,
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
    chosenIngredients,
    async (data, ref, key) => {
      const name = nameToStore(data.name || ref.name || key);
      const nameTranslations = importedTranslations(
        data.nameTranslations,
        [ref.nameTranslations],
        'ingredients',
        key,
      );
      const existing = ingredients.get(name);
      if (existing) return existing.id;
      const created = await db.ingredient.create({
        data: {
          name,
          icon: data.icon ?? null,
          nameTranslations,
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

function sourceKey(line: ImportedLine, index: number, refs: ImportReferences): string {
  switch (line.sourceType) {
    case 'BOTTLE':
      return bottleKey(index);
    case 'CATEGORY':
      return lowercase(line.sourceName);
    case 'INGREDIENT':
      return ingredientKey(refs, line.sourceName);
  }
}

/**
 * The source of an imported line. A skipped bottle falls back on its category
 * (any bottle of the category will do) when the category is resolved.
 */
function resolveSource(
  line: ImportedLine,
  index: number,
  ids: ResolvedIds,
  refs: ImportReferences,
): LineSource | null {
  const id = ids[SOURCE_KIND[line.sourceType]].get(sourceKey(line, index, refs));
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
function toRecipeLines(
  lines: ImportedLine[],
  ids: ResolvedIds,
  refs: ImportReferences,
): IngredientLineValue[] {
  const missing: UnresolvedReference[] = [];
  const recipeLines: IngredientLineValue[] = [];
  lines.forEach((line, index) => {
    const unitId = line.unit ? ids.unit.get(lowercase(line.unit.abbreviation)) : undefined;
    const source = resolveSource(line, index, ids, refs);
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
      ingredients: toRecipeLines(recipe.ingredients ?? [], ids, refs),
      instructions: (recipe.instructions ?? []).map((step) => step.text),
    });
  });
}
