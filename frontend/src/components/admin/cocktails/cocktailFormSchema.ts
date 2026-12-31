import { z } from 'zod';
import {
  SOURCE_KEYS,
  SOURCE_TYPES,
  type Cocktail,
  type CocktailIngredient,
  type CocktailIngredientInput,
  type CocktailInput,
  type SourceType,
  type Unit,
} from '../../../types';
import type { UnknownReference } from '../../../services/importErrors';
import { parseTags } from '../../../utils/parseTags';

// Error messages are i18n keys, translated where the error is shown.
// Rules follow the backend schema (backend/src/validation/cocktails.ts): the frontend gets its
// types and its source types from it (F-05), not its rules, which speak to the admin here.

// A select left on its empty option holds null.
const OptionalId = z.number().int().positive().nullable();
const UnitId = z
  .number()
  .nullable()
  .pipe(
    z
      .number({ error: 'validation.unitRequired' })
      .int()
      .positive({ error: 'validation.unitRequired' }),
  );
// A new line starts without quantity (null), an emptied number input holds NaN:
// z.number() refuses both as a wrong type.
// A quantity of 0 is a number: the row refinement refuses it, unless the line already had it.
const Quantity = z
  .number({ error: 'validation.quantityRequired' })
  .nullable()
  .pipe(z.number({ error: 'validation.quantityRequired' }));

/**
 * False for a source type the app does not know, which an old database may hold although the API
 * types say otherwise. The admin says what such a line is, or removes it: nothing is guessed.
 */
export function isSourceType(value: string): value is SourceType {
  return (SOURCE_TYPES as readonly string[]).includes(value);
}

/** The fields of a recipe line, as the form holds them. */
const StoredLine = z.object({
  // Any text: the stored line only tells whether the row changed
  sourceType: z.string(),
  bottleId: z.number().nullable(),
  categoryId: z.number().nullable(),
  ingredientId: z.number().nullable(),
  preferredBottleIds: z.array(z.number()),
  quantity: z.number().nullable(),
  unitId: z.number().nullable(),
});
type StoredLineValues = z.infer<typeof StoredLine>;

/**
 * One row of the recipe. All rows share the same fields, whatever their source,
 * so that switching the source of a row only resets values.
 */
const ingredientRow = z
  .object({
    sourceType: z.enum(SOURCE_TYPES, { error: 'validation.sourceTypeRequired' }),
    bottleId: OptionalId,
    categoryId: OptionalId,
    ingredientId: OptionalId,
    preferredBottleIds: z.array(z.number().int().positive()),
    quantity: Quantity,
    unitId: UnitId,
    /** The line as loaded, kept only when it already had a defect in the database. */
    storedLine: StoredLine.nullable(),
  })
  .superRefine(
    (row, ctx) => {
      // Like the backend since C-21: a defect the cocktail already has may stay, a new one may not.
      if (isKeptStoredDefect(row)) return;
      const sourceKey = SOURCE_KEYS[row.sourceType];
      // An unknown source type has no key, and its own error
      if (sourceKey && row[sourceKey] == null) {
        ctx.addIssue({ code: 'custom', path: [sourceKey], message: 'validation.sourceRequired' });
      }
      // A missing quantity already has its error: null <= 0 would add a second one.
      if (typeof row.quantity === 'number' && row.quantity <= 0) {
        ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'validation.positive' });
      }
    },
    // Also runs when another field of the row is invalid, so every error shows at once.
    { when: () => true },
  );

/**
 * An unknown source type, a missing source (deleted before v1.8.0) or a quantity of 0, all refused
 * on a new line.
 */
function hasDefect(line: StoredLineValues): boolean {
  if (!isSourceType(line.sourceType)) return true;
  return line[SOURCE_KEYS[line.sourceType]] == null || line.quantity === 0;
}

function sameLine(a: StoredLineValues, b: StoredLineValues): boolean {
  const sameIds = (x: number[], y: number[]) => [...x].sort().join() === [...y].sort().join();
  return (
    a.sourceType === b.sourceType &&
    a.bottleId === b.bottleId &&
    a.categoryId === b.categoryId &&
    a.ingredientId === b.ingredientId &&
    // Both snapshots of a cleared number input hold NaN, even without another edit.
    (a.quantity === b.quantity || (Number.isNaN(a.quantity) && Number.isNaN(b.quantity))) &&
    a.unitId === b.unitId &&
    sameIds(a.preferredBottleIds, b.preferredBottleIds)
  );
}

