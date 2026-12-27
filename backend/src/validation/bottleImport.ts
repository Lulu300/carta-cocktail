import { z } from 'zod';
import {
  Id,
  importMatch,
  ImportTranslations,
  NullableDate,
  Percent,
  RequiredText,
  StoredTranslations,
  Timestamp,
} from './common';
import { AlcoholPercentage, BottleQuantity, CapacityMl, PurchasePrice } from './bottles';
import { CategoryTypeName, DesiredStock } from './categories';

// The payload is the one returned by POST /bottles/import/preview, sent back with
// the admin's choices. It goes through the same bounds as a bottle created by hand.

export const MAX_IMPORT_ROWS = 2000;
/** Bottles one import can create, quantities included: keeps the transaction short. */
export const MAX_IMPORT_BOTTLES = 2000;
/** Largest body the confirmation reads, this size included: the previewed rows and the choices. */
export const MAX_IMPORT_CONFIRM_BYTES = 5 * 1024 * 1024;

const ImportCategoryRecord = z.object({
  name: RequiredText,
  type: RequiredText,
  desiredStock: DesiredStock,
  minimumPercent: Percent,
  nameTranslations: ImportTranslations,
});

/** Number of bottles the rows create, each row standing for `quantity` identical bottles. */
export function totalQuantity(rows: { quantity: number }[]): number {
  return rows.reduce((sum, row) => sum + row.quantity, 0);
}

const ImportBottleRecord = z.object({
  name: RequiredText,
  // Empty when the file gives no category: the admin picks one in the resolutions
  categoryName: z.string(),
  capacityMl: CapacityMl,
  remainingPercent: Percent.default(100),
  alcoholPercentage: AlcoholPercentage.default(null),
  purchasePrice: PurchasePrice.default(null),
  location: z.string().nullable().default(null),
  openedAt: NullableDate.default(null),
  isApero: z.boolean().default(false),
  isDigestif: z.boolean().default(false),
  quantity: BottleQuantity.default(1),
});

export const BottleImportPayload = z.object({
  version: z.literal(1),
  categories: z.array(ImportCategoryRecord).max(MAX_IMPORT_ROWS).default([]),
  bottles: z
    .array(ImportBottleRecord)
    .max(MAX_IMPORT_ROWS)
    .refine((bottles) => totalQuantity(bottles) <= MAX_IMPORT_BOTTLES, {
      message: `More than ${MAX_IMPORT_BOTTLES} bottles`,
    }),
});

// A resolution without its id or data is ignored, as before. For a category to create, the
// confirmation accepts a language the forms do not offer only with the text `payload.categories`
// gives for that category (`importedTranslations`, services/importedTranslations.ts).
const CategoryResolution = z.discriminatedUnion('action', [
  z.object({ action: z.literal('use_existing'), existingId: Id.optional() }),
  z.object({
    action: z.literal('create'),
    data: z
      .object({
        // Blank or absent: the route uses the category name of the file
        name: z.string().trim().optional(),
        type: CategoryTypeName.default('SPIRIT'),
        desiredStock: DesiredStock.default(1),
        minimumPercent: Percent.default(30),
        nameTranslations: ImportTranslations.optional(),
      })
      .optional(),
  }),
]);

const BottleResolution = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('import'),
    // An existing category, by id: a name can lead elsewhere when a category of the file with that
    // name, ignoring case, is resolved to another one. Takes precedence over `categoryName`.
    categoryId: Id.optional(),
    // A category created by the import, or any category by name (older clients)
    categoryName: z.string().optional(),
  }),
  z.object({ action: z.literal('skip') }),
]);

/** What the admin chose for the categories of the file, keyed by category name. */
export const BottleCategoryResolutions = z.record(z.string(), CategoryResolution);

/** What the admin chose for the rows of the preview, keyed by the row index in payload.bottles. */
export const BottleRowResolutions = z.record(z.string(), BottleResolution);

export const BottleImportConfirm = z.object({
  payload: BottleImportPayload,
  resolutions: z
    .object({
      categories: BottleCategoryResolutions.optional(),
      bottles: BottleRowResolutions.optional(),
    })
    .optional(),
});

// Responses of the import preview and confirmation, and of the JSON export (utils/bottlesExport.ts)

const ImportRowSource = z.enum(['bottles', 'categories']);

