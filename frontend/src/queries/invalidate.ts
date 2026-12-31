import { useState } from 'react';
import {
  CancelledError,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryFilters,
  type QueryKey,
} from '@tanstack/react-query';
import { hasPendingMenuChanges } from '../components/admin/menus/useMenuMutation';
import { ApiError, bottles, type DeleteOptions } from '../services/api';
import { endedCurrentSession } from '../services/http';
import { readSessionToken, sessionGeneration } from '../services/sessionToken';
import type {
  Cocktail,
  CocktailDetail,
  CocktailPreferredBottle,
  DeletionResponse,
  SourceDeletionResponse,
} from '../types';
import { bottleDeletions } from './bottles';
import { qk } from './keys';

// Invalidation alone can reuse a first request started before the write.
// Cancel it even if the viewer left. Only active queries will read again.
function refresh(client: QueryClient, filters: QueryFilters) {
  // Silent cancellation lets an active fetchQuery caller (stock review)
  // follow the replacement promise instead of receiving reverted data.
  void client.cancelQueries({ ...filters, fetchStatus: 'fetching' }, { silent: true });
  return client.invalidateQueries(filters);
}

function refreshMenus(client: QueryClient, scope: 'all' | 'details' | 'withExclusions') {
  void refresh(client, {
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

function invalidateAfterWrite(client: QueryClient, keys: QueryKey[]) {
  for (const queryKey of keys) {
    if (queryKey === qk.menus) refreshMenus(client, 'all');
    else void refresh(client, { queryKey });
  }
}

/** Successful writes supersede reads already started on another page. */
export function useInvalidateAfterWrite(): (keys: QueryKey[]) => void {
  const client = useQueryClient();
  return (keys) => invalidateAfterWrite(client, keys);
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
export function useDeleteRecipeSource<Deletion extends DeletionResponse>(
  remove: (id: number, options: DeleteOptions) => Promise<Deletion>,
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
      if (!recipe) return;
      const updated = withoutDeletedBottleLinks(recipe, deleted);
      const recipeVersion = bottleDeletions(client).followRecipe(recipe.recipeVersion);
      if (recipeVersion !== recipe.recipeVersion) return { ...updated, recipeVersion };
      return updated === recipe ? undefined : updated;
    },
  );
}

// A forced deletion removes recipe lines, and a category its bottles. Even
// an ordinary bottle deletion can affect all these views through preferences.
export const FORCED_DELETION_KEYS = [
  qk.cocktails,
  qk.availability,
  qk.shortages,
  qk.bottles,
  qk.categories,
  qk.menus,
];

function markStale(client: QueryClient, queryKey: QueryKey) {
  void client.cancelQueries({ queryKey });
  void client.invalidateQueries({ queryKey, refetchType: 'none' });
}

// An ordinary deletion also writes to the detail cache. Only a successful GET
// can settle the previous login's invalidation, even if its data is identical.
const previousDetails = new WeakMap<Query, symbol>();

function waitForRecipeReads(client: QueryClient, recipes: Query[]) {
  const pending = new Set(recipes.filter((query) => !previousDetails.has(query)));
  if (!pending.size) return;
  const marker = Symbol();
  for (const query of pending) previousDetails.set(query, marker);
  const stop = client.getQueryCache().subscribe((event) => {
    if (!pending.has(event.query)) return;
    const read =
      event.type === 'updated' && event.action.type === 'success' && !event.action.manual;
    if (!read && event.type !== 'removed') return;
    previousDetails.delete(event.query);
    pending.delete(event.query);
    if (!pending.size) stop();
  });
}

export function usePreviousLoginDetail(id: number | undefined) {
  const client = useQueryClient();
  // Capture this once per form. A later invalidation must never unmount a draft.
  const [opening] = useState(() => {
    if (id === undefined) return;
    const query = client.getQueryCache().find({ queryKey: qk.cocktail(id) });
    if (!query) return;
    const marker = previousDetails.get(query);
    if (marker) return { query, marker };
  });
  return opening !== undefined && previousDetails.get(opening.query) === opening.marker;
}

// Only the new login's reads can change its data. A stock update could hide a
// checked preference before the mounted editor has received its own recipe.
async function refreshAfterLoginChange(client: QueryClient, changedRecipes: boolean) {
  const details: QueryFilters = {
    queryKey: qk.cocktails,
    predicate: ({ queryKey }) => queryKey.length === 2,
  };
  const recipes = client.getQueryCache().findAll(details);
  waitForRecipeReads(client, recipes);
  const keys: QueryKey[] = [...FORCED_DELETION_KEYS];
  if (changedRecipes) keys.push(qk.units);
  if (readSessionToken() === null) {
    for (const key of keys) markStale(client, key);
    return;
  }
  const login = sessionGeneration;
  const active = recipes.filter((recipe) => recipe.isActive());
  if (!active.length) return invalidateAfterWrite(client, keys);

  markStale(client, qk.bottles);
  invalidateAfterWrite(
    client,
    keys.filter((key) => key !== qk.bottles && key !== qk.cocktails),
  );
  void refresh(client, { queryKey: qk.cocktails, exact: true });
  await refresh(client, details);
  if (readSessionToken() === null || sessionGeneration !== login) return;
  if (active.some((recipe) => previousDetails.has(recipe))) return;
  void refresh(client, { queryKey: qk.bottles });
}

export function useDeleteBottle() {
  const client = useQueryClient();
  return useDeleteRecipeSource<SourceDeletionResponse>(async (id, options) => {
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
    if (!stillCurrent()) {
      if (result.deleted) void refreshAfterLoginChange(client, result.impact.cocktails.length > 0);
      throw new CancelledError();
    }
    // Even an empty impact can hide a removed preference. Forced deletions
    // already refresh every recipe through useForcedDelete.
    if (!options.force && result.deleted) {
      bottleDeletions(client).confirm(id, result.recipes);
      forgetDeletedPreference(client, id);
      void refresh(client, { queryKey: qk.cocktails });
    }
    return result;
  });
}
