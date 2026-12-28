import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { DeleteOptions } from '../services/api';
import type { DeletionResponse } from '../types';
import { qk } from './keys';

/** Refreshes every query shown under one of the given keys. */
export function useInvalidateQueries(): (keys: QueryKey[]) => void {
  const queryClient = useQueryClient();
  return (keys) => {
    for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
  };
}

// Only an update changes the names embedded in existing recipes. The CRUD
// helpers handle the list itself on every write, even after the page unmounts.
export function useCatalogUpdate<Input, Result>(
  update: (id: number, data: Input) => Promise<Result>,
  source: typeof qk.categories | typeof qk.ingredients | typeof qk.units,
) {
  const invalidate = useInvalidateQueries();
  const client = useQueryClient();
  return async (id: number, data: Input) => {
    const result = await update(id, data);
    // A unit's conversion factor also affects the servings shown in shortages.
    invalidate(source === qk.units ? [qk.cocktails, qk.shortages] : [qk.cocktails]);
    // Menu details embed the recipe. Only categories also appear on removed
    // bottles. Leave the final read of an active composition to its queue.
    void client.invalidateQueries({
      queryKey: qk.menus,
      predicate: ({ queryKey }) => {
        const id = queryKey[1];
        return (
          typeof id === 'number' &&
          (source === qk.categories || queryKey.length === 2) &&
          !client.isMutating({ mutationKey: qk.menu(id) })
        );
      },
    });
    return result;
  };
}

/** A forced deletion can remove the last line using a unit. A refusal changes nothing. */
export function useDeleteRecipeSource(
  remove: (id: number, options: DeleteOptions) => Promise<DeletionResponse>,
) {
  const invalidate = useInvalidateQueries();
  return async (id: number, options: DeleteOptions) => {
    const result = await remove(id, options);
    if (result.impact.cocktails.length) invalidate([qk.units]);
    return result;
  };
}
