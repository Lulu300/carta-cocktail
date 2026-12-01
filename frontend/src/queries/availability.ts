import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { availability as availabilityApi } from '../services/api';
import type { CocktailAvailability } from '../types';
import { qk } from './keys';

// Apart from queries/cocktails.ts: the public menu shows the stock to a signed-in admin, and
// this read alone keeps the cocktail mutations (and their toasts) out of the guests' first load.

interface AvailabilityQueryOptions {
  /** False skips the request, e.g. for a guest who may not read stock levels. */
  enabled?: boolean;
}

/** Availability of every cocktail, keyed by cocktail id. */
export function useCocktailsAvailability({
  enabled = true,
}: AvailabilityQueryOptions = {}): UseQueryResult<Record<number, CocktailAvailability>, Error> {
  return useQuery({
    queryKey: qk.availability,
    queryFn: ({ signal }) => availabilityApi.getAllCocktails(signal),
    enabled,
  });
}
