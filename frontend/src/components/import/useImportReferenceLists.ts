import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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
  /** When the last successful read started. Its data survives a pending or failed refresh. */
  bottleRead: 'none' | 'beforePreview' | 'sincePreview';
  substitutes?: ReadonlyMap<string, Bottle | undefined>;
}

/** Lists an import can create entries in: refreshed after a confirmation that created some. */
export const IMPORT_REFERENCE_KEYS = [
  qk.units,
  qk.categories,
  qk.bottles,
  qk.ingredients,
  qk.categoryTypes,
];

// Number reads at dispatch, not delivery. A slow initial response cannot invalidate
// a more recent preview. TanStack cancels or deduplicates overlapping reads of one key.
export function useBottleReads() {
  const cache = useQueryClient().getQueryCache();
  const started = useRef(0);
  const [completed, setCompleted] = useState(0);
  useEffect(
    () =>
      cache.subscribe((event) => {
        if (event.type !== 'updated' || event.query !== cache.find({ queryKey: qk.bottles }))
          return;
        if (event.action.type === 'fetch') started.current++;
        if (event.action.type === 'success') setCompleted(started.current);
      }),
    [cache],
  );
  const current = useCallback(() => started.current, []);
  return { current, completed };
}

/**
 * Loads the lists once for the whole wizard. Called by the wizard rather than by
 * each step: the queries stay observed from one recipe of a batch to the next,
 * so a batch longer than the cache's stale time does not reload them per recipe.
 */
export function useImportReferenceLists(
  hasReadStockSincePreview: boolean,
  substitutes: ImportReferenceLists['substitutes'],
): ImportReferenceLists {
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
    bottleRead:
      queries.bottles.data === undefined
        ? 'none'
        : hasReadStockSincePreview
          ? 'sincePreview'
          : 'beforePreview',
    substitutes,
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