/** A category of the file, as the preview reads it. */
export const BottleImportCategoryRecord = z.strictObject({
  name: z.string(),
  type: z.string(),
  desiredStock: z.number().int(),
  minimumPercent: z.number().int(),
  /** Every language the file gives, those the forms do not offer included. */
  nameTranslations: StoredTranslations,
});

/**
 * A row of the preview or of an export, standing for `quantity` identical bottles. A larger row of
 * the file to import gives several, as neighbours.
 */
export const BottleImportRecord = z.strictObject({
  name: z.string(),
  /** Empty when the file gives no category: the admin picks one. */
  categoryName: z.string(),
  capacityMl: z.number().int(),
  remainingPercent: z.number().int(),
  alcoholPercentage: z.number().nullable(),
  purchasePrice: z.number().nullable(),
  location: z.string().nullable(),
  openedAt: z.string().nullable(),
  isApero: z.boolean(),
  isDigestif: z.boolean(),
  quantity: z.number().int(),
});

/** The file as the preview reads it: the confirmation gets it back unchanged. */
export const BottleImportPreviewPayload = z.strictObject({
  version: z.literal(1),
  categories: z.array(BottleImportCategoryRecord),
  bottles: z.array(BottleImportRecord),
});

export const BottleImportRowErrorCode = z.enum([
  'required',
  'outOfRange',
  'invalidDate',
  'invalidNumber',
  'malformedQuotes',
]);

/**
 * A row of the file left out of the import. `line` is the CSV line (header = 1) or the position
 * in the JSON list (first = 1), within `source`. A CSV cell past the last named column has an
 * empty `field`, and its `column` number (first = 1). One row can have several errors.
 */
export const BottleImportRowError = z.strictObject({
  source: ImportRowSource,
  line: z.number().int(),
  field: z.string(),
  column: z.number().int().optional(),
  code: BottleImportRowErrorCode,
  /** Name of the row, when it has one. */
  rowName: z.string().optional(),
  /** What the file holds in the field, when the cell is not blank. */
  value: z.string().optional(),
  /** The bound the value went past, for `outOfRange`: the lowest or the highest value accepted. */
  min: z.number().optional(),
  max: z.number().optional(),
});

/**
 * A value of a kept row that the admin should check, located like a row error.
 * `lineBreak`: a line break in a single-line text field, imported as it is.
 * `unreadableTranslations`: translations that are not texts, left out. The rest of the row is kept.
 */
export const BottleImportRowWarning = z.strictObject({
  source: ImportRowSource,
  line: z.number().int(),
  field: z.string(),
  code: z.enum(['lineBreak', 'unreadableTranslations']),
  /** Name of the row, for `unreadableTranslations`. */
  rowName: z.string().optional(),
  /** The languages left out, for `unreadableTranslations`. Absent when none could be read. */
  languages: z.array(z.string()).optional(),
});

const ExistingCategory = z.strictObject({
  id: Id,
  name: z.string(),
  type: z.string(),
  desiredStock: z.number().int(),
});

export const BottleCategoryPreview = importMatch(BottleImportCategoryRecord, ExistingCategory);

/** An existing bottle of the same name, capacity and category as a row. */
export const BottleDuplicateEntry = z.strictObject({
  id: Id,
  name: z.string(),
  capacityMl: z.number().int(),
  categoryName: z.string(),
  remainingPercent: z.number().int(),
});

export const BottleRowPreview = z.strictObject({
  ref: BottleImportRecord,
  needsCategory: z.boolean(),
  potentialDuplicates: z.array(BottleDuplicateEntry),
});

export const BottleImportPreviewResponse = z.strictObject({
  payload: BottleImportPreviewPayload,
  categories: z.array(BottleCategoryPreview),
  bottles: z.array(BottleRowPreview),
  errors: z.array(BottleImportRowError),
  warnings: z.array(BottleImportRowWarning),
});

export const BottleImportConfirmResponse = z.strictObject({
  created: z.strictObject({ bottles: z.number().int() }),
  duplicatesCreated: z.number().int(),
  skippedNoCategory: z.number().int(),
});

/**
 * The JSON file of both exports, GET and POST /bottles/export: they differ by the bottles they take
 * and how they share them out between the rows. The frontend only downloads it.
 */
export const BottlesExport = z.strictObject({
  version: z.literal(1),
  exportedAt: Timestamp,
  categories: z.array(BottleImportCategoryRecord),
  bottles: z.array(BottleImportRecord),
});
