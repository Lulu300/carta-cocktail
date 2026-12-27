import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useBottles } from '../../queries/bottles';
import { useCategories } from '../../queries/categories';
import { useCategoryTypes } from '../../queries/categoryTypes';
import { useIngredients } from '../../queries/ingredients';
import { useUnits } from '../../queries/units';
import { qk } from '../../queries/keys';
import type { Bottle, Category, CategoryType, Ingredient, Unit } from '../../types';
import type { ImportEntityType } from './importResolutions';

/** Existing entities the admin can pick instead of creating one. */
export interface ImportReferenceLists {
  units: Unit[];
  categories: Category[];
  bottles: Bottle[];
  ingredients: Ingredient[];
  categoryTypes: CategoryType[];
  /** True when a list could not be loaded: its options are missing. */
  hasError: boolean;
  /**
   * True when `bottles` is the current stock. False while it loads or refreshes, or after a failed
   * request: a category without bottles in the list may then have some.
   */
  areBottlesKnown: boolean;
  /** A successful stock read for this preview still counts during the next request or failure. */
  hasReadStockSincePreview: boolean;
}

/** Lists an import can create entries in: refreshed after a confirmation that created some. */
export const IMPORT_REFERENCE_KEYS = [
  qk.units,
  qk.categories,
  qk.bottles,
  qk.ingredients,
  qk.categoryTypes,
];

// Even two identical responses are distinct reads. Neither a pending fetch nor
// a failure increments this counter, and no server clock is needed.
export function bottleReadCount(client: QueryClient) {
  return client.getQueryState(qk.bottles)?.dataUpdateCount ?? 0;
}

/**
 * Loads the lists once for the whole wizard. Called by the wizard rather than by
 * each step: the queries stay observed from one recipe of a batch to the next,
 * so a batch longer than the cache's stale time does not reload them per recipe.
 */
export function useImportReferenceLists(readsBeforePreview: number): ImportReferenceLists {
  const client = useQueryClient();
  const queries = {
    units: useUnits(),
    categories: useCategories(),
    bottles: useBottles(),
    ingredients: useIngredients(),
    categoryTypes: useCategoryTypes(),
  };
  return {
    units: queries.units.data ?? [],
    categories: queries.categories.data ?? [],
    bottles: queries.bottles.data ?? [],
    ingredients: queries.ingredients.data ?? [],
    categoryTypes: queries.categoryTypes.data ?? [],
    hasError: Object.values(queries).some((query) => query.isError),
    hasReadStockSincePreview: bottleReadCount(client) > readsBeforePreview,
    // Cached bottles stay listed during a refresh and after it fails
    areBottlesKnown: queries.bottles.isSuccess && queries.bottles.fetchStatus === 'idle',
  };
}

/** An existing entity the admin can map a referenced one to. */
export interface ExistingOption {
  id: number;
  name: string;
  abbreviation?: string;
  conversionFactorToMl?: number | null;
  category?: { name?: string };
  categoryId?: number;
  location?: string | null;
  remainingPercent?: number;
}

/** Label of an existing entity in the wizard: a unit shows its abbreviation too. */
export function existingOptionLabel(type: ImportEntityType, option: ExistingOption): string {
  if (type === 'bottles') {
    const remaining =
      option.remainingPercent === undefined ? undefined : `${option.remainingPercent}%`;
    return [option.name, option.category?.name, option.location, remaining, `#${option.id}`]
      .filter(Boolean)
      .join(' · ');
  }
  return type === 'units' ? `${option.name} (${option.abbreviation})` : option.name;
}
