import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useUnsavedChanges } from '../../../hooks/useUnsavedChanges';
import { useBottleDeletions } from '../../../queries/bottles';
import type { Cocktail, CocktailAvailability, CocktailDetail, CocktailInput } from '../../../types';
import {
  useCreateCocktail,
  useSetCreatedCocktailData,
  useUpdateCocktail,
  useUploadCocktailImage,
} from '../../../queries/cocktails';
import PageContainer from '../PageContainer';
import { isConfirmedRefusal } from '../menus/compositionVersion';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Field from '../../ui/Field';
import Input from '../../ui/Input';
import Textarea from '../../ui/Textarea';
import ToggleSwitch from '../../ui/ToggleSwitch';
import CocktailMenus from './CocktailMenus';
import ImagePicker from './ImagePicker';
import IngredientsFields from './IngredientsFields';
import InstructionsFields from './InstructionsFields';
import TagList from './TagList';
import {
  EMPTY_COCKTAIL_FORM,
  cocktailFormSchema,
  fieldsToRefresh,
  fromCocktail,
  sameRecipe,
  toCocktailInput,
  withoutDeletedPreferences,
  type CocktailFormValues,
  type ValidCocktailForm,
} from './cocktailFormSchema';
import type { RecipeLists } from './recipeLists';
import { useCocktailFormKey, type CocktailFormLocationState } from './useCocktailFormKey';
import { useErrorText } from './useErrorText';
import PageTitle from '../PageTitle';

const LIST_PATH = '/admin/cocktails';

interface CocktailEditorProps {
  /** The cocktail to edit, or undefined to create one. */
  cocktail?: CocktailDetail;
  detailReadAt?: number;
  availability?: CocktailAvailability;
  lists: RecipeLists;
}

interface RecipeSubmission {
  data: () => CocktailInput;
  sent: CocktailFormValues;
  deleted: ReadonlySet<number>;
}

interface SavedRecipe {
  saved: Cocktail;
  deleted: ReadonlySet<number>;
}

// useDeleteBottle already checks the login of each DELETE. A paused write
// needs every removal confirmed on this client before it actually dispatches,
// even if the editor unmounts or the login changes after validation.
function trackSubmission(deletions: ReturnType<typeof useBottleDeletions>) {
  const deleted = new Set<number>();
  let unsubscribe: (() => void) | undefined = deletions.subscribe((id) => {
    if (id !== undefined) deleted.add(id);
  });
  function stop() {
    unsubscribe?.();
    unsubscribe = undefined;
  }
  function afterDispatch(id: number) {
    // The mounted editor also applies these removals to its draft. An older
    // save or photo response must not restore them in the baseline or cache.
    if (!unsubscribe) deleted.add(id);
  }
  return { deleted, afterDispatch, stop };
}

interface FailedUpdate {
  sent: CocktailFormValues;
  unconfirmed: boolean;
  removed: boolean;
}