/**
 * True for a line loaded with a defect and left as it was: it is saved as is,
 * with a warning. Once changed, the line is validated like a new one. A line of an unknown
 * source type is never kept: the API refuses it.
 */
export function isKeptStoredDefect(
  row: StoredLineValues & { storedLine: StoredLineValues | null },
): boolean {
  return (
    isSourceType(row.sourceType) &&
    row.storedLine !== null &&
    hasDefect(row) &&
    sameLine(row, row.storedLine)
  );
}

export const cocktailFormSchema = z.object({
  name: z.string().trim().min(1, { error: 'validation.required' }),
  description: z.string(),
  notes: z.string(),
  /** Comma-separated, as typed. */
  tags: z.string(),
  isAvailable: z.boolean(),
  ingredients: z.array(ingredientRow),
  instructions: z.array(z.object({ text: z.string() })),
});

export type CocktailFormValues = z.input<typeof cocktailFormSchema>;
export type ValidCocktailForm = z.output<typeof cocktailFormSchema>;
export type IngredientRowValues = CocktailFormValues['ingredients'][number];

function withoutDeleted<T extends StoredLineValues>(row: T, deleted: ReadonlySet<number>): T {
  if (row.sourceType !== 'CATEGORY' || !row.preferredBottleIds.some((id) => deleted.has(id)))
    return row;
  return { ...row, preferredBottleIds: row.preferredBottleIds.filter((id) => !deleted.has(id)) };
}

/** The row without these preferences. The same row if it has none of them. */
export function withoutRowPreferences<T extends IngredientRowValues>(
  row: T,
  ids: ReadonlySet<number>,
): T {
  const updated = withoutDeleted(row, ids);
  // A legacy defect is still unchanged when the server removed a preference.
  const storedLine = row.storedLine && withoutDeleted(row.storedLine, ids);
  return storedLine === row.storedLine ? updated : { ...updated, storedLine };
}

/** Apply the same confirmed deletion to a draft, its original lines and a pending submission. */
export function withoutDeletedPreferences<T extends CocktailFormValues>(
  values: T,
  deleted: ReadonlySet<number>,
): T {
  if (!deleted.size) return values;
  const ingredients = values.ingredients.map((row) => withoutRowPreferences(row, deleted));
  return ingredients.some((row, index) => row !== values.ingredients[index])
    ? { ...values, ingredients }
    : values;
}

/** Rows with the ids React Hook Form gave them. A row read again gets a new id. */
export interface IdentifiedRows {
  ids: readonly string[];
  rows: readonly IngredientRowValues[];
}

export interface RefusedRows {
  /**
   * By the id useFieldArray gave the row, its refused bottles and the last attempt that named each.
   */
  rows: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /** Counts the saves that failed, whatever the reason. */
  attempt: number;
}

/**
 * The refused bottles of each row still in the draft, by row id. A refusal counts lines as they
 * were sent: a row removed, read again or given another source since then is left out. Two rows
 * with the same content are never taken for one another. A preference unticked since then is kept:
 * the row only shows it if it is ticked again.
 */
export function refusedPreferences(
  references: readonly UnknownReference[],
  sent: IdentifiedRows,
  draft: IdentifiedRows,
): Map<string, ReadonlySet<number>> {
  const refused = new Map<string, Set<number>>();
  // Ids that do not match the rows one to one cannot tell which row is which.
  if ([sent, draft].some(({ ids, rows }) => ids.length !== rows.length)) return refused;
  for (const { line, field, id } of references) {
    const rowId = sent.ids[line];
    if (field !== 'preferredBottleIds' || rowId === undefined) continue;
    const sentRow = sent.rows[line];
    const row = draft.rows[draft.ids.indexOf(rowId)];
    const isSameLine = [sentRow, row].every(
      (item) => item?.sourceType === 'CATEGORY' && item.categoryId === sentRow?.categoryId,
    );
    if (isSameLine && sentRow?.preferredBottleIds.includes(id))
      refused.set(rowId, (refused.get(rowId) ?? new Set()).add(id));
  }
  return refused;
}

function sameOrder<T>(a: T[], b: T[], matches: (left: T, right: T) => boolean): boolean {
  return (
    a.length === b.length &&
    a.every((value, index) => {
      const other = b[index];
      return other !== undefined && matches(value, other);
    })
  );
}

export const recipeFields = cocktailFormSchema.keyof().options;

