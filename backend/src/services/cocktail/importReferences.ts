import type { z } from 'zod';
import { BadRequestError } from '../../errors';
import { caseInsensitiveKey } from '../../utils/invisibleCharacters';
import type { StoredTranslations } from '../../utils/translations';
import type { CaseInsensitiveMatch } from '../../utils/uniqueness';
import { BottleRef, ImportRecipeV1 } from '../../validation/cocktailImport';

type ImportedRecipe = z.output<typeof ImportRecipeV1>['cocktail'];

export type ImportedLine = NonNullable<ImportedRecipe['ingredients']>[number];

/** Non-bottle resolutions are keyed by lowercased name (or unit abbreviation). */
export function lowercase(value: string): string {
  return value.toLowerCase();
}

// What the preview sends back as `ref` for each entity: the fields the wizard
// shows and proposes when the admin chooses to create the entity.

export interface UnitRef {
  name?: string;
  abbreviation: string;
  conversionFactorToMl?: number | null;
  nameTranslations: StoredTranslations | null;
}

export interface CategoryRef {
  name: string;
  type: string;
  desiredStock: number;
  nameTranslations?: StoredTranslations | null;
}

/** Positions in the parsed file, never the optional position field or a database id. */
export function bottleKey(line: number, preferredIndex?: number): string {
  return preferredIndex === undefined ? String(line) : `${line}/${preferredIndex}`;
}

export interface IngredientRef {
  name: string;
  icon: string | null;
  nameTranslations: StoredTranslations | null;
}

/** Version 1 has no bottle identifiers. Keep every occurrence, even within a category. */
export interface ImportReferences {
  units: Map<string, UnitRef>;
  categories: Map<string, CategoryRef>;
  // The wizard has one choice per lowercased category, but older stocks may
  // contain separate rows for several spellings of that key.
  categorySpellings: Map<string, Set<string>>;
  bottles: z.output<typeof BottleRef>[];
  ingredients: Map<string, IngredientRef>;
}

function rememberCategory(refs: ImportReferences, key: string, spelling: string): void {
  const spellings = refs.categorySpellings.get(key);
  if (spellings) spellings.add(spelling);
  else refs.categorySpellings.set(key, new Set([spelling]));
}

// A category named by a bottle; a category line of the recipe describes it better
function addBottleCategory(
  refs: ImportReferences,
  name: string,
  type: string,
  nameTranslations?: StoredTranslations | null,
): void {
  const key = lowercase(name);
  rememberCategory(refs, key, name);
  if (refs.categories.has(key)) return;
  refs.categories.set(key, {
    name,
    type,
    desiredStock: 1,
    ...(nameTranslations !== undefined && { nameTranslations }),
  });
}

function addSource(refs: ImportReferences, line: ImportedLine, index: number): void {
  const key = lowercase(line.sourceName);
  const detail = line.sourceDetail;
  if (line.sourceType === 'BOTTLE') {
    refs.bottles.push({
      key: bottleKey(index),
      line: index,
      name: line.sourceName,
      categoryName: detail?.categoryName || '',
      categoryType: detail?.categoryType || 'SPIRIT',
    });
    if (detail?.categoryName) {
      addBottleCategory(
        refs,
        detail.categoryName,
        detail.categoryType || 'SPIRIT',
        detail.categoryNameTranslations || null,
      );
    }
  } else if (line.sourceType === 'CATEGORY') {
    rememberCategory(refs, key, line.sourceName);
    refs.categories.set(key, {
      name: line.sourceName,
      type: detail?.type || 'SPIRIT',
      desiredStock: detail?.desiredStock ?? 1,
      nameTranslations: detail?.nameTranslations || null,
    });
  } else {
    refs.ingredients.set(key, {
      name: line.sourceName,
      icon: detail?.icon || null,
      nameTranslations: detail?.nameTranslations || null,
    });
  }
}

// Only a CATEGORY line uses its preferred bottles: the others are not offered for creation
function addPreferredBottles(refs: ImportReferences, line: ImportedLine, index: number): void {
  if (line.sourceType !== 'CATEGORY') return;
  for (const [preferredIndex, bottle] of (line.preferredBottles ?? []).entries()) {
    // Older v1 files omit the category here. A preference must still belong to its line.
    if (
      bottle.categoryName &&
      caseInsensitiveKey(bottle.categoryName) !== caseInsensitiveKey(line.sourceName)
    ) {
      throw new BadRequestError('errors.importBottleCategory');
    }
    if (bottle.categoryName)
      rememberCategory(refs, lowercase(line.sourceName), bottle.categoryName);
    refs.bottles.push({
      key: bottleKey(index, preferredIndex),
      line: index,
      preferredIndex,
      name: bottle.name,
      categoryName: line.sourceName,
      categoryType: line.sourceDetail?.type || 'SPIRIT',
    });
  }
}

/** Lists the units, categories, bottles and ingredients the recipe lines name. */
export function collectImportReferences(recipe: ImportedRecipe): ImportReferences {
  const refs: ImportReferences = {
    units: new Map(),
    categories: new Map(),
    categorySpellings: new Map(),
    bottles: [],
    ingredients: new Map(),
  };
  for (const [index, line] of (recipe.ingredients ?? []).entries()) {
    if (line.unit) {
      refs.units.set(lowercase(line.unit.abbreviation), {
        ...line.unit,
        nameTranslations: line.unit.nameTranslations || null,
      });
    }
    addSource(refs, line, index);
    addPreferredBottles(refs, line, index);
  }
  return refs;
}

function groupByName<T extends { name: string }>(values: T[]) {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const key = caseInsensitiveKey(value.name);
    const group = groups.get(key);
    if (group) group.push(value);
    else groups.set(key, [value]);
  }
  return groups;
}

/**
 * An exact spelling cannot break a tie between bottles. Even with a single local
 * candidate, v1 cannot say whether repeated references used one stock or several.
 */
export function matchBottles<
  Row extends { name: string; categoryId: number; category: { name: string } },
>(refs: ImportReferences['bottles'], rows: Row[], categories: Map<string, number | null>) {
  const references = groupByName(refs);
  const bottles = groupByName(rows);
  return refs.map((ref) => {
    const name = caseInsensitiveKey(ref.name);
    // At confirmation an imported category can point to a differently named local one.
    const categoryId = categories.get(lowercase(ref.categoryName));
    const category = caseInsensitiveKey(ref.categoryName);
    const sameCategory = (other: string, id?: number | null) =>
      categoryId && id ? categoryId === id : !category || caseInsensitiveKey(other) === category;
    const candidates = (bottles.get(name) ?? []).filter((row) =>
      sameCategory(row.category.name, row.categoryId),
    );
    const occurrences = references.get(name)!;
    const repeated = occurrences.some(
      (other) =>
        other !== ref &&
        (!other.categoryName ||
          sameCategory(other.categoryName, categories.get(lowercase(other.categoryName)))),
    );
    let match: CaseInsensitiveMatch<Row>;
    if (categoryId === null || repeated || candidates.length > 1)
      match = { status: 'ambiguous', rows: candidates };
    else if (candidates.length === 1) match = { status: 'found', row: candidates[0] };
    else match = { status: 'none' };
    return { ref, match, categoryId, uniqueName: occurrences.length === 1 };
  });
}
