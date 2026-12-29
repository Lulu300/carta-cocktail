import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { availability as availabilityApi } from '../services/http';
import type { CocktailAvailability } from '../types';
import { availabilityKey } from './publicKeys';

// A module of its own: the public menu reads it, and must not load the mutations of
// queries/cocktails.ts (useMutation and the deletion messages) with it.

interface AvailabilityQueryOptions {
  /** False skips the request, e.g. for a guest who may not read stock levels. */
  enabled?: boolean;
}

/** Availability of every cocktail, keyed by cocktail id. */
export function useCocktailsAvailability({
  enabled = true,
}: AvailabilityQueryOptions = {}): UseQueryResult<Record<number, CocktailAvailability>, Error> {
  return useQuery({
    queryKey: availabilityKey,
    queryFn: ({ signal }) => availabilityApi.getAllCocktails(signal),
    enabled,
  });
}