function useRecipeForm(values: CocktailFormValues | undefined, detailReadAt?: number) {
  const deletions = useBottleDeletions();
  const [savedValues, setSavedValues] = useState<CocktailFormValues>();
  const [completed, setCompleted] = useState<SavedRecipe>();
  const [removals, setRemovals] = useState(0);
  const previous = useRef(values ?? EMPTY_COCKTAIL_FORM);
  const failedSubmission = useRef<FailedUpdate | undefined>(undefined);
  const lastRead = useRef(detailReadAt);
  const [awaitingRead, setAwaitingRead] = useState(false);
  const submission = useRef<ReturnType<typeof trackSubmission> | null>(null);
  const form = useForm<CocktailFormValues, unknown, ValidCocktailForm>({
    resolver: zodResolver(cocktailFormSchema),
    defaultValues: values ?? EMPTY_COCKTAIL_FORM,
  });
  const { getValues, setValue, reset, resetDefaultValues } = form;
  const { isSubmitting } = form.formState;

  useLayoutEffect(
    () =>
      deletions.subscribe((id) => {
        if (id === undefined) return;
        submission.current?.afterDispatch(id);
        const deleted = new Set([id]);
        const failed = failedSubmission.current;
        if (failed) {
          failed.sent = withoutDeletedPreferences(failed.sent, deleted);
          failed.removed = true;
        }
        const current = getValues();
        const updated = withoutDeletedPreferences(current, deleted);
        let removed = false;
        updated.ingredients.forEach((row, index) => {
          const original = current.ingredients[index];
          if (!original || original === row) return;
          if (row.preferredBottleIds !== original.preferredBottleIds) {
            setValue(`ingredients.${index}.preferredBottleIds`, row.preferredBottleIds);
            removed = true;
          }
          if (row.storedLine !== original.storedLine)
            setValue(`ingredients.${index}.storedLine`, row.storedLine);
        });
        if (removed) setRemovals((count) => count + 1);
        // A reset would remount every field array and lose keyboard focus.
        const baseline = withoutDeletedPreferences(previous.current, deleted);
        // Removing the last draft-only preference must not answer an open
        // exit question if the PUT could have saved different values.
        if (
          removed &&
          failed?.unconfirmed &&
          sameRecipe(updated, baseline) &&
          !sameRecipe(failed.sent, updated)
        )
          setAwaitingRead(true);
        if (baseline === previous.current && current === updated) return;
        previous.current = baseline;
        setSavedValues((saved) => saved && baseline);
        resetDefaultValues(previous.current);
      }),
    [deletions, getValues, setValue, resetDefaultValues],
  );

  useEffect(() => {
    // A refetch can see the write before its response, even if the response
    // is lost. Wait for the outcome before applying any refreshed fields.
    if (isSubmitting || savedValues || !values) return;
    // Filtering the cache locally invalidates it. Only a fresh read can
    // confirm an unchanged recipe, even when Query shares the same object.
    const refreshed = detailReadAt !== undefined && lastRead.current !== detailReadAt;
    if (refreshed) lastRead.current = detailReadAt;
    const failed = failedSubmission.current;
    const unchanged = sameRecipe(previous.current, values);
    if (unchanged && !refreshed) return;
    failedSubmission.current = undefined;
    setAwaitingRead(false);
    if (unchanged) return;
    const original = previous.current;
    previous.current = values;
    if (!failed?.removed) {
      reset(values, { keepDirtyValues: true });
      return;
    }
    // A full reset would also remount edited rows and drop keyboard focus.
    const fields = fieldsToRefresh(original, failed.sent, getValues(), values);
    for (const key of fields) setValue(key, values[key]);
    resetDefaultValues(values);
  }, [
    values,
    reset,
    savedValues,
    isSubmitting,
    getValues,
    setValue,
    resetDefaultValues,
    detailReadAt,
  ]);

  function recordFailure(error: unknown, { sent, deleted }: RecipeSubmission) {
    const unconfirmed = !isConfirmedRefusal(error);
    // A DELETE already in flight can finish after the PUT fails. Keep the
    // first unresolved click through a refused retry, even across removals.
    if (!values || savedValues || (!unconfirmed && !deleted.size)) return;
    failedSubmission.current ??= {
      sent: withoutDeletedPreferences(sent, deleted),
      unconfirmed,
      removed: deleted.size > 0,
    };
  }

  function acceptSaved(saved: Cocktail, { sent, deleted }: RecipeSubmission) {
    failedSubmission.current = undefined;
    const confirmed = withoutDeletedPreferences(fromCocktail(saved), deleted);
    previous.current = confirmed;
    setSavedValues(confirmed);
    // A fresh stock read may already have allowed a new choice with the same id.
    reset(confirmed, {
      keepDirtyValues: false,
      keepValues: !sameRecipe(withoutDeletedPreferences(sent, deleted), getValues()),
    });
  }

  // Keep collecting confirmations until the effect that seeds the created detail.
  useEffect(() => {
    if (completed) submission.current = null;
  }, [completed]);

  async function submit(
    event: FormEvent<HTMLFormElement>,
    save: (snapshot: RecipeSubmission) => Promise<Cocktail | undefined>,
  ) {
    // The disabled button cannot stop a second click before the next render.
    event.preventDefault();
    if (submission.current) return;
    // Validation is asynchronous. Keep confirmations for this submission
    // even if a fresh stock read has already replaced the old choices.
    const sent = structuredClone(getValues());
    const pending = trackSubmission(deletions);
    const { deleted } = pending;
    submission.current = pending;
    let saved: Cocktail | undefined;
    try {
      await form.handleSubmit(async (valid) => {
        const data = () => {
          pending.stop();
          return toCocktailInput(withoutDeletedPreferences(valid, deleted));
        };
        saved = await save({ data, deleted, sent });
      })(event);
    } finally {
      pending.stop();
      if (saved) setCompleted({ saved, deleted });
      else submission.current = null;
    }
  }

  return {
    form,
    removals,
    submit,
    completed,
    acceptSaved,
    recordFailure,
    awaitingRead: !savedValues && awaitingRead,
    baseline: savedValues ?? values ?? EMPTY_COCKTAIL_FORM,
  };
}

