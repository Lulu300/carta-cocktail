import { useLayoutEffect, useRef, useState } from 'react';
import {
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseQueryResult,
} from '@tanstack/react-query';
import { cocktails as cocktailsApi } from '../services/api';
import { readForeignPreferences } from '../services/importErrors';
import type { Cocktail, CocktailDetail, CocktailInput, CocktailRow } from '../types';
import { useEntityMutation, type EntityMutation } from './crud';
import { withoutDeletedBottleLinks } from './invalidate';
import { qk } from './keys';

// qk.cocktails is the prefix of every qk.cocktail(id): one key refreshes the list and the recipes.
// Units, ingredients and shortages list the recipes that use them.
const RECIPE_KEYS = [qk.cocktails, qk.availability, qk.shortages, qk.units, qk.ingredients];
const EXISTING_RECIPE_KEYS = [...RECIPE_KEYS, qk.menus];

export function useCocktails(): UseQueryResult<Cocktail[], Error> {
  return useQuery({ queryKey: qk.cocktails, queryFn: ({ signal }) => cocktailsApi.list(signal) });
}

/** One cocktail; nothing is requested without an id, e.g. on the creation form. */
export function useCocktail(id: number | undefined): UseQueryResult<CocktailDetail, Error> {
  return useQuery({
    queryKey: qk.cocktail(id ?? 0),
    queryFn: ({ signal }) => cocktailsApi.get(id as number, signal),
    enabled: id !== undefined,
  });
}

// Like useBottleReads, count reads when they start. A GET already in flight
// at dispatch cannot settle a lost PUT. Local cache edits are not reads.
export function useCocktailReads(detail?: CocktailDetail) {
  const cache = useQueryClient().getQueryCache();
  const id = detail?.id;
  const started = useRef(0);
  const [last, setLast] = useState<{ data: unknown; number: number }>();
  useLayoutEffect(() => {
    if (id === undefined) return;
    const query = cache.find({ queryKey: qk.cocktail(id) });
    return cache.subscribe((event) => {
      if (event.type !== 'updated' || event.query !== query) return;
      if (event.action.type === 'fetch') started.current++;
      if (event.action.type === 'success' && !event.action.manual)
        setLast({ data: query.state.data, number: started.current });
    });
  }, [cache, id]);
  // The cache can notify before the form receives the new detail.
  return { started, completed: last && last.data === detail ? last.number : 0 };
}

/**
 * Caches a cocktail the server just created, so its page shows it without loading.
 * A new cocktail is on no menu yet.
 */
export function useSetCreatedCocktailData() {
  const queryClient = useQueryClient();
  return (cocktail: Cocktail, deleted: ReadonlySet<number>) =>
    queryClient.setQueryData<CocktailDetail>(qk.cocktail(cocktail.id), {
      ...withoutDeletedBottleLinks(cocktail, deleted),
      menus: [],
    });
}

/**
 * A preferred bottle refused for its category was moved since the bottles were read, in another
 * tab for instance. Only that list is read again: the form keeps what the admin typed.
 */
function staleAfterRefusal(error: Error): QueryKey[] {
  const isBottleMoved = readForeignPreferences(error).length > 0;
  return isBottleMoved ? [qk.bottles] : [];
}

// Offline mutations can wait after validation. Resolve the validated snapshot
// at dispatch so intervening deletions are reflected in the one request.
type RecipeWrite = CocktailInput | (() => CocktailInput);
const atDispatch = (data: RecipeWrite) => (typeof data === 'function' ? data() : data);

export function useCreateCocktail(): EntityMutation<RecipeWrite, Cocktail> {
  return useEntityMutation({
    mutationFn: (data: RecipeWrite) => cocktailsApi.create(atDispatch(data)),
    invalidates: RECIPE_KEYS,
    invalidatesOnError: staleAfterRefusal,
    successMessage: 'cocktails.created',
  });
}

interface CocktailUpdate {
  id: number;
  /** The full recipe: the update only writes the fields it receives. */
  data: RecipeWrite;
}

export function useUpdateCocktail(): EntityMutation<CocktailUpdate, Cocktail> {
  return useEntityMutation({
    mutationFn: ({ id, data }: CocktailUpdate) => cocktailsApi.update(id, atDispatch(data)),
    invalidates: EXISTING_RECIPE_KEYS,
    invalidatesOnError: staleAfterRefusal,
    successMessage: 'cocktails.updated',
  });
}

interface ImageUpload {
  id: number;
  file: File;
}

export function useUploadCocktailImage(): EntityMutation<ImageUpload, CocktailRow> {
  return useEntityMutation({
    mutationFn: ({ id, file }: ImageUpload) => cocktailsApi.uploadImage(id, file),
    invalidates: [qk.cocktails],
  });
}

export function useDeleteCocktail(): EntityMutation<number> {
  return useEntityMutation({
    mutationFn: (id: number) => cocktailsApi.delete(id),
    invalidates: EXISTING_RECIPE_KEYS,
    successMessage: 'cocktails.deleted',
  });
}
