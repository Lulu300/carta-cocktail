import { queryOptions, useQuery, type UseQueryResult } from '@tanstack/react-query';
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
