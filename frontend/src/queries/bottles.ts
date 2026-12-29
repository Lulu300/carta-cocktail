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
  let generation = sessionGeneration;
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

  // The client and mounted fields can outlive a login. Keep subscribers
  // together and discard only the old login's stock exclusions.
  function syncSession() {
    readSessionToken();
    if (generation === sessionGeneration) return;
    generation = sessionGeneration;
    if (excluded.size) replaceExclusions(new Set());
  }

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
    get generation() {
      return generation;
    },
    syncSession,
    subscribe(notify: (deletedId?: number) => void) {
      syncSession();
      if (!listeners.size) window.addEventListener('storage', syncSession);
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
        if (!listeners.size) window.removeEventListener('storage', syncSession);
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
  };
}

const deletions = new WeakMap<QueryClient, ReturnType<typeof createDeletions>>();

function storeFor(client: QueryClient) {
  let current = deletions.get(client);
  if (!current) {
    current = createDeletions(client);
    deletions.set(client, current);
  }
  return current;
}

export function bottleDeletions(client: QueryClient) {
  const store = storeFor(client);
  store.syncSession();
  return store;
}

export function useBottleDeletions() {
  return storeFor(useQueryClient());
}
