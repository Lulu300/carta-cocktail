import { z } from 'zod';
import type { BottleImportConfirmResponse, BottleImportPreviewResponse } from '../../types';

// Check before dispatch. The reducer and the row controls read nested fields at
// render time, outside the request's catch. Keep the original payload intact.
const category = z.object({
  name: z.string(),
  type: z.string(),
  desiredStock: z.int(),
  minimumPercent: z.int(),
  nameTranslations: z.record(z.string(), z.string()).nullable(),
});
const match = category.pick({ name: true, type: true, desiredStock: true }).extend({ id: z.int() });
const product = z.object({
  name: z.string(),
  categoryName: z.string(),
  capacityMl: z.int(),
  remainingPercent: z.int(),
});
const bottle = product.extend({
  quantity: z.int().positive(),
  alcoholPercentage: z.number().nullable(),
  purchasePrice: z.number().nullable(),
  location: z.string().nullable(),
  openedAt: z.string().nullable(),
  isApero: z.boolean(),
  isDigestif: z.boolean(),
});
// Unknown codes are displayed with a generic explanation by BottleImportRowErrors.
const issue = z.object({
  source: z.string(),
  field: z.string(),
  line: z.int(),
  code: z.string(),
  column: z.int().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  rowName: z.string().optional(),
  value: z.string().optional(),
  languages: z.array(z.string()).optional(),
});
const previewShape = z.object({
  payload: z.object({
    version: z.literal(1),
    categories: z.array(category),
    bottles: z.array(bottle),
  }),
  categories: z.array(
    z
      .object({
        ref: category,
        status: z.enum(['matched', 'missing', 'ambiguous']),
        existingMatch: match.nullable(),
        ambiguousMatches: z.array(match).optional(),
      })
      .refine((entry) => entry.status !== 'matched' || entry.existingMatch !== null),
  ),
  bottles: z.array(
    z.object({
      ref: bottle,
      needsCategory: z.boolean(),
      potentialDuplicates: z.array(product.extend({ id: z.int() })),
    }),
  ),
  errors: z.array(issue),
  warnings: z.array(issue),
});

export function checkPreview(preview: BottleImportPreviewResponse) {
  previewShape.parse(preview);
  if (
    preview.bottles.length !== preview.payload.bottles.length ||
    preview.categories.length !== preview.payload.categories.length
  )
    throw new Error('Incomplete bottle import preview');
  return preview;
}

const count = z.int().nonnegative();
export const confirmationShape = z.object({
  created: z.object({ bottles: count }),
  duplicatesCreated: count,
  skippedNoCategory: count,
}) satisfies z.ZodType<BottleImportConfirmResponse>;
