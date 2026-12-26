import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import { caseInsensitiveKey } from '../../utils/invisibleCharacters';
import type { StoredTranslations } from '../../utils/translations';
import type { CaseInsensitiveMatch } from '../../utils/uniqueness';
import {
  BottleRef,
  ImportRecipeV1,
  MergedSpellings,
  type MergedUnitSpellings,
} from '../../validation/cocktailImport';

type ImportedRecipe = z.output<typeof ImportRecipeV1>['cocktail'];

export type ImportedLine = NonNullable<ImportedRecipe['ingredients']>[number];

/**
 * Non-bottle resolutions are keyed by lowercased name (or unit abbreviation), except ingredients
 * the file names in several ways that differ only by case (`ingredientKey`).
 */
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
  merged?: MergedUnitSpellings;
}

export interface CategoryRef {
  name: string;
  type: string;
  desiredStock: number;
  nameTranslations?: StoredTranslations | null;
  merged?: z.output<typeof MergedSpellings>;
}

/** Positions in the parsed file, never the optional position field or a database id. */
export function bottleKey(line: number, preferredIndex?: number): string {
  return preferredIndex === undefined ? String(line) : `${line}/${preferredIndex}`;
}

export interface IngredientRef {
  /** Only for an ingredient kept apart from another spelling: the key of its choice. */
  key?: string;
  name: string;
  icon: string | null;
  nameTranslations: StoredTranslations | null;
}

type MergedField = z.output<typeof MergedSpellings>['differingFields'][number];

/** A line that names a unit or a category, with only the details it gives. */
export interface Mention {
  spelling: string;
  line: number;
  details: Partial<Record<MergedField | 'conversionFactorToMl', unknown>>;
}

/** Version 1 has no bottle identifiers. Keep every occurrence, even within a category. */
export interface ImportReferences {
  units: Map<string, UnitRef>;
  categories: Map<string, CategoryRef>;
  // One choice per lowercased unit or category: no two of them may differ only by case (C-07).
  // Older stocks may still hold a row for several spellings of a key.
  unitMentions: Map<string, Mention[]>;
  categoryMentions: Map<string, Mention[]>;
  bottles: z.output<typeof BottleRef>[];
  ingredients: Map<string, IngredientRef>;
  /** The names of the file by lowercased name. Several of them are distinct ingredients (C-19). */
  ingredientSpellings: Map<string, string[]>;
}

function addMention(mentions: Map<string, Mention[]>, key: string, mention: Mention): void {
  const sameKey = mentions.get(key);
  if (sameKey) sameKey.push(mention);
  else mentions.set(key, [mention]);
}

export function spellingsOf(mentions: Mention[]): string[] {
  return [...new Set(mentions.map(({ spelling }) => spelling))];
}

/** Absent and empty translations say the same, but a line without the field says nothing. */
function statedTranslations(translations: StoredTranslations | null | undefined) {
  if (!translations) return translations;
  return Object.keys(translations).length > 0 ? translations : null;
}

/**
 * What the single reference kept for several spellings leaves out. Undefined for one spelling: the
 * category of a preferred bottle may also differ from its line by Unicode form, which is not a case.
 */
function mergedSpellings(key: string, mentions: Mention[], ref: UnitRef | CategoryRef) {
  const spellings = spellingsOf(mentions).filter((spelling) => lowercase(spelling) === key);
  if (spellings.length === 1) return undefined;
  const kept: Mention['details'] = {
    ...ref,
    nameTranslations: statedTranslations(ref.nameTranslations),
  };
  const isLost = (field: MergedField) =>
    mentions.some(({ details }) => {
      const stated = details[field];
      return stated !== undefined && !isDeepStrictEqual(stated, kept[field]);
    });
  return {
    spellings,
    differingFields: MergedSpellings.shape.differingFields.element.options.filter(isLost),
  };
}

function markMerged(refs: Map<string, UnitRef | CategoryRef>, mentions: Map<string, Mention[]>) {
  for (const [key, ref] of refs) {
    const merged = mergedSpellings(key, mentions.get(key)!, ref);
    if (merged) ref.merged = merged;
  }
}

/** Whether the file also names this ingredient in another case: each spelling has its own choice. */
export function isKeptApart(refs: ImportReferences, name: string): boolean {
  return refs.ingredientSpellings.get(lowercase(name))!.length > 1;
}

/** Key of an ingredient's choice: its exact name when another one differs only by case. */
export function ingredientKey(refs: ImportReferences, name: string): string {
  return isKeptApart(refs, name) ? name : lowercase(name);
}

function collectIngredientSpellings(lines: ImportedLine[]): Map<string, string[]> {
  const spellings = new Map<string, string[]>();
  for (const { sourceType, sourceName } of lines) {
    if (sourceType !== 'INGREDIENT') continue;
    const key = lowercase(sourceName);
    const names = spellings.get(key) ?? [];
    if (!names.includes(sourceName)) spellings.set(key, [...names, sourceName]);
  }
  return spellings;
}

type CategoryDetails = Pick<
  NonNullable<ImportedLine['sourceDetail']>,
  'type' | 'desiredStock' | 'nameTranslations'
>;

