import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, type QueryKey, type UseMutationResult } from '@tanstack/react-query';
import { toast } from '../components/ui/ToastStore';
import { useInvalidateQueries } from './invalidate';
import { describeMutationError } from './deletionImpact';

interface EntityMutationOptions<Variables, Result> {
  mutationFn: (variables: Variables) => Promise<Result>;
  /** Queries that show the changed data: refreshed after a success. */
  invalidates: QueryKey[];
  /** Queries a refusal proves out of date, refreshed after that failure. None by default. */
  invalidatesOnError?: (error: Error) => QueryKey[];
  /** i18n key of the success toast. Left out when the page already shows the change, e.g. a toggle. */
  successMessage?: string;
  /** i18n key added to the error toast of an item in use, e.g. what to change before deleting it. */
  inUseHint?: string;
  /**
   * Ignores a call while the previous one is in flight, for a form submission.
   * Its button is only disabled once React re-renders, which TanStack Query
   * schedules after the event: a fast double click would otherwise send twice.
   */
  ignoreWhilePending?: boolean;
  /** A modal shows the refusal itself because the page behind it is inert. */
  errorFeedback?: 'toast' | 'dialog';
}

/** `Result` is what the request returns, e.g. the created entity. */
export type EntityMutation<Variables, Result = unknown> = UseMutationResult<
  Result,
  Error,
  Variables
>;

/**
 * A mutation that refreshes the given queries and reports its outcome in a toast by default.
 * Only `mutate` honours `ignoreWhilePending`: `mutateAsync` is TanStack Query's own.
 */
export function useEntityMutation<Variables, Result = unknown>({
  mutationFn,
  invalidates,
  invalidatesOnError,
  successMessage,
  inUseHint,
  ignoreWhilePending = false,
  errorFeedback,
}: EntityMutationOptions<Variables, Result>): EntityMutation<Variables, Result> {
  const { t } = useTranslation();
  const invalidateQueries = useInvalidateQueries();
  const inFlight = useRef(false);

  const mutation = useMutation<Result, Error, Variables>({
    mutationFn,
    onSuccess: () => {
      if (successMessage) toast.success(t(successMessage));
      invalidateQueries(invalidates);
    },
    onError: (error) => {
      if (errorFeedback !== 'dialog')
        toast.error(describeMutationError(error, t, inUseHint && t(inUseHint)));
      if (invalidatesOnError) invalidateQueries(invalidatesOnError(error));
    },
  });

  // Reset detaches this form from a pending request. Only the current request
  // may unlock a new submission, so release the guard in its observer callback.
  const resetMutation = mutation.reset;
  const reset = useCallback(() => {
    inFlight.current = false;
    resetMutation();
  }, [resetMutation]);

  const mutate: EntityMutation<Variables, Result>['mutate'] = (...args) => {
    if (!ignoreWhilePending) return mutation.mutate(...args);
    if (inFlight.current) return;
    inFlight.current = true;
    const options = args[1];
    args[1] = {
      ...options,
      onSettled: (...result) => {
        inFlight.current = false;
        options?.onSettled?.(...result);
      },
    };
    mutation.mutate(...args);
  };

  return { ...mutation, mutate, reset };
}

interface CrudApi<Input, Entity> {
  create(data: Input): Promise<Entity>;
  update(id: number, data: Partial<Input>): Promise<unknown>;
}

export interface UpdateVariables<Input> {
  id: number;
  data: Partial<Input>;
}

export interface CrudMutationsOptions<Input, Entity> {
  key: QueryKey;
  /** Only the create/edit form is modal. Deletion still reports on the page. */
  formErrorFeedback?: 'toast' | 'dialog';
  api: CrudApi<Input, Entity>;
  /** Other queries that show this entity, e.g. the cocktail availability. */
  invalidates?: QueryKey[];
}

/** `Entity` is what a creation returns, e.g. to open the new item. */
export interface CreateUpdateMutations<Input, Entity> {
  create: EntityMutation<Input, Entity>;
  update: EntityMutation<UpdateVariables<Input>>;
}

/** Messages are the i18n keys of the success toasts; `updated` is left out when the page never updates. */
export function useCreateUpdateMutations<Input, Entity>(
  { key, api, invalidates = [], formErrorFeedback }: CrudMutationsOptions<Input, Entity>,
  messages: { created: string; updated?: string },
): CreateUpdateMutations<Input, Entity> {
  const refreshed = [key, ...invalidates];

  const create = useEntityMutation<Input, Entity>({
    mutationFn: (data) => api.create(data),
    invalidates: refreshed,
    successMessage: messages.created,
    ignoreWhilePending: true,
    errorFeedback: formErrorFeedback,
  });
  const update = useEntityMutation<UpdateVariables<Input>>({
    mutationFn: ({ id, data }) => api.update(id, data),
    invalidates: refreshed,
    successMessage: messages.updated,
    ignoreWhilePending: true,
    errorFeedback: formErrorFeedback,
  });

  return { create, update };
}

interface SimpleDeleteOptions<Input, Entity> extends CrudMutationsOptions<Input, Entity> {
  api: CrudApi<Input, Entity> & { delete(id: number): Promise<unknown> };
  /** i18n keys of the success toasts, and of the hint shown when a deletion is refused because the item is in use. */
  messages: { created: string; updated?: string; deleted: string; inUse?: string };
}

/** Create, update and delete mutations of an admin list page, the deletion being refused while the item is in use. */
export function useCrudMutations<Input, Entity = unknown>(
  options: SimpleDeleteOptions<Input, Entity>,
): CreateUpdateMutations<Input, Entity> & { remove: EntityMutation<number> } {
  const { api, messages } = options;
  const { create, update } = useCreateUpdateMutations(options, messages);
  const remove = useEntityMutation<number>({
    mutationFn: (id) => api.delete(id),
    invalidates: [options.key, ...(options.invalidates ?? [])],
    successMessage: messages.deleted,
    inUseHint: messages.inUse,
  });

  return { create, update, remove };
}
