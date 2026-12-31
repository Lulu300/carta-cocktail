import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Controller, FormProvider, useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useUnsavedChanges } from '../../../hooks/useUnsavedChanges';
import { useBottleDeletions } from '../../../queries/bottles';
import { isStaleRecipe, readUnknownReferences } from '../../../services/importErrors';
import type {
  Cocktail,
  CocktailAvailability,
  CocktailDetail,
  CocktailInput,
  UpdatedCocktail,
} from '../../../types';
import {
  currentLogin,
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
import RecipeConflictAlert from './RecipeConflictAlert';
import TagList from './TagList';
import {
  EMPTY_COCKTAIL_FORM,
  changedRecipeFields,
  cocktailFormSchema,
  fieldsToRefresh,
  fromCocktail,
  refusedPreferences,
  recipeFields,
  sameField,
  sameRecipe,
  toCocktailInput,
  withoutDeletedPreferences,
  withoutRowPreferences,
  type CocktailFormValues,
  type IdentifiedRows,
  type IngredientRowValues,
  type RefusedRows,
  type ValidCocktailForm,
} from './cocktailFormSchema';
import {
  savesSameRecipe,
  withSavedFields,
  type RecipeConflict,
  type RecipeField,
} from './recipeConflict';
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
  /** The last read of the cocktail failed: what the form shows may be outdated. */
  hasReadFailed?: boolean;
  onReread?: () => void;
}

/** The rows as they were when Save was clicked, and the login that sent them. */
interface SentRows extends IdentifiedRows {
  login: number;
}

interface RecipeSubmission {
  id: number | undefined;
  /** The version the draft comes from, then the one sent. */
  version: string | undefined;
  data: () => CocktailInput;
  sent: CocktailFormValues;
  rows: SentRows;
  deleted: ReadonlySet<number>;
  after: number;
}

/** A creation, or an update: it always sends a version, and so gets the next one. */
type SavedCocktail = Cocktail | UpdatedCocktail;