/** Only preferred bottles are unordered. Ingredient rows and instructions keep their positions. */
export function sameField(
  key: keyof CocktailFormValues,
  a: CocktailFormValues,
  b: CocktailFormValues,
) {
  if (key === 'ingredients') return sameOrder(a.ingredients, b.ingredients, sameLine);
  if (key === 'instructions')
    return sameOrder(a.instructions, b.instructions, (left, right) => left.text === right.text);
  return a[key] === b[key];
}

export function sameRecipe(a: CocktailFormValues, b: CocktailFormValues): boolean {
  return recipeFields.every((key) => sameField(key, a, b));
}

export function changedRecipeFields(a: CocktailFormValues, b: CocktailFormValues) {
  return recipeFields.filter((key) => !sameField(key, a, b));
}

/** A return to the original value after Save is an edit too. Keep each edited
 * list together: after a removal its positions no longer identify the same rows. */
export function fieldsToRefresh(
  original: CocktailFormValues,
  changed: ReadonlySet<keyof CocktailFormValues>,
  draft: CocktailFormValues,
  incoming: CocktailFormValues,
) {
  return recipeFields.filter(
    (key) =>
      !changed.has(key) && !sameField(key, draft, incoming) && sameField(key, draft, original),
  );
}

export const EMPTY_COCKTAIL_FORM: CocktailFormValues = {
  name: '',
  description: '',
  notes: '',
  tags: '',
  isAvailable: true,
  ingredients: [],
  instructions: [{ text: '' }],
};

// Most recipe lines are measured in centilitres.
const DEFAULT_UNIT = 'cl';

/**
 * A new row names no ingredient and no quantity: the admin picks them, and the
 * schema refuses the row until then. A row prefilled with the first ingredient
 * was saved as is when forgotten, and made the cocktail unavailable (U19).
 */
export function newIngredientRow(units: Unit[]): IngredientRowValues {
  const defaultUnit = units.find((unit) => unit.abbreviation.toLowerCase() === DEFAULT_UNIT);
  return {
    sourceType: 'INGREDIENT',
    bottleId: null,
    categoryId: null,
    ingredientId: null,
    preferredBottleIds: [],
    quantity: null,
    unitId: defaultUnit?.id ?? null,
    storedLine: null,
  };
}

function toIngredientInput(row: ValidCocktailForm['ingredients'][number]): CocktailIngredientInput {
  const isCategory = row.sourceType === 'CATEGORY';
  return {
    sourceType: row.sourceType,
    bottleId: row.sourceType === 'BOTTLE' ? row.bottleId : null,
    categoryId: isCategory ? row.categoryId : null,
    ingredientId: row.sourceType === 'INGREDIENT' ? row.ingredientId : null,
    quantity: row.quantity,
    unitId: row.unitId,
    preferredBottleIds: isCategory ? row.preferredBottleIds : undefined,
  };
}

/**
 * The full recipe sent on create and update. The update only writes the fields
 * it receives, so every field is sent, an emptied text included (as null).
 */
export function toCocktailInput(values: ValidCocktailForm): CocktailInput {
  return {
    name: values.name,
    description: values.description.trim() || null,
    notes: values.notes.trim() || null,
    tags: parseTags(values.tags),
    isAvailable: values.isAvailable,
    ingredients: values.ingredients.map(toIngredientInput),
    instructions: values.instructions
      .filter((step) => step.text.trim())
      .map((step) => ({ text: step.text })),
  };
}

function fromCocktailIngredient(line: CocktailIngredient): IngredientRowValues {
  const values: StoredLineValues = {
    sourceType: line.sourceType,
    bottleId: line.bottleId,
    categoryId: line.categoryId,
    ingredientId: line.ingredientId,
    preferredBottleIds: line.preferredBottles?.map((preferred) => preferred.bottleId) ?? [],
    quantity: line.quantity,
    unitId: line.unitId,
  };
  const storedLine = hasDefect(values) ? values : null;
  return { ...values, sourceType: line.sourceType, storedLine };
}

/** The version of a recipe is not a field: the editor keeps it apart. */
export function fromCocktail(cocktail: Omit<Cocktail, 'recipeVersion'>): CocktailFormValues {
  const instructions = cocktail.instructions ?? [];
  return {
    name: cocktail.name,
    description: cocktail.description ?? '',
    notes: cocktail.notes ?? '',
    tags: cocktail.tags ?? '',
    isAvailable: cocktail.isAvailable,
    ingredients: (cocktail.ingredients ?? []).map(fromCocktailIngredient),
    // An empty step is ready to type in, as in a new cocktail.
    instructions:
      instructions.length > 0 ? instructions.map((step) => ({ text: step.text })) : [{ text: '' }],
  };
}