/** A bottle uses its own line's category details even if another line wins the shared choice. */
function collectLineCategory(
  refs: ImportReferences,
  index: number,
  source: 'BOTTLE' | 'CATEGORY',
  name: string,
  details: CategoryDetails,
) {
  const { type, desiredStock, nameTranslations } = details;
  const category = { categoryName: name, categoryType: type || 'SPIRIT' };
  // A v1 bottle can omit its category.
  if (!name) return category;

  const key = lowercase(name);
  addMention(refs.categoryMentions, key, {
    spelling: name,
    line: index,
    details: {
      ...details,
      type: type || undefined,
      nameTranslations: statedTranslations(nameTranslations),
    },
  });
  // Keep the first bottle's category as a fallback. The last category line takes precedence.
  if (source === 'CATEGORY' || !refs.categories.has(key)) {
    refs.categories.set(key, {
      name,
      type: category.categoryType,
      desiredStock: desiredStock ?? 1,
      nameTranslations: nameTranslations ?? null,
    });
  }
  return category;
}

function addBottle(refs: ImportReferences, line: ImportedLine, index: number): void {
  const { categoryName = '', categoryType, categoryNameTranslations } = line.sourceDetail ?? {};
  const category = collectLineCategory(refs, index, 'BOTTLE', categoryName, {
    type: categoryType,
    nameTranslations: categoryNameTranslations,
  });
  refs.bottles.push({
    key: bottleKey(index),
    line: index,
    name: line.sourceName,
    ...category,
  });
}

function addCategoryLine(refs: ImportReferences, line: ImportedLine, index: number): void {
  const { type, desiredStock, nameTranslations } = line.sourceDetail ?? {};
  const category = collectLineCategory(refs, index, 'CATEGORY', line.sourceName, {
    type,
    desiredStock,
    nameTranslations,
  });
  for (const [preferredIndex, bottle] of (line.preferredBottles ?? []).entries()) {
    const ref: z.output<typeof BottleRef> = {
      key: bottleKey(index, preferredIndex),
      line: index,
      preferredIndex,
      name: bottle.name,
      ...category,
    };
    // Older v1 files omit this category. A moved bottle needs an explicit choice (C-86).
    if (bottle.categoryName) {
      if (caseInsensitiveKey(bottle.categoryName) === caseInsensitiveKey(line.sourceName)) {
        addMention(refs.categoryMentions, lowercase(line.sourceName), {
          spelling: bottle.categoryName,
          line: index,
          details: {},
        });
      } else {
        ref.conflictingCategoryName = bottle.categoryName;
      }
    }
    refs.bottles.push(ref);
  }
}

function addIngredient(refs: ImportReferences, line: ImportedLine): void {
  const { sourceName: name, sourceDetail: detail = {} } = line;
  const key = ingredientKey(refs, name);
  refs.ingredients.set(key, {
    ...(isKeptApart(refs, name) && { key }),
    name,
    icon: detail.icon || null,
    nameTranslations: detail.nameTranslations ?? null,
  });
}

/** Lists the units, categories, bottles and ingredients the recipe lines name. */
export function collectImportReferences(recipe: ImportedRecipe): ImportReferences {
  const lines = recipe.ingredients ?? [];
  const refs: ImportReferences = {
    units: new Map(),
    categories: new Map(),
    unitMentions: new Map(),
    categoryMentions: new Map(),
    bottles: [],
    ingredients: new Map(),
    ingredientSpellings: collectIngredientSpellings(lines),
  };
  for (const [index, line] of lines.entries()) {
    if (line.unit) {
      const key = lowercase(line.unit.abbreviation);
      const { abbreviation, name, conversionFactorToMl, nameTranslations } = line.unit;
      addMention(refs.unitMentions, key, {
        spelling: abbreviation,
        line: index,
        details: {
          name,
          conversionFactorToMl,
          nameTranslations: statedTranslations(nameTranslations),
        },
      });
      refs.units.set(key, {
        ...line.unit,
        nameTranslations: line.unit.nameTranslations || null,
      });
    }
    if (line.sourceType === 'BOTTLE') addBottle(refs, line, index);
    else if (line.sourceType === 'CATEGORY') addCategoryLine(refs, line, index);
    else addIngredient(refs, line);
  }
  markMerged(refs.units, refs.unitMentions);
  markMerged(refs.categories, refs.categoryMentions);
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

/** The category the file gives the bottle, which may contradict the line that prefers it. */
function statedCategory(ref: ImportReferences['bottles'][number]): string {
  return ref.conflictingCategoryName ?? ref.categoryName;
}

/**
 * An exact spelling cannot break a tie between bottles. Even with a single local
 * candidate, v1 cannot say whether repeated references used one stock or several.
 * A preference that contradicts its line matches nothing on its own: its namesakes in the
 * category of the line are only candidates.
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
    const repeated = occurrences.some((other) => {
      const stated = statedCategory(other);
      return other !== ref && (!stated || sameCategory(stated, categories.get(lowercase(stated))));
    });
    const isConflicting = ref.conflictingCategoryName !== undefined;
    let match: CaseInsensitiveMatch<Row>;
    if (isConflicting || categoryId === null || repeated || candidates.length > 1)
      match = { status: 'ambiguous', rows: candidates };
    else if (candidates.length === 1) match = { status: 'found', row: candidates[0] };
    else match = { status: 'none' };
    return { ref, match, categoryId, uniqueName: occurrences.length === 1 };
  });
}
