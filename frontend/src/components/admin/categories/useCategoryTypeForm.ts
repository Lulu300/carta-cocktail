import { useLayoutEffect, useRef, type FormEvent } from 'react';
import { categoryTypes as categoryTypesApi } from '../../../services/api';
import type { CategoryType } from '../../../types';
import { qk } from '../../../queries/keys';
import { useEntityMutation } from '../../../queries/crud';
import {
  buildNameTranslations,
  toTranslationForm,
  type TranslationForm,
} from '../../../utils/translations';
import { tidyName } from '../../../utils/invisibleCharacters';
import { useEntityForm } from '../useEntityForm';

export interface CategoryTypeForm {
  name: string;
  color: string;
  translations: TranslationForm;
}

interface CategoryTypeChanges {
  color: string;
  nameTranslations: Record<string, string> | null;
}

const DEFAULT_COLOR = 'gray';

// Categories, bottles and shortages show the type with its name and color.
const REFRESHED_KEYS = [qk.categoryTypes, qk.categories, qk.bottles, qk.shortages];

function toCategoryTypeForm(categoryType?: CategoryType): CategoryTypeForm {
  return {
    name: categoryType?.name ?? '',
    color: categoryType?.color || DEFAULT_COLOR,
    translations: toTranslationForm(categoryType?.nameTranslations),
  };
}

/**
 * Form of the category types manager: it creates a type, or edits the one
 * picked in the list (its name is its key and cannot change).
 */
export function useCategoryTypeForm() {
  const typeForm = useEntityForm(toCategoryTypeForm, true);
  const { form, editing } = typeForm;
  const editedName = useRef(editing?.name);
  useLayoutEffect(() => {
    editedName.current = editing?.name;
  }, [editing]);

  const create = useEntityMutation<CategoryTypeChanges & { name: string }>({
    mutationFn: (data) => categoryTypesApi.create(data),
    invalidates: REFRESHED_KEYS,
    errorFeedback: 'dialog',
    successMessage: 'categoryTypes.created',
    ignoreWhilePending: true,
  });
  const update = useEntityMutation<CategoryTypeChanges & { name: string }>({
    mutationFn: ({ name, ...changes }) => categoryTypesApi.update(name, changes),
    invalidates: REFRESHED_KEYS,
    errorFeedback: 'dialog',
    successMessage: 'categoryTypes.updated',
    updateResource: qk.categoryTypes,
    submissionId: editing?.name,
    ignoreWhilePending: true,
  });
  const remove = useEntityMutation<string>({
    mutationFn: (name) => categoryTypesApi.delete(name),
    invalidates: REFRESHED_KEYS,
    errorFeedback: 'dialog',
    successMessage: 'categoryTypes.deleted',
    ignoreWhilePending: true,
  });

  const save = editing ? update : create;
  const deleting = remove.isPending ? remove.variables : undefined;

  const open = (item?: CategoryType) => {
    if (remove.isError) remove.reset();
    typeForm.open(item);
  };
  const resetForm = () => open();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (remove.isSubmitting) return;
    if (remove.isError) remove.reset();
    const changes = {
      color: form.color,
      nameTranslations: buildNameTranslations(form.translations),
    };
    if (editing) {
      update.mutate({ name: editing.name, ...changes }, { onSuccess: resetForm });
      return;
    }
    // Tidied as the backend stores it, after the upper case, which can decompose a letter: a name
    // of spaces or invisible characters is not sent
    const name = tidyName(form.name.toUpperCase());
    if (name) create.mutate({ name, ...changes }, { onSuccess: resetForm });
  };

  return {
    ...typeForm,
    open,
    submit,
    resetForm,
    isSubmitting: remove.isSubmitting || save.isSubmitting,
    deleting,
    saving: save.isPending || (deleting !== undefined && editing?.name === deleting),
    detach: save.reset,
    remove: (name: string) => {
      if (save.isError) save.reset();
      remove.mutate(name, {
        onSuccess: () => {
          // The user may have picked a different type while the DELETE ran.
          if (editedName.current === name) resetForm();
        },
      });
    },
    // After confirmation the manager is still modal, including for a failed deletion.
    mutation: remove.isSubmitting || remove.isError ? remove : save,
  };
}
