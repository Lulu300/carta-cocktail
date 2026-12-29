import { useMemo } from 'react';
import {
  queryOptions,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { bottles as bottlesApi, type BottleStock } from '../services/api';
import { readSessionToken, sessionGeneration } from '../services/sessionToken';
import type { Bottle } from '../types';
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
  let excluded = new Set<number>();
  let stop: (() => void) | undefined;

  function watchStock() {
    const stock = cache.find({ queryKey: qk.bottles });
    if (!stock) return;
    // Like useBottleReads, count from dispatch. A second DELETE may finish
    // between dispatch and delivery, even if both reads have identical data.
    let atStart: ReadonlySet<number> = new Set();
    stop = cache.subscribe((event) => {
      if (event.query !== stock) return;
      if (event.type === 'removed') excluded = new Set();
      else if (event.type === 'updated') {
        if (event.action.type === 'fetch') atStart = excluded;
        if (event.action.type !== 'success' || event.action.manual) return;
        excluded = new Set([...excluded].filter((id) => !atStart.has(id)));
      } else return;
      if (!excluded.size) {
        stop?.();
        stop = undefined;
      }
      listeners.forEach((notify) => notify());
    });
  }

  return {
    generation: sessionGeneration,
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
    confirm(id: number) {
      if (!stop) watchStock();
      if (stop) excluded = new Set(excluded).add(id);
      listeners.forEach((notify) => notify(id));
    },
    dispose: () => stop?.(),
  };
}

const deletions = new WeakMap<QueryClient, ReturnType<typeof createDeletions>>();

export function bottleDeletions(client: QueryClient) {
  // The client survives sign-out. Observe replacements from other tabs too.
  readSessionToken();
  let current = deletions.get(client);
  if (current?.generation !== sessionGeneration) {
    current?.dispose();
    current = createDeletions(client);
    deletions.set(client, current);
  }
  return current;
}

export function useBottleDeletions() {
  const client = useQueryClient();
  return useMemo(() => bottleDeletions(client), [client]);
}
