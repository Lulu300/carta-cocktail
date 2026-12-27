import {
  queryOptions,
  useQuery,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { bottles as bottlesApi, type BottleStock } from '../services/api';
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
