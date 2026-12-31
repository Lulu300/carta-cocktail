import type { CocktailDetail } from '../../../types';
import { parseTags } from '../../../utils/parseTags';
import {
  fromCocktail,
  recipeFields,
  sameField,
  sameRecipe,
  type CocktailFormValues,
} from './cocktailFormSchema';

/**
 * A recipe changed elsewhere while the form holds unsaved changes (task C-102). The form keeps
 * the version its draft comes from until the admin chooses what to do with the newer recipe.
 */

export type RecipeField = keyof CocktailFormValues;

export interface RecipeConflict {
  /** The recipe now saved, the only one the choice is about. */
  latest: CocktailDetail;
  /** The recipe the draft was made from. */
  base: CocktailFormValues;
  /** Fields sent in a save that failed: changed here, even if put back to their first value. */
  sent: ReadonlySet<RecipeField>;
}

export interface FieldDifference {
  field: RecipeField;
  /** Changed on both sides: only the admin can tell which value to keep. */
  isDisputed: boolean;
}

/**
 * The fields whose saved value the admin has not seen. A field changed only here is left out:
 * resuming keeps it.
 */
export function unseenChanges(
  { latest, base, sent }: RecipeConflict,
  draft: CocktailFormValues,
): FieldDifference[] {
  const saved = fromCocktail(latest);
  return recipeFields
    .filter((field) => !sameField(field, saved, base) && !sameField(field, saved, draft))
    .map((field) => ({
      field,
      isDisputed: sent.has(field) || !sameField(field, draft, base),
    }));
}

/** The draft with the saved value of the given fields. */
export function withSavedFields(
  draft: CocktailFormValues,
  saved: CocktailFormValues,
  fields: readonly RecipeField[],
): CocktailFormValues {
  return {
    ...draft,
    ...Object.fromEntries(fields.map((field) => [field, saved[field]])),
  };
}

/** The values as the server stores and sends them back: trimmed, without blank steps. */
function asStored(values: CocktailFormValues): CocktailFormValues {
  const steps = values.instructions.filter(({ text }) => text.trim());
  return {
    ...values,
    name: values.name.trim(),
    description: values.description.trim(),
    notes: values.notes.trim(),
    tags: parseTags(values.tags).join(','),
    instructions: steps.map(({ text }) => ({ text: text.trim() })),
  };
}

/** Whether saving both would store the same recipe. */
export function savesSameRecipe(a: CocktailFormValues, b: CocktailFormValues): boolean {
  return sameRecipe(asStored(a), asStored(b));
}
