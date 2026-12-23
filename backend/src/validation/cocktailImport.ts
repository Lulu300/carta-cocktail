import { z } from 'zod';
import {
  Id,
  importMatch,
  ImportTranslations,
  Percent,
  RequiredText,
  StoredTranslations,
  Timestamp,
} from './common';
import { AlcoholPercentage, Bottle, CapacityMl } from './bottles';
import { Category, CategoryTypeName, DesiredStock } from './categories';
import { SourceType, Tags } from './cocktails';
import { Ingredient } from './ingredients';
import { ConversionFactorToMl, Unit } from './units';

// Format written by GET /cocktails/:id/export (version 1). Only the fields the
// import reads are listed; the others are dropped.

const ImportUnit = z.object({
  name: z.string().optional(),
  abbreviation: RequiredText,
  conversionFactorToMl: ConversionFactorToMl.optional(),
  nameTranslations: ImportTranslations.optional(),
});

const ImportSourceDetail = z.object({
  // BOTTLE source: the bottle's category
  categoryName: z.string().optional(),
  categoryType: z.string().optional(),
  categoryNameTranslations: ImportTranslations.optional(),
  // CATEGORY source
  type: z.string().optional(),
  desiredStock: DesiredStock.optional(),
  // CATEGORY and INGREDIENT sources
  nameTranslations: ImportTranslations.optional(),
  // INGREDIENT source
  icon: z.string().nullish(),
});

const ImportIngredientLine = z.object({
  sourceType: SourceType,
  sourceName: RequiredText,
  sourceDetail: ImportSourceDetail.optional(),
  // Not bounded like IngredientLine: files exported before C-04 keep importing
  quantity: z.number(),
  unit: ImportUnit.nullish(),
  position: z.number().optional(),
  preferredBottles: z
    .array(z.object({ name: RequiredText, categoryName: z.string().optional() }))
    .optional(),
});

export const ImportRecipeV1 = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  cocktail: z.object({
    name: RequiredText,
    description: z.string().nullish(),
    notes: z.string().nullish(),
    tags: Tags.optional(),
    ingredients: z.array(ImportIngredientLine).optional(),
    // Blank steps are accepted, unlike Instruction: files exported before C-04 keep importing
    instructions: z
      .array(z.object({ stepNumber: z.number().optional(), text: z.string() }))
      .optional(),
  }),
});

// What the admin chose for each referenced entity. `data` lists the only fields
// written on creation: anything else in the request (id, createdAt, purchasePrice...)
// is dropped. For an entity to create, the confirmation then accepts a language the forms do not
// offer only with the text of the file (`importedTranslations`, services/importedTranslations.ts).

// The admin may clear a name in the wizard: the route then uses the one in the file.
const NameOrFileName = z.string().trim().optional();

const UnitData = z.object({
  name: NameOrFileName,
  abbreviation: NameOrFileName,
  conversionFactorToMl: ConversionFactorToMl.optional(),
  nameTranslations: ImportTranslations.optional(),
});

const CategoryData = z.object({
  name: NameOrFileName,
  type: CategoryTypeName.default('SPIRIT'),
  desiredStock: DesiredStock.optional(),
  minimumPercent: Percent.optional(),
  nameTranslations: ImportTranslations.optional(),
});

const BottleData = z.object({
  name: NameOrFileName,
  categoryName: z.string().optional(),
  capacityMl: CapacityMl,
  remainingPercent: Percent.optional(),
  alcoholPercentage: AlcoholPercentage.optional(),
});

const IngredientData = z.object({
  name: NameOrFileName,
  icon: z.string().nullish(),
  nameTranslations: ImportTranslations.optional(),
});

function resolutionOf<T extends z.ZodType>(data: T) {
  return z.object({
    action: z.enum(['use_existing', 'create', 'skip']),
    existingId: Id.nullish(),
    data: data.optional(),
  });
}

function resolutionsOf<T extends z.ZodType>(data: T) {
  return z.record(z.string(), resolutionOf(data)).optional();
}

const BottleOccurrenceResolution = z.union([
  resolutionOf(BottleData).extend({
    /** True only when the admin chose the bottle for this occurrence by hand. */
    explicit: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('reuse_created'),
    explicit: z.literal(true),
    /** Key of an earlier occurrence that creates a bottle in the same category. */
    createdKey: RequiredText,
  }),
]);

export const ImportResolutions = z.object({
  // Units and categories that differ only by case share one choice: several keys of the same one
  // must then say the same (`sharedChoices`, services/cocktail/cocktailImport.ts)
  units: resolutionsOf(UnitData),
  categories: resolutionsOf(CategoryData),
  /** Legacy name keys are accepted only for unambiguous bottles. */
  bottles: resolutionsOf(BottleData),
  /** Keyed by the bottle ref's key from the preview. */
  bottleOccurrences: z.record(z.string(), BottleOccurrenceResolution).optional(),
  /** Keyed by the ref's key from the preview when it has one, else by lowercased name. */
  ingredients: resolutionsOf(IngredientData),
});

export const ImportConfirm = z.object({
  recipe: ImportRecipeV1,
  resolutions: ImportResolutions.optional(),
});

// Responses. The export (services/cocktail/cocktailExport.ts) writes the file the import reads.

const ExportedUnit = z.strictObject({
  name: z.string(),
  abbreviation: z.string(),
  conversionFactorToMl: z.number().nullable(),
  nameTranslations: StoredTranslations,
});

/** What the import needs to create the source of a line again. */
const ExportedSourceDetail = z.union([
  z.strictObject({
    categoryName: z.string(),
    categoryType: z.string(),
    categoryNameTranslations: StoredTranslations,
  }),
  z.strictObject({ type: z.string(), nameTranslations: StoredTranslations }),
  z.strictObject({ icon: z.string().nullable(), nameTranslations: StoredTranslations }),
]);

