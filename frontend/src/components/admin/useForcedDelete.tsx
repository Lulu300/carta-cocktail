import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { CancelledError, type QueryKey } from '@tanstack/react-query';
import { useConfirm } from '../../contexts/ConfirmContext';
import {
  useCreateUpdateMutations,
  type CreateUpdateMutations,
  type CrudMutationsOptions,
} from '../../queries/crud';
import { useInvalidateAfterWrite } from '../../queries/invalidate';
import {
  describeCancelledDeletion,
  describeMutationError,
  readDeletionImpact,
} from '../../queries/deletionImpact';
import { qk } from '../../queries/keys';
import type { DeleteOptions } from '../../services/api';
import type { DeletionImpact, DeletionResponse } from '../../types';
import { toast } from '../ui/ToastStore';
import DeletionImpactList from './DeletionImpactList';

interface ForcedDeleteOptions {
  /** The `delete` method of the resource in `services/api.ts`. */
  deleteItem: (id: number, options: DeleteOptions) => Promise<DeletionResponse>;
  /** Queries of the page, refreshed after any deletion. */
  invalidates: QueryKey[];
  /** i18n key of the success toast. */
  deletedMessage: string;
}

// A forced deletion removes recipe lines, and a category its bottles: whatever
// shows a recipe, its availability or the stock is out of date.
const FORCED_DELETION_KEYS = [
  qk.cocktails,
  qk.availability,
  qk.shortages,
  qk.bottles,
  qk.categories,
  qk.menus,
];

/** "Category deleted", and after a forced deletion "Category deleted: 2 bottles deleted, 3 cocktails changed." */
function describeDeletion(
  t: TFunction,
  deletedMessage: string,
  { cocktails, bottles }: DeletionImpact,
): string {
  const changes: string[] = [];
  if (bottles.length > 0)
    changes.push(t('deletion.forced.bottlesDeleted', { count: bottles.length }));
  if (cocktails.length > 0)
    changes.push(t('deletion.forced.cocktailsChanged', { count: cocktails.length }));
  if (changes.length === 0) return t(deletedMessage);
  return t('deletion.forced.summary', { deleted: t(deletedMessage), changes: changes.join(', ') });
}

function forcedDeletionWarning(t: TFunction, { cocktails, bottles }: DeletionImpact): string {
  const parts: string[] = [];
  if (cocktails.length > 0) parts.push(t('deletion.forced.recipesWarning'));
  if (bottles.length > 0) parts.push(t('deletion.forced.bottlesWarning'));
  parts.push(t('deletion.forced.final'));
  return parts.join(' ');
}

/** The box names every change the admin accepts: recipes changed, bottles deleted, or both. */
function acknowledgeKey({ cocktails, bottles }: DeletionImpact): string {
  if (bottles.length === 0) return 'deletion.forced.acknowledgeRecipes';
  if (cocktails.length === 0) return 'deletion.forced.acknowledgeBottles';
  return 'deletion.forced.acknowledgeRecipesAndBottles';
}

/** The item to delete; its name titles the dialog that offers to delete it anyway. */
export interface DeletedItem {
  id: number;
  name: string;
}

/**
 * Deletes an item. When the backend refuses because recipes or bottles use it,
 * lists them, with the menus the deletion changes, and offers to delete anyway,
 * once the admin has ticked that they accept the changes. Cancelling deletes
 * nothing: a neutral toast says so and keeps the list, so the admin can fix the
 * recipes first.
 */
export function useForcedDelete({
  deleteItem,
  invalidates,
  deletedMessage,
}: ForcedDeleteOptions): (item: DeletedItem) => Promise<void> {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const invalidateQueries = useInvalidateAfterWrite();

  const confirmForcedDeletion = (name: string, impact: DeletionImpact) =>
    confirm({
      title: t('deletion.forced.title', { name }),
      message: forcedDeletionWarning(t, impact),
      details: <DeletionImpactList impact={impact} />,
      acknowledgeLabel: t(acknowledgeKey(impact)),
      confirmLabel: t('deletion.forced.confirm'),
      tone: 'danger',
    });

  const remove = async (id: number, force: boolean) => {
    const { impact } = await deleteItem(id, { force });
    toast.success(describeDeletion(t, deletedMessage, impact));
    // Pages pass the shared qk constants, so the same key is the same array.
    const forcedKeys = FORCED_DELETION_KEYS.filter((key) => !invalidates.includes(key));
    invalidateQueries(force ? [...invalidates, ...forcedKeys] : invalidates);
  };

  return async ({ id, name }) => {
    try {
      await remove(id, false);
    } catch (error) {
      if (error instanceof CancelledError) return;
      const impact = readDeletionImpact(error);
      // Only a refusal that lists what uses the item can be forced, not another conflict.
      if (!impact) {
        toast.error(describeMutationError(error, t));
        return;
      }
      if (!(await confirmForcedDeletion(name, impact))) {
        toast.info(describeCancelledDeletion(t, impact));
        return;
      }
      try {
        await remove(id, true);
      } catch (forcedError) {
        if (forcedError instanceof CancelledError) return;
        toast.error(describeMutationError(forcedError, t));
      }
    }
  };
}

interface ForcedDeleteCrudOptions<Input, Entity> extends CrudMutationsOptions<Input, Entity> {
  api: CrudMutationsOptions<Input, Entity>['api'] & {
    delete(id: number, options: DeleteOptions): Promise<DeletionResponse>;
  };
  /** i18n keys of the success toasts. */
  messages: { created: string; updated: string; deleted: string };
}

/**
 * Like `useCrudMutations`, but `remove` lists what uses the item and offers to
 * delete anyway (see `useForcedDelete`). The same queries are refreshed by
 * every mutation, so a page declares them once.
 */
export function useForcedDeleteCrudMutations<Input, Entity = unknown>(
  options: ForcedDeleteCrudOptions<Input, Entity>,
): CreateUpdateMutations<Input, Entity> & { remove: (item: DeletedItem) => Promise<void> } {
  const { api, messages } = options;
  const { create, update } = useCreateUpdateMutations(options, messages);
  const remove = useForcedDelete({
    deleteItem: api.delete,
    invalidates: [options.key, ...(options.invalidates ?? [])],
    deletedMessage: messages.deleted,
  });

  return { create, update, remove };
}
