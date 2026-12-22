import type { CocktailExportFormat, ImportPreviewResponse } from '../../types';

/** What the admin typed for each negative line, by its index in the file's ingredients. */
export type QuantityCorrections = Record<number, string>;

/** Zero is accepted, as for the recipes already stored; an emptied input is not. */
export function isValidCorrection(value: string | undefined): boolean {
  if (!value?.trim()) return false;
  const quantity = Number(value);
  return Number.isFinite(quantity) && quantity >= 0;
}

export function countUncorrected(
  preview: ImportPreviewResponse,
  corrections: QuantityCorrections,
): number {
  return preview.negativeQuantities.filter(({ line }) => !isValidCorrection(corrections[line]))
    .length;
}

/** The recipe to confirm: the file's, with each corrected quantity in place of the negative one. */
export function applyCorrections(
  recipe: CocktailExportFormat,
  corrections: QuantityCorrections,
): CocktailExportFormat {
  return {
    ...recipe,
    cocktail: {
      ...recipe.cocktail,
      ingredients: recipe.cocktail.ingredients.map((line, index) =>
        line.quantity < 0 && isValidCorrection(corrections[index])
          ? { ...line, quantity: Number(corrections[index]) }
          : line,
      ),
    },
  };
}
