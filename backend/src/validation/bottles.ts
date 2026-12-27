import { z } from 'zod';
import { Id, NullableDate, OptionalIntQuery, Percent, RequiredText, Timestamp } from './common';
import { Category } from './categories';
import { CategoryType } from './categoryTypes';

export const CapacityMl = z.number().int().positive();
export const AlcoholPercentage = z.number().min(0).max(100).nullable();
// 0 is a valid price (a gift) and must be kept
export const PurchasePrice = z.number().min(0).nullable();
/**
 * Most identical bottles one creation, one row of an import to confirm or one row of an export
 * stands for. The preview of an import cuts a larger row of the file (`splitRow`).
 */
export const MAX_BOTTLE_QUANTITY = 50;
export const BottleQuantity = z.number().int().min(1).max(MAX_BOTTLE_QUANTITY);

export const BottleListQuery = z.object({
  categoryId: OptionalIntQuery,
  type: z.string().optional(),
});

export const BottleExportQuery = BottleListQuery.extend({
  location: z.string().optional(),
  search: z.string().optional(),
  // Case-insensitive, as before
  format: z
    .string()
    .toLowerCase()
    .pipe(z.enum(['json', 'csv']))
    .default('json'),
});

/**
 * Bottles to export, in the order of the file. Never empty: a list without a bottle must not
 * read as "no filter". `services/bottleExport.ts` bounds their number and checks the stock is still
 * the one the client listed.
 */
export const BottleExportSelection = z.object({
  ids: z
    .array(Id)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'A bottle is listed twice' }),
  stockVersion: z.string().min(1),
  format: z.enum(['json', 'csv']).default('json'),
});

const BottleFields = z.object({
  name: RequiredText,
  categoryId: Id,
  capacityMl: CapacityMl,
  remainingPercent: Percent.optional(),
  purchasePrice: PurchasePrice.optional(),
  alcoholPercentage: AlcoholPercentage.optional(),
  openedAt: NullableDate.optional(),
  location: z.string().nullish(),
  isApero: z.boolean().optional(),
  isDigestif: z.boolean().optional(),
});

/** `quantity` creates that many identical bottles at once. */
export const BottleCreate = BottleFields.extend({
  quantity: BottleQuantity.optional(),
});

export const BottleUpdate = BottleFields.partial();

/** A bottle as stored, without its relations. */
export const BottleRow = z.strictObject({
  id: Id,
  name: z.string(),
  categoryId: Id,
  purchasePrice: z.number().nullable(),
  capacityMl: z.number().int(),
  remainingPercent: z.number().int(),
  openedAt: Timestamp.nullable(),
  alcoholPercentage: z.number().nullable(),
  location: z.string().nullable(),
  isApero: z.boolean(),
  isDigestif: z.boolean(),
  createdAt: Timestamp,
});

/** A bottle as the admin routes send it, always with its category. */
export const Bottle = BottleRow.extend({ category: Category });

/** One category with its type and its bottles (GET /categories/:id). Here, as categories.ts cannot import bottles.ts. */
export const CategoryDetail = Category.extend({
  categoryType: CategoryType,
  bottles: z.array(BottleRow),
});

/**
 * What a shortage tells of each bottle of its category: enough to know what to open or buy
 * again. `openedAt` is `null` for a sealed bottle.
 */
export const ShortageBottle = BottleRow.pick({
  id: true,
  name: true,
  capacityMl: true,
  remainingPercent: true,
  openedAt: true,
  location: true,
});

/** A cocktail whose recipe draws on a category short of stock. */
export const ShortageCocktail = z.strictObject({
  id: Id,
  name: z.string(),
  /** The stock allows at least one serving. */
  isAvailable: z.boolean(),
});

/**
 * A category whose bottles fall short of its alert threshold (GET /shortages). Here, as
 * categories.ts cannot import bottles.ts.
 */
export const Shortage = z.strictObject({
  category: Category.omit({ createdAt: true }).extend({ categoryType: CategoryType }),
  /** Sum of the remaining levels of its bottles, each one counting up to 100. */
  totalPercent: z.number().int(),
  /** `(desiredStock - 1) * 100 + minimumPercent`: below it, the category is short. */
  requiredPercent: z.number().int(),
  /** Bottles not empty. */
  totalUsable: z.number().int(),
  isShortage: z.boolean(),
  /** Every bottle of the category, the empty ones first, then from the lowest level up. */
  bottles: z.array(ShortageBottle),
  /**
   * The cocktails whose recipe uses the category, or one of its bottles: the unavailable ones
   * first, then by name.
   */
  cocktails: z.array(ShortageCocktail),
});