export default function CocktailEditor({
  cocktail,
  detailReadAt,
  availability,
  lists,
}: CocktailEditorProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const errorText = useErrorText();
  const create = useCreateCocktail();
  const update = useUpdateCocktail();
  const uploadImage = useUploadCocktailImage();
  const setCreatedCocktailData = useSetCreatedCocktailData();
  const formKey = useCocktailFormKey();
  const offeredHelpId = useId();
  const [imageFile, setImageFile] = useState<File | null>(null);
  // This keyed editor can still receive a submit before history returns to its entry.
  const recipeId = useRef(cocktail?.id);

  // A refetch of the cocktail resets the form, but keeps what the admin has changed.
  const values = useMemo(() => (cocktail ? fromCocktail(cocktail) : undefined), [cocktail]);
  const { form, removals, submit, completed, acceptSaved, baseline, recordFailure, awaitingRead } =
    useRecipeForm(values, detailReadAt);
  const {
    control,
    register,
    formState: { errors, isSubmitting },
  } = form;
  const draft = useWatch({ control, compute: (values) => ({ ...values }) });
  const recipeChanged = awaitingRead || !sameRecipe(draft, baseline);
  const guard = useUnsavedChanges(recipeChanged, draft);
  useUnsavedChanges(imageFile !== null, imageFile);

  // Run after dirty flags have committed, and never from a departed editor's
  // late response. A newer draft (or a failed upload) stays in this form.
  const finishSave = useEffectEvent(({ saved, deleted }: SavedRecipe) => {
    const showList = !recipeChanged && !imageFile && !guard?.hasDrafts();
    if (showList) void navigate(LIST_PATH);
    if (cocktail) return;

    // The lazy list may still be loading when Back or a new edit cancels
    // the departure. Only replace the creation entry if it is still active.
    setCreatedCocktailData(saved, deleted);
    const state: CocktailFormLocationState = { formKey };
    const edit = () => void navigate(`${LIST_PATH}/${saved.id}`, { replace: true, state });
    if (guard) guard.preserveDraft(edit);
    else if (!showList) edit();
  });
  useEffect(() => {
    if (completed) finishSave(completed);
  }, [completed]);

  /** Saves the recipe, then the picked image. Each mutation shows its own error toast. */
  const saveRecipe = async (snapshot: RecipeSubmission) => {
    const { data } = snapshot;
    let saved: Cocktail;
    try {
      const id = recipeId.current;
      saved =
        id === undefined ? await create.mutateAsync(data) : await update.mutateAsync({ id, data });
      recipeId.current = saved.id;
    } catch (error) {
      recordFailure(error, snapshot);
      return;
    }
    acceptSaved(saved, snapshot);
    if (imageFile) {
      try {
        const uploaded = await uploadImage.mutateAsync({ id: saved.id, file: imageFile });
        saved = { ...saved, imagePath: uploaded.imagePath };
        setImageFile((current) => (current === imageFile ? null : current));
      } catch {
        // Keep the picked image so the next save retries it on the existing recipe.
      }
    }
    return saved;
  };

  return (
    <PageContainer width="form">
      <PageTitle className="mb-1">{cocktail ? t('cocktails.edit') : t('cocktails.add')}</PageTitle>
      {/* Recipes have no translations (decision of 2026-12-01): say so where they are written. */}
      <p className="mb-6 text-sm text-fg-muted">{t('cocktails.writtenLanguage')}</p>

      <FormProvider {...form}>
        {/* The schema validates, with messages placed on each field and row. */}
        <form noValidate onSubmit={(event) => submit(event, saveRecipe)} className="space-y-6">
          <Card className="space-y-4">
            <Field label={t('cocktails.name')} error={errorText(errors.name)} required>
              <Input {...register('name')} />
            </Field>
            <Field label={t('cocktails.description')}>
              <Textarea rows={3} className="resize-none" {...register('description')} />
            </Field>
            <Field label={t('cocktails.notes')}>
              <Textarea rows={2} className="resize-none" {...register('notes')} />
            </Field>
            <Field label={t('cocktails.tags')}>
              <Input placeholder={t('cocktails.tagsPlaceholder')} {...register('tags')} />
            </Field>
            <TagList tags={draft.tags} />
            <div className="space-y-1">
              <Controller
                control={control}
                name="isAvailable"
                render={({ field }) => (
                  <ToggleSwitch
                    checked={field.value}
                    onChange={field.onChange}
                    label={t('cocktails.offeredToGuests')}
                    aria-describedby={offeredHelpId}
                  />
                )}
              />
              <p id={offeredHelpId} className="text-xs text-fg-muted">
                {t('cocktails.offeredToGuestsHelp')}
              </p>
            </div>
            {cocktail && <CocktailMenus menus={cocktail.menus} />}
          </Card>

          <ImagePicker imagePath={cocktail?.imagePath ?? null} onChange={setImageFile} />
          <div role="status" className="text-sm text-fg empty:sr-only">
            {removals > 0 && <p key={removals}>{t('cocktails.preferenceRemoved')}</p>}
          </div>
          <IngredientsFields lists={lists} availability={availability} />
          <InstructionsFields />

          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => navigate(LIST_PATH)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={isSubmitting || uploadImage.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </FormProvider>
    </PageContainer>
  );
}
