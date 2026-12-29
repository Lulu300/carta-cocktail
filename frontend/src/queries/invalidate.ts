import {
  CancelledError,
  useQueryClient,
  type QueryClient,
  type QueryFilters,
  type QueryKey,
} from '@tanstack/react-query';
import { hasPendingMenuChanges } from '../components/admin/menus/useMenuMutation';
import { ApiError, bottles, type DeleteOptions } from '../services/api';
import { endedCurrentSession } from '../services/http';
import { readSessionToken, sessionGeneration } from '../services/sessionToken';
import type { Cocktail, CocktailDetail, CocktailPreferredBottle, DeletionResponse } from '../types';
import { bottleDeletions } from './bottles';
import { qk } from './keys';

// Invalidation alone can reuse a first request started before the write.
// Cancel it even if the viewer left. Only active queries will read again.
function refresh(client: QueryClient, filters: QueryFilters) {
  // Silent cancellation lets an active fetchQuery caller (stock review)
  // follow the replacement promise instead of receiving reverted data.
  void client.cancelQueries({ ...filters, fetchStatus: 'fetching' }, { silent: true });
  void client.invalidateQueries(filters);
}

function refreshMenus(client: QueryClient, scope: 'all' | 'details' | 'withExclusions') {
  refresh(client, {
    queryKey: qk.menus,
    predicate: ({ queryKey }) => {
      const id = queryKey[1];
      if (typeof id !== 'number') return scope === 'all';
      if (scope === 'details' && queryKey.length !== 2) return false;
      // The queue will read the menu and exclusions after its last write.
      return !hasPendingMenuChanges(client, id);
    },
  });
}

/** Refreshes every query shown under one of the given keys. */
export function useInvalidateQueries(): (keys: QueryKey[]) => void {
  const queryClient = useQueryClient();
  return (keys) => {
    for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
  };
}

/** Successful writes supersede reads already started on another page. */
export function useInvalidateAfterWrite(): (keys: QueryKey[]) => void {
  const queryClient = useQueryClient();
  return (keys) => {
    for (const queryKey of keys) {
      if (queryKey === qk.menus) refreshMenus(queryClient, 'all');
      else refresh(queryClient, { queryKey });
    }
  };
}

// Only an update changes the names embedded in existing recipes. The CRUD
// helpers handle the list itself on every write, even after the page unmounts.
export function useCatalogUpdate<Input, Result>(
  update: (id: number, data: Input) => Promise<Result>,
  source: typeof qk.categories | typeof qk.ingredients | typeof qk.units | typeof qk.bottles,
  changesConversion?: (data: Input) => boolean,
) {
  const invalidate = useInvalidateAfterWrite();
  const client = useQueryClient();
  return async (id: number, data: Input) => {
    const result = await update(id, data);
    // A unit's conversion factor also affects the servings shown in shortages.
    invalidate(changesConversion?.(data) ? [qk.cocktails, qk.shortages] : [qk.cocktails]);
    // Bottle writes already refresh all menus through the page's CRUD keys.
    // Other catalog updates affect embedded recipes, and categories also affect exclusions.
    if (source !== qk.bottles) {
      refreshMenus(client, source === qk.categories ? 'withExclusions' : 'details');
    }
    return result;
  };
}

/** A forced deletion can remove the last line using a unit. A refusal changes nothing. */
export function useDeleteRecipeSource(
  remove: (id: number, options: DeleteOptions) => Promise<DeletionResponse>,
) {
  const invalidate = useInvalidateAfterWrite();
  return async (id: number, options: DeleteOptions) => {
    const result = await remove(id, options);
    if (result.impact.cocktails.length) invalidate([qk.units]);
    return result;
  };
}

// Both cached details and a pending creation can predate the DELETE.
export function withoutDeletedBottleLinks<T extends Cocktail>(
  recipe: T,
  deleted: ReadonlySet<number>,
): T {
  const wasDeleted = (preference: CocktailPreferredBottle) => deleted.has(preference.bottleId);
  if (!deleted.size || !recipe.ingredients.some((line) => line.preferredBottles.some(wasDeleted)))
    return recipe;
  return {
    ...recipe,
    ingredients: recipe.ingredients.map((line) => ({
      ...line,
      preferredBottles: line.preferredBottles.filter((preference) => !wasDeleted(preference)),
    })),
  };
}

function forgetDeletedPreference(client: QueryClient, id: number) {
  const deleted = new Set([id]);
  client.setQueriesData<CocktailDetail>(
    { queryKey: qk.cocktails, predicate: ({ queryKey }) => queryKey.length === 2 },
    (recipe) => {
      const updated = recipe && withoutDeletedBottleLinks(recipe, deleted);
      return updated === recipe ? undefined : updated;
    },
  );
}

export function useDeleteBottle() {
  const client = useQueryClient();
  return useDeleteRecipeSource(async (id, options) => {
    const authenticated = readSessionToken() !== null;
    const generation = sessionGeneration;
    const stillCurrent = () =>
      (readSessionToken() !== null) === authenticated && generation === sessionGeneration;
    const result = await bottles.delete(id, options).catch((error: unknown) => {
      // Only a token-bearing 401 can end a login or refer to a rotated token.
      // A request sent after external logout can still report its own refusal.
      const current =
        authenticated && error instanceof ApiError && error.status === 401
          ? endedCurrentSession(error)
          : stillCurrent();
      if (!current) throw new CancelledError();
      throw error;
    });
    if (!stillCurrent()) throw new CancelledError();
    // Even an empty impact can hide a removed preference. Forced deletions
    // already refresh every recipe through useForcedDelete.
    if (!options.force && result.deleted) {
      bottleDeletions(client).confirm(id);
      forgetDeletedPreference(client, id);
      refresh(client, { queryKey: qk.cocktails });
    }
    return result;
  });
}
