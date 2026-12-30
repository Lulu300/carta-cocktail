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
  useCocktailReads,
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
  changedRecipeFields,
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
  availability?: CocktailAvailability;
  lists: RecipeLists;
}

interface RecipeSubmission {
  data: () => CocktailInput;
  sent: CocktailFormValues;
  deleted: ReadonlySet<number>;
  after: number;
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
  changed: Set<keyof CocktailFormValues>;
  unconfirmed?: CocktailFormValues | 'multiple';
  removed: boolean;
  after: number;
}

// Keep a single possible write until a read settles it. If two lost PUTs
// disagree, neither can vouch for the current draft.
function possibleWrite(prior: FailedUpdate['unconfirmed'], sent: CocktailFormValues) {
  if (prior === 'multiple' || (prior && !sameRecipe(prior, sent))) return 'multiple';
  return sent;
}

function differsFromDraft(
  draft: CocktailFormValues,
  lost: FailedUpdate['unconfirmed'],
  writing?: CocktailFormValues,
) {
  return (
    lost === 'multiple' ||
    (lost && !sameRecipe(lost, draft)) ||
    (writing && !sameRecipe(writing, draft))
  );
}

function useRecipeForm(cocktail?: CocktailDetail) {
  const values = useMemo(() => (cocktail ? fromCocktail(cocktail) : undefined), [cocktail]);
  const { started, completed: read } = useCocktailReads(cocktail);
  const deletions = useBottleDeletions();
  const [savedValues, setSavedValues] = useState<CocktailFormValues>();
  const [completed, setCompleted] = useState<SavedRecipe>();
  const [removals, setRemovals] = useState(0);
  const previous = useRef(values ?? EMPTY_COCKTAIL_FORM);
  const failedSubmission = useRef<FailedUpdate | undefined>(undefined);
  const writing = useRef<CocktailFormValues | undefined>(undefined);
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
        if (writing.current) writing.current = withoutDeletedPreferences(writing.current, deleted);
        const failed = failedSubmission.current;
        if (failed) {
          if (failed.unconfirmed && failed.unconfirmed !== 'multiple')
            failed.unconfirmed = withoutDeletedPreferences(failed.unconfirmed, deleted);
          failed.removed = true;
        }
        const current = getValues();
        const updated = withoutDeletedPreferences(current, deleted);
        const baseline = withoutDeletedPreferences(previous.current, deleted);
        if (baseline === previous.current && current === updated) return;
        // Check before setValue mutates the rows returned by getValues.
        // Removing the last difference on either side must not answer an
        // exit question while a PUT could have saved different values.
        if (
          !sameRecipe(current, previous.current) &&
          sameRecipe(updated, baseline) &&
          differsFromDraft(updated, failed?.unconfirmed, writing.current)
        )
          setAwaitingRead(true);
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
        previous.current = baseline;
        setSavedValues((saved) => saved && baseline);
        resetDefaultValues(previous.current);
      }),
    [deletions, getValues, setValue, resetDefaultValues],
  );

  useEffect(() => {
    // A refetch can see the write before its response, even if the response
    // is lost. Wait for the outcome before applying any refreshed fields.
    if (isSubmitting || !values) return;
    const failed = failedSubmission.current;
    if (failed && read <= failed.after) return;
    if (savedValues && !failed) return;
    failedSubmission.current = undefined;
    setAwaitingRead(false);
    setSavedValues(undefined);
    const original = previous.current;
    if (sameRecipe(original, values)) return;
    previous.current = values;
    if (!failed?.removed) {
      reset(values, { keepDirtyValues: true });
      return;
    }
    // A full reset would also remount edited rows and drop keyboard focus.
    const fields = fieldsToRefresh(original, failed.changed, getValues(), values);
    for (const key of fields) setValue(key, values[key]);
    resetDefaultValues(values);
  }, [values, reset, savedValues, isSubmitting, getValues, setValue, resetDefaultValues, read]);

  function recordFailure(error: unknown, { sent, deleted, after }: RecipeSubmission) {
    writing.current = undefined;
    if (!values) return;
    const refused = isConfirmedRefusal(error);
    if (refused && !failedSubmission.current?.unconfirmed) {
      setAwaitingRead(false);
      if (!failedSubmission.current && !deleted.size) return;
    }
    // Keep at most one mark per field across retries. A refused retry
    // cannot settle an earlier lost response or move its read boundary.
    const filtered = withoutDeletedPreferences(sent, deleted);
    const failed: FailedUpdate = (failedSubmission.current ??= {
      changed: new Set(),
      removed: false,
      after,
    });
    for (const key of changedRecipeFields(previous.current, filtered)) failed.changed.add(key);
    if (deleted.size) failed.removed = true;
    if (!refused) {
      failed.unconfirmed = possibleWrite(failed.unconfirmed, filtered);
      failed.after = after;
    }
  }

  function acceptSaved(saved: Cocktail, { sent, deleted }: RecipeSubmission) {
    writing.current = undefined;
    failedSubmission.current = undefined;
    setAwaitingRead(false);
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
        const snapshot: RecipeSubmission = {
          sent,
          deleted,
          after: 0,
          data() {
            pending.stop();
            snapshot.after = started.current;
            writing.current = withoutDeletedPreferences(sent, deleted);
            return toCocktailInput(withoutDeletedPreferences(valid, deleted));
          },
        };
        saved = await save(snapshot);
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
    awaitingRead,
    baseline: savedValues ?? values ?? EMPTY_COCKTAIL_FORM,
  };
}

export default function CocktailEditor({ cocktail, availability, lists }: CocktailEditorProps) {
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
  const { form, removals, submit, completed, acceptSaved, baseline, recordFailure, awaitingRead } =
    useRecipeForm(cocktail);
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
