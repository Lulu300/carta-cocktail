import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CancelledError,
  useIsMutating,
  useMutation,
  useQueryClient,
  type QueryKey,
  type UseMutationResult,
} from '@tanstack/react-query';
import { toast } from '../components/ui/ToastStore';
import { useInvalidateAfterWrite, useInvalidateQueries } from './invalidate';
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
  /** Separate independent drafts or rows that share this hook. */
  submissionId?: string | number;
  /** An update still targets the same row if its editor remounts. */
  updateResource?: QueryKey;
  /** A modal shows the refusal itself because the page behind it is inert. */
  errorFeedback?: 'toast' | 'dialog';
}

/** `Result` is what the request returns, e.g. the created entity. */
export type EntityMutation<Variables, Result = unknown> = UseMutationResult<
  Result,
  Error,
  Variables
> & { isSubmitting: boolean };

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
  submissionId,
  updateResource,
  errorFeedback,
}: EntityMutationOptions<Variables, Result>): EntityMutation<Variables, Result> {
  const { t } = useTranslation();
  const invalidateQueries = useInvalidateQueries();
  const invalidateAfterWrite = useInvalidateAfterWrite();
  const client = useQueryClient();
  const instance = useId();
  // An observer reset detaches the old draft, but the write is still in the
  // mutation cache. Use the same filter for the button and for a double click
  // before React has rendered the disabled button.
  const filter = { mutationKey: [updateResource ?? instance, submissionId], exact: true };
  const isSubmitting = useIsMutating(filter) > 0;

  const mutation = useMutation<Result, Error, Variables>({
    mutationKey: filter.mutationKey,
    mutationFn,
    onSuccess: () => {
      if (successMessage) toast.success(t(successMessage));
      invalidateAfterWrite(invalidates);
    },
    onError: (error) => {
      if (error instanceof CancelledError) return;
      if (errorFeedback !== 'dialog')
        toast.error(describeMutationError(error, t, inUseHint && t(inUseHint)));
      if (invalidatesOnError) invalidateQueries(invalidatesOnError(error));
    },
  });

  const mutate: EntityMutation<Variables, Result>['mutate'] = (...args) => {
    if (ignoreWhilePending && client.isMutating(filter)) return;
    mutation.mutate(...args);
  };

  return { ...mutation, mutate, isSubmitting };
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
  editingId?: number;
  createDraft?: number;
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
  {
    key,
    api,
    invalidates = [],
    formErrorFeedback,
    editingId,
    createDraft,
  }: CrudMutationsOptions<Input, Entity>,
  messages: { created: string; updated?: string },
): CreateUpdateMutations<Input, Entity> {
  const refreshed = [key, ...invalidates];

  const create = useEntityMutation<Input, Entity>({
    mutationFn: (data) => api.create(data),
    invalidates: refreshed,
    successMessage: messages.created,
    submissionId: createDraft,
    ignoreWhilePending: true,
    errorFeedback: formErrorFeedback,
  });
  const update = useEntityMutation<UpdateVariables<Input>>({
    mutationFn: ({ id, data }) => api.update(id, data),
    invalidates: refreshed,
    successMessage: messages.updated,
    updateResource: key,
    submissionId: editingId,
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
