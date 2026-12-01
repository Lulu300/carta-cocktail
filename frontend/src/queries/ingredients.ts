import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { ingredients as ingredientsApi } from '../services/api';
import type { Ingredient, IngredientListItem } from '../types';
import { useEntityMutation, type EntityMutation } from './crud';
import { qk } from './keys';

/** The ingredients, each with the cocktails that use it. */
export function useIngredients(): UseQueryResult<IngredientListItem[], Error> {
  return useQuery({
    queryKey: qk.ingredients,
    queryFn: ({ signal }) => ingredientsApi.list(signal),
  });
}

/** Creates an ingredient from its name alone, e.g. while writing a recipe. */
export function useCreateIngredient(): EntityMutation<string, Ingredient> {
  return useEntityMutation({
    mutationFn: (name: string) => ingredientsApi.create({ name }),
    invalidates: [qk.ingredients],
    successMessage: 'ingredients.created',
    ignoreWhilePending: true,
  });
}
