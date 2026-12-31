import {
  queryOptions,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { bottles as bottlesApi, type BottleStock } from '../services/api';
import type { Bottle, RecipeChange } from '../types';
import { qk } from './keys';

const stockQuery = queryOptions({
  queryKey: qk.bottles,
  queryFn: ({ signal }) => bottlesApi.list(signal),
});

/** The bottles with the version of their stock, always read together. */
export function useBottleStock(): UseQueryResult<BottleStock, Error> {
  return useQuery(stockQuery);
}

export function useBottles(): UseQueryResult<Bottle[], Error> {
  return useQuery({ ...stockQuery, select: (stock) => stock.bottles });
}

// A read begun before the write, or the usual 30 s cache, cannot settle a lost response.
// Offline, let the read fail so the wizard can offer a manual refresh.
export async function refreshBottleStock(client: QueryClient) {
  await client.cancelQueries({ queryKey: qk.bottles });
  return client.fetchQuery({ ...stockQuery, staleTime: 0, retry: false, networkMode: 'always' });
}

// Keep confirmations separate from the stock/version pair. A manual stock
// write would also look like a completed reference read to the import wizard.
function createDeletions(client: QueryClient) {
  const listeners = new Set<(deletedId?: number) => void>();
  const cache = client.getQueryCache();
  /** The version each deletion gave a recipe, by the version it replaced. */
  const versions = new Map<string, string>();
  let excluded = new Set<number>();
  let stop: (() => void) | undefined;

  function replaceExclusions(next: Set<number>) {
    excluded = next;
    if (!excluded.size) {
      stop?.();
      stop = undefined;
    }
    listeners.forEach((notify) => notify());
  }

  // The client may retain the same stale list across logins. A token
  // replacement does not renew the stock or make old choices safe.
  function watchStock() {
    const stock = cache.find({ queryKey: qk.bottles });
    if (!stock) return;
    // Like useBottleReads, count from dispatch. A second DELETE may finish
    // between dispatch and delivery, even if both reads have identical data.
    let atStart: ReadonlySet<number> = new Set();
    stop = cache.subscribe((event) => {
      if (event.query !== stock) return;
      if (event.type === 'removed') replaceExclusions(new Set());
      else if (event.type === 'updated') {
        if (event.action.type === 'fetch') atStart = excluded;
        if (event.action.type !== 'success' || event.action.manual) return;
        replaceExclusions(new Set([...excluded].filter((id) => !atStart.has(id))));
      }
    });
  }

  return {
    subscribe(notify: (deletedId?: number) => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    getSnapshot: (): ReadonlySet<number> => excluded,
    currentChoice(id: number) {
      if (excluded.has(id)) return;
      return client.getQueryData(stockQuery.queryKey)?.bottles.find((bottle) => bottle.id === id);
    },
    /**
     * The version of a recipe after the deletions confirmed here, for a copy without the deleted
     * bottles. A deletion made on a version this copy never had leaves it: the recipe also
     * changed elsewhere, and the server must refuse what is made from it (task C-102).
     */
    followRecipe<Version extends string | undefined>(version: Version): Version | string {
      let current: Version | string = version;
      for (let next; current && (next = versions.get(current));) current = next;
      return current;
    },
    /** A backup undid the deletion: this version is the stored one again. */
    forgetChangeOf(version: string) {
      versions.delete(version);
    },
    confirm(id: number, recipes: readonly RecipeChange[] = []) {
      for (const recipe of recipes) versions.set(recipe.previousVersion, recipe.version);
      if (!stop) watchStock();
      if (stop) excluded = new Set(excluded).add(id);
      listeners.forEach((notify) => notify(id));
    },
  };
}

const deletions = new WeakMap<QueryClient, ReturnType<typeof createDeletions>>();

export function bottleDeletions(client: QueryClient) {
  let current = deletions.get(client);
  if (!current) {
    current = createDeletions(client);
    deletions.set(client, current);
  }
  return current;
}

export function useBottleDeletions() {
  return bottleDeletions(useQueryClient());
}