interface SavedRecipe {
  saved: SavedCocktail;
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

function filterWrites(
  deleted: ReadonlySet<number>,
  pending?: RecipeSubmission,
  failed?: FailedUpdate,
) {
  if (pending) pending.sent = withoutDeletedPreferences(pending.sent, deleted);
  if (!failed) return;
  if (failed.unconfirmed && failed.unconfirmed !== 'multiple')
    failed.unconfirmed = withoutDeletedPreferences(failed.unconfirmed, deleted);
  failed.removed = true;
}

// A success owns the reference until another failed update can be settled.
function canRefresh(read: number, saved: boolean, failed?: FailedUpdate) {
  return failed ? read > failed.after : !saved;
}

/**
 * Whether a newer recipe can replace the one the draft comes from without asking: it holds
 * nothing the admin has not seen. Nothing was typed, or it is the recipe the form holds, sent, or
 * started from.
 */
function canTakeOver(
  draft: CocktailFormValues,
  original: CocktailFormValues,
  latest: CocktailFormValues,
  failed?: FailedUpdate,
) {
  if (!failed && sameRecipe(draft, original)) return true;
  const seen = [draft, original];
  if (failed?.unconfirmed && failed.unconfirmed !== 'multiple') seen.push(failed.unconfirmed);
  return seen.some((recipe) => savesSameRecipe(recipe, latest));
}

interface RecipeRead {
  draft: CocktailFormValues;
  /** The recipe the draft was made from. */
  original: CocktailFormValues;
  latest: CocktailFormValues;
  failed?: FailedUpdate;
  number: number;
  /** An answer with a version this page had already left. */
  isOutdated: boolean;
  isNewer: boolean;
  /** The first read since the server refused the version of the draft. */
  isAfterRefusal: boolean;
  /** The reference is a save, not a read. */
  isSaved: boolean;
}

/**
 * What a read brings to the form: a recipe to `compare` with the draft first, one to `accept`,
 * nothing it does not already have (`known`), or a `mixed` answer. One version holds one recipe:
 * the lines of a newer one, read with the version of the draft, would hide the change from the
 * admin if they became its reference. The next save tells about it.
 */
function judgeRead(read: RecipeRead): 'compare' | 'accept' | 'known' | 'mixed' {
  const { isOutdated, isNewer, failed } = read;
  if (!isOutdated && !canTakeOver(read.draft, read.original, read.latest, failed))
    return isNewer || read.isAfterRefusal ? 'compare' : 'mixed';
  const canAccept = !isOutdated && canRefresh(read.number, read.isSaved && !isNewer, failed);
  return canAccept ? 'accept' : 'known';
}

interface AutomaticRemoval {
  result: CocktailFormValues;
  revision: CocktailFormValues;
}

// Keep an accepted departure only for the exact result of an automatic
// removal. An edit before or after it must still cancel that departure.
function draftRevision(draft: CocktailFormValues, removal?: AutomaticRemoval) {
  return removal && sameRecipe(removal.result, draft) ? removal.revision : draft;
}

interface SessionRefusals extends RefusedRows {
  login: number;
}

/** What a login was told is never shown to the next one. */
function refusalsOf(login: number, previous: SessionRefusals): SessionRefusals {
  return previous.login === login ? previous : { ...previous, rows: new Map(), login };
}

/**
 * The preferred bottles the server refused, tied to the rows that sent them. Kept apart from the
 * form values, they change neither what the admin chose nor the exit question.
 */
function useRefusedPreferences({
  getValues,
  setValue,
}: Pick<UseFormReturn<CocktailFormValues>, 'getValues' | 'setValue'>) {
  // Null once the editor is left: a late refusal then has no row to go to.
  const rowIds = useRef<readonly string[]>(null);
  const [refusal, setRefusal] = useState<SessionRefusals>(() => ({
    rows: new Map(),
    attempt: 0,
    login: currentLogin(),
  }));

  // Another tab can sign out or in while the editor stays open.
  useEffect(() => {
    const check = () => {
      const login = currentLogin();
      setRefusal((previous) => refusalsOf(login, previous));
    };
    window.addEventListener('storage', check);
    return () => window.removeEventListener('storage', check);
  }, []);

  /**
   * A box unticked during the save left the loaded line as it was: nothing had confirmed the
   * removal yet. The refusal does, so a defect of that line can still be saved as is.
   */
  function confirmRemovals(rowId: string, ids: ReadonlySet<number>) {
    const index = rowIds.current?.indexOf(rowId) ?? -1;
    const row = getValues('ingredients')[index];
    if (!row) return;
    const removed = new Set([...ids].filter((id) => !row.preferredBottleIds.includes(id)));
    const { storedLine } = withoutRowPreferences(row, removed);
    if (storedLine !== row.storedLine) setValue(`ingredients.${index}.storedLine`, storedLine);
  }

  return {
    rowIds,
    refusal,
    identify: (rows: readonly IngredientRowValues[]): SentRows => ({
      ids: rowIds.current ?? [],
      rows,
      login: currentLogin(),
    }),
    record(error: unknown, sent: SentRows) {
      if (!rowIds.current) return;
      const login = currentLogin();
      // A late answer to the previous login neither marks nor dates anything.
      if (sent.login !== login) {
        setRefusal((previous) => refusalsOf(login, previous));
        return;
      }
      const draft = { ids: rowIds.current, rows: getValues('ingredients') };
      const named = refusedPreferences(readUnknownReferences(error), sent, draft);
      named.forEach((ids, rowId) => confirmRemovals(rowId, ids));
      setRefusal((previous) => {
        const known = refusalsOf(login, previous);
        const attempt = known.attempt + 1;
        // A failure that does not name a bottle refused before leaves it to an earlier attempt.
        const rows = new Map(known.rows);
        for (const [rowId, ids] of named) {
          const bottles = new Map(rows.get(rowId));
          ids.forEach((id) => bottles.set(id, attempt));
          rows.set(rowId, bottles);
        }
        return { rows, attempt, login };
      });
    },
    clear: () => setRefusal((previous) => ({ ...previous, rows: new Map() })),
  };
}

/**
 * The version of the recipe the draft comes from (task C-102). It only moves with what the form
 * holds: a save, a deletion this client made, or a newer recipe the form took over.
 */
function useDraftVersion(initial: string | undefined) {
  const current = useRef(initial);
  // Versions are opaque: only having left one tells that a slow read brings it back.
  const left = useRef(new Set<string>());
  const moveTo = useCallback((next: string | undefined) => {
    // A backend older than this page sends none.
    if (next === undefined || next === current.current) return false;
    if (current.current !== undefined) left.current.add(current.current);
    current.current = next;
    return true;
  }, []);
  const readmit = useCallback((version: string) => left.current.delete(version), []);
  return { current, left, moveTo, readmit };
}

function useRecipeForm(cocktail: CocktailDetail | undefined, onReread: () => void) {
  // The POST can finish before history restores and replaces the creation entry.
  const recipeId = useRef(cocktail?.id);
  const values = useMemo(() => (cocktail ? fromCocktail(cocktail) : undefined), [cocktail]);
  const { started, settled, completed: read, sameLogin } = useCocktailReads(cocktail);
  const readAgain = useEffectEvent(onReread);
  const deletions = useBottleDeletions();
  const {
    current: version,
    left: leftVersions,
    moveTo,
    readmit,
  } = useDraftVersion(cocktail?.recipeVersion);
  const [followed, setFollowed] = useState(0);
  const [conflict, setConflict] = useState<RecipeConflict>();
  // Set by a refusal to the last read before it, until a later one shows what the recipe became.
  const [staleAfter, setStaleAfter] = useState<number>();
  const [baseline, setBaseline] = useState(values ?? EMPTY_COCKTAIL_FORM);
  // Only an accepted detail can become the exit reference. Two removals
  // may arrive before React renders the first, so update the ref in sync.
  const accepted = useRef({ values: baseline, original: baseline, saved: false });
  const acceptReference = useCallback(
    (values: CocktailFormValues, saved: boolean, original = values) => {
      accepted.current = { values, saved, original };
      setBaseline(values);
    },
    [],
  );
  const [completed, setCompleted] = useState<SavedRecipe>();
  const [removals, setRemovals] = useState(0);
  const failedSubmission = useRef<FailedUpdate | undefined>(undefined);
  const writing = useRef<RecipeSubmission | undefined>(undefined);
  const [awaitingRead, setAwaitingRead] = useState(false);
  const submission = useRef<ReturnType<typeof trackSubmission> | null>(null);
  const form = useForm<CocktailFormValues, unknown, ValidCocktailForm>({
    resolver: zodResolver(cocktailFormSchema),
    defaultValues: values ?? EMPTY_COCKTAIL_FORM,
  });
  const { getValues, setValue, reset, resetDefaultValues } = form;
  const { isSubmitting } = form.formState;
  const refusals = useRefusedPreferences(form);
  const draft = useWatch({ control: form.control, compute: (values) => ({ ...values }) });
  const [automatic, setAutomatic] = useState<AutomaticRemoval>();
  const rememberRemoval = useEffectEvent(
    (current: CocktailFormValues, updated: CocktailFormValues) => {
      // getValues can already include an edit or another removal awaiting render.
      const before = sameRecipe(current, draft) ? draft : structuredClone(current);
      const result = structuredClone(updated);
      setAutomatic((previous) => ({ result, revision: draftRevision(before, previous) }));
    },
  );

  useLayoutEffect(
    () =>
      deletions.subscribe((id) => {
        if (id === undefined) return;
        submission.current?.afterDispatch(id);
        const deleted = new Set([id]);
        if (moveTo(deletions.followRecipe(version.current))) {
          setStaleAfter(undefined);
          setFollowed((count) => count + 1);
        }
        setConflict(
          (known) => known && { ...known, base: withoutDeletedPreferences(known.base, deleted) },
        );
        const pending = writing.current;
        const failed = failedSubmission.current;
        filterWrites(deleted, pending, failed);
        const current = getValues();
        const updated = withoutDeletedPreferences(current, deleted);
        const { values: reference, saved, original } = accepted.current;
        const filtered = withoutDeletedPreferences(reference, deleted);
        const defaults = withoutDeletedPreferences(original, deleted);
        if (filtered === reference && current === updated && defaults === original) return;
        if (updated !== current) rememberRemoval(current, updated);
        // Check before setValue mutates the rows returned by getValues.
        // Removing the last difference on either side must not answer an
        // exit question while a PUT could have saved different values.
        if (
          !sameRecipe(current, reference) &&
          sameRecipe(updated, filtered) &&
          differsFromDraft(updated, failed?.unconfirmed, pending?.sent)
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
        acceptReference(filtered, saved, defaults);
        resetDefaultValues(defaults);
      }),
    [deletions, getValues, setValue, resetDefaultValues, acceptReference, version, moveTo],
  );

  const refreshFields = useCallback(
    (original: CocktailFormValues, values: CocktailFormValues, failed?: FailedUpdate) => {
      if (sameRecipe(original, values)) return;
      if (!failed?.removed) {
        reset(values, { keepDirtyValues: true });
        return;
      }
      // A full reset would also remount edited rows and drop keyboard focus.
      const fields = fieldsToRefresh(original, failed.changed, getValues(), values);
      for (const key of fields) setValue(key, values[key]);
      resetDefaultValues(values);
    },
    [reset, getValues, setValue, resetDefaultValues],
  );

  useEffect(() => {
    if (!values || !cocktail) return;
    // A GET started after dispatch can already show the write. Use it for
    // exits, but keep the original for field comparisons until the outcome.
    const { original, saved } = accepted.current;
    if (isSubmitting) {
      if (writing.current && read > writing.current.after) acceptReference(values, false, original);
      return;
    }
    const failed = failedSubmission.current;
    const isAfterRefusal = staleAfter !== undefined && read > staleAfter;
    if (isAfterRefusal) {
      // The previous login may have read the recipe before a backup was restored.
      if (!sameLogin) {
        readAgain();
        return;
      }
      setStaleAfter(undefined);
      // The server has just refused the version of the draft: what it holds since then is the
      // recipe, even if a backup brought back a version left here, or undid a deletion.
      readmit(cocktail.recipeVersion);
      deletions.forgetChangeOf(cocktail.recipeVersion);
    }
    const isOutdated = leftVersions.current.has(cocktail.recipeVersion);
    const verdict = judgeRead({
      draft: getValues(),
      original,
      latest: values,
      failed,
      number: read,
      isOutdated,
      isNewer: !isOutdated && cocktail.recipeVersion !== version.current,
      isAfterRefusal,
      isSaved: saved,
    });
    if (verdict === 'mixed') return;
    if (verdict === 'compare') {
      // Nothing enters the draft before the admin compares. Exits compare
      // it with what is saved now.
      acceptReference(values, false, original);
      setAwaitingRead(false);
      setConflict({ latest: cocktail, base: original, sent: failed?.changed ?? new Set() });
      return;
    }
    setConflict(undefined);
    if (verdict === 'known') {
      // A refused PUT saved nothing. Compare exits with the last known
      // detail before releasing the guard, but keep the edits for the
      // next read. An older GET cannot settle a lost response.
      if (failed && !failed.unconfirmed) {
        if (!saved && !isOutdated) acceptReference(values, false, original);
        setAwaitingRead(false);
      }
      return;
    }
    failedSubmission.current = undefined;
    setAwaitingRead(false);
    moveTo(cocktail.recipeVersion);
    acceptReference(values, false);
    refreshFields(original, values, failed);
  }, [
    cocktail,
    values,
    acceptReference,
    isSubmitting,
    refreshFields,
    read,
    followed,
    getValues,
    version,
    leftVersions,
    moveTo,
    readmit,
    deletions,
    staleAfter,
    sameLogin,
  ]);

  /** Goes on from the recipe now saved, with its value for these fields. Nothing is sent. */
  function settleConflict(savedFields: readonly RecipeField[]) {
    if (!conflict) return;
    const saved = fromCocktail(conflict.latest);
    const current = getValues();
    const next = withSavedFields(current, saved, savedFields);
    failedSubmission.current = undefined;
    setAwaitingRead(false);
    setStaleAfter(undefined);
    setConflict(undefined);
    moveTo(conflict.latest.recipeVersion);
    acceptReference(saved, false);
    for (const field of recipeFields)
      if (!sameField(field, current, next)) setValue(field, next[field]);
    resetDefaultValues(saved);
  }

  function recordFailure(
    error: unknown,
    { id, version: sentVersion, sent, rows, deleted, after }: RecipeSubmission,
  ) {
    writing.current = undefined;
    refusals.record(error, rows);
    // A deletion confirmed since may already have explained the refusal. Any read still on its way
    // was cancelled for the one the refusal asked for.
    if (isStaleRecipe(error) && sentVersion === deletions.followRecipe(version.current))
      setStaleAfter(settled.current);
    if (id === undefined) return;
    const refused = isConfirmedRefusal(error);
    if (refused && !failedSubmission.current && !deleted.size) return;
    // Keep at most one mark per field across retries. A refused retry
    // cannot settle an earlier lost response or move its read boundary.
    const filtered = withoutDeletedPreferences(sent, deleted);
    const failed: FailedUpdate = (failedSubmission.current ??= {
      changed: new Set(),
      removed: false,
      after,
    });
    for (const key of changedRecipeFields(accepted.current.original, filtered))
      failed.changed.add(key);
    if (deleted.size) failed.removed = true;
    if (!refused) {
      failed.unconfirmed = possibleWrite(failed.unconfirmed, filtered);
      failed.after = after;
    }
  }

  function acceptSaved(saved: SavedCocktail, { sent, deleted }: RecipeSubmission) {
    recipeId.current = saved.id;
    writing.current = undefined;
    failedSubmission.current = undefined;
    refusals.clear();
    moveTo(deletions.followRecipe(saved.recipeVersion));
    setAwaitingRead(false);
    const confirmed = withoutDeletedPreferences(fromCocktail(saved), deleted);
    acceptReference(confirmed, true);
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
    save: (snapshot: RecipeSubmission) => Promise<SavedCocktail | undefined>,
  ) {
    // The disabled button cannot stop a second click before the next render.
    event.preventDefault();
    if (submission.current) return;
    // Validation is asynchronous. Keep confirmations for this submission
    // even if a fresh stock read has already replaced the old choices.
    const sent = structuredClone(getValues());
    const rows = refusals.identify(sent.ingredients);
    const pending = trackSubmission(deletions);
    const { deleted } = pending;
    submission.current = pending;
    let saved: SavedCocktail | undefined;
    try {
      await form.handleSubmit(async (valid) => {
        // A validated PUT can resume after departure. Protect later edits
        // while offline, but only count reads started after dispatch.
        const snapshot: RecipeSubmission = {
          id: recipeId.current,
          version: version.current,
          sent: withoutDeletedPreferences(sent, deleted),
          rows,
          deleted,
          after: Infinity,
          data() {
            pending.stop();
            snapshot.after = started.current;
            snapshot.version = deletions.followRecipe(snapshot.version);
            return toCocktailInput(withoutDeletedPreferences(valid, deleted));
          },
        };
        if (snapshot.id !== undefined) writing.current = snapshot;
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
    draft,
    revision: draftRevision(draft, automatic),
    removals,
    submit,
    completed,
    acceptSaved,
    recordFailure,
    awaitingRead,
    baseline,
    refusals,
    conflict,
    isStale: staleAfter !== undefined,
    settleConflict,
  };
}

export default function CocktailEditor({
  cocktail,
  availability,
  lists,
  hasReadFailed = false,
  onReread = () => undefined,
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
  const conflictAlert = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);

  // A refetch of the cocktail resets the form, but keeps what the admin has changed.
  const {
    form,
    draft,
    revision,
    removals,
    submit,
    completed,
    acceptSaved,
    baseline,
    recordFailure,
    awaitingRead,
    refusals,
    conflict,
    isStale,
    settleConflict,
  } = useRecipeForm(cocktail, onReread);
  const {
    control,
    register,
    formState: { errors, isSubmitting },
  } = form;
  const recipeChanged = awaitingRead || !sameRecipe(draft, baseline);
  const guard = useUnsavedChanges(recipeChanged, revision);
  useUnsavedChanges(imageFile !== null, imageFile);

  // Run after dirty flags have committed, and never from a departed editor's
  // late response. A newer draft (or a failed upload) stays in this form.
  const finishSave = useEffectEvent(({ saved, deleted }: SavedRecipe) => {
    const showList = !recipeChanged && !imageFile && !guard?.hasDrafts();
    if (showList) void navigate(LIST_PATH);
    if (cocktail) return;

    // The lazy list may still be loading when Back or a new edit cancels
    // the departure. Only replace the creation entry if it is still active.
    // Only a creation reaches this point: its answer is the whole recipe, version included.
    setCreatedCocktailData(saved as Cocktail, deleted);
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
    const { id, data } = snapshot;
    let saved: SavedCocktail;
    try {
      saved =
        id === undefined
          ? await create.mutateAsync(data)
          : await update.mutateAsync({
              id,
              data: () => ({ ...data(), recipeVersion: snapshot.version }),
            });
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

  const isRefused = conflict !== undefined || isStale;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (!isRefused) return submit(event, saveRecipe);
    // The server would refuse this version again: the admin must choose first.
    event.preventDefault();
    conflictAlert.current?.focus();
  }

  function settle(savedFields: readonly RecipeField[]) {
    settleConflict(savedFields);
    // The buttons of the alert are gone, and saving comes next.
    saveButton.current?.focus();
  }

  return (
    <PageContainer width="form">
      <PageTitle className="mb-1">{cocktail ? t('cocktails.edit') : t('cocktails.add')}</PageTitle>
      {/* Recipes have no translations (decision of 2026-12-01): say so where they are written. */}
      <p className="mb-6 text-sm text-fg-muted">{t('cocktails.writtenLanguage')}</p>

      <FormProvider {...form}>
        {/* The schema validates, with messages placed on each field and row. */}
        <form noValidate onSubmit={handleSubmit} className="space-y-6">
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
          <IngredientsFields
            lists={lists}
            availability={availability}
            rowIds={refusals.rowIds}
            refusal={refusals.refusal}
          />
          <InstructionsFields />

          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => navigate(LIST_PATH)}>
              {t('common.cancel')}
            </Button>
            <Button ref={saveButton} type="submit" loading={isSubmitting || uploadImage.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </FormProvider>
      {isRefused && (
        <RecipeConflictAlert
          ref={conflictAlert}
          conflict={conflict}
          draft={draft}
          hasReadFailed={hasReadFailed}
          onRetry={onReread}
          onResume={settle}
          onDiscard={() => settle(recipeFields)}
        />
      )}
    </PageContainer>
  );
}