export const ExportIngredient = z.strictObject({
  sourceType: SourceType,
  sourceName: z.string(),
  sourceDetail: ExportedSourceDetail,
  quantity: z.number(),
  unit: ExportedUnit,
  position: z.number().int(),
  /** Private: only in the admin's export. */
  preferredBottles: z
    .array(z.strictObject({ name: z.string(), categoryName: z.string() }))
    .optional(),
});

/** A cocktail exported as JSON, format version 1. */
export const CocktailExportFormat = z.strictObject({
  version: z.literal(1),
  exportedAt: Timestamp,
  cocktail: z.strictObject({
    name: z.string(),
    description: z.string().nullable(),
    /** Private: only in the admin's export. */
    notes: z.string().nullable().optional(),
    tags: z.array(z.string()),
    ingredients: z.array(ExportIngredient),
    instructions: z.array(z.strictObject({ stepNumber: z.number().int(), text: z.string() })),
  }),
});

/** One file of a batch export, named as the single export names it. */
export const CocktailExportFile = z.strictObject({
  filename: z.string(),
  data: CocktailExportFormat,
});

/**
 * `details` of an export refused with a 409, for the admin only: the recipe lines of the request
 * without a usable source. Their bottle, category or ingredient is not set or no longer exists, or
 * their source type is unknown. The import could not read the file.
 */
export const MissingExportSources = z.strictObject({
  cocktails: z.array(
    z.strictObject({
      id: Id,
      name: z.string(),
      lines: z.array(
        z.strictObject({
          /** Zero-based index in the recipe. */
          line: z.number().int().nonnegative(),
          /** What the line named. A string: old data may hold another value than the known ones. */
          sourceType: z.string(),
          quantity: z.number(),
          unitAbbreviation: z.string(),
        }),
      ),
    }),
  ),
});
export type MissingExportSources = z.output<typeof MissingExportSources>;

// What the preview sends back as `ref` for each entity (services/cocktail/importReferences.ts)

/**
 * Only on a unit or a category the file writes in several ways that differ only by case. One choice
 * serves them all, because no two units or categories may differ only by case.
 */
export const MergedSpellings = z.strictObject({
  /** Every spelling, in the order of the file. */
  spellings: z.array(z.string()),
  /** What the file also gives with another value than this ref's: that value is not imported. */
  differingFields: z.array(z.enum(['name', 'type', 'desiredStock', 'nameTranslations'])),
});

const MergedUnitSpellings = MergedSpellings.extend({
  /**
   * Only when the unit in stock that matches converts otherwise than the file: the quantities are
   * not converted, so the doses change. Null is a unit without conversion.
   */
  stockConversion: z
    .strictObject({ inFile: z.number().nullable(), inStock: z.number().nullable() })
    .optional(),
});
export type MergedUnitSpellings = z.output<typeof MergedUnitSpellings>;

const UnitRef = z.strictObject({
  name: z.string().optional(),
  abbreviation: z.string(),
  conversionFactorToMl: z.number().nullable().optional(),
  nameTranslations: StoredTranslations,
  merged: MergedUnitSpellings.optional(),
});

const CategoryRef = z.strictObject({
  name: z.string(),
  type: z.string(),
  desiredStock: z.number().int(),
  nameTranslations: StoredTranslations.optional(),
  merged: MergedSpellings.optional(),
});

export const BottleRef = z.strictObject({
  /** File-local key for resolutions.bottleOccurrences, independent of stock ids. */
  key: z.string(),
  /** Zero-based index in the file's ingredients array. */
  line: z.number().int().nonnegative(),
  /** Zero-based index on a category line only. */
  preferredIndex: z.number().int().nonnegative().optional(),
  name: z.string(),
  categoryName: z.string(),
  categoryType: z.string(),
  /**
   * Only on a preferred bottle the file puts in another category than its line's (`categoryName`):
   * that other category. Its status is then always `ambiguous`, and the confirmation needs an
   * explicit choice for this occurrence: skip it, or use an existing bottle of the line's category.
   */
  conflictingCategoryName: z.string().optional(),
});

const IngredientRef = z.strictObject({
  /**
   * Only when the file names another ingredient that differs only by case: the key of this one in
   * resolutions.ingredients, its exact name. Without it, the key is the lowercased name.
   */
  key: z.string().optional(),
  name: z.string(),
  icon: z.string().nullable(),
  nameTranslations: StoredTranslations,
});

/** A line of the file the confirmation refuses until its quantity is corrected. */
const NegativeQuantity = z.strictObject({
  /** Zero-based index in the file's ingredients array. */
  line: z.number().int().nonnegative(),
  sourceName: z.string(),
  quantity: z.number().negative(),
  unitAbbreviation: z.string().nullable(),
});

/**
 * Each entity the recipe names, with the existing row it matches. The row of a unit is named
 * after its abbreviation, the value compared.
 */
export const ImportPreviewResponse = z.strictObject({
  cocktail: z.strictObject({
    name: z.string(),
    description: z.string().nullish(),
    /** As the file gives them: a hand-made file may give a comma-separated string. */
    tags: z.union([z.array(z.string()), z.string()]),
    /** A cocktail of the same name exists, whatever its case: only reported. */
    alreadyExists: z.boolean(),
  }),
  units: z.array(importMatch(UnitRef, Unit)),
  categories: z.array(importMatch(CategoryRef, Category)),
  bottles: z.array(importMatch(BottleRef, Bottle)),
  ingredients: z.array(importMatch(IngredientRef, Ingredient)),
  negativeQuantities: z.array(NegativeQuantity),
});
