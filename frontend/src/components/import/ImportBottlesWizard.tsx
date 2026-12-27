import { useLayoutEffect, useRef, type Dispatch, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useDiscardChanges } from '../../hooks/useUnsavedChanges';
import { useQueryClient } from '@tanstack/react-query';
import { checkPreview, confirmationShape } from './bottleImportResponses';
import { refreshBottleStock } from '../../queries/bottles';
import { ApiError, bottles as bottlesApi } from '../../services/api';
import { useCategories } from '../../queries/categories';
import { useCategoryTypes } from '../../queries/categoryTypes';
import { validationErrorMessage } from '../../utils/validationMessage';
import type {
  BottleCategoryResolution,
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  Category,
  CategoryType,
  BottleRowResolution,
} from '../../types';
import Button from '../ui/Button';
import WizardModal from './WizardModal';
import FileDropzone from './FileDropzone';
import { exceedsUploadLimit, MAX_BOTTLE_IMPORT_BYTES } from '../../utils/uploadLimits';
import BottleImportFormat from './BottleImportFormat';
import BottleImportRowErrors, {
  BottleImportRowWarnings,
  BottleImportUnreadableTranslations,
} from './BottleImportRowErrors';
import BottleImportCategoryStep from './BottleImportCategoryStep';
import BottleImportRowsStep from './BottleImportRowsStep';
import BottleImportConfirmStep, {
  BottleImportResult,
  BottleImportRecovery,
  StockNotice,
} from './BottleImportConfirmStep';
import {
  matchingStock,
  destinationsOutsidePreview,
  missingDestination,
  countCategoriesToResolve,
  countCategoriesWithoutType,
  countRowsLeftOut,
  countRowsWithoutCategory,
  isUnreadableTranslations,
  rowCategories,
} from './bottleImportResolutions';
import Alert from '../ui/Alert';
import {
  type BottleImportDraft,
  type BottleImportAction,
  type BottleImportState,
  hasBottleEdits,
  losesBottleDraft,
} from './importBottlesReducer';

type Step = BottleImportState['step'];
type DispatchAction = Dispatch<BottleImportAction>;

interface ImportBottlesWizardProps {
  session: [BottleImportState, DispatchAction];
  onClose: () => void;
  onImported?: () => void;
  onStockUncertain?: () => void;
}

const STEP_INDICATOR_INDEX: Partial<Record<Step, number>> = {
  upload: 0,
  previewing: 0,
  resolve: 1,
  confirm: 2,
  submitting: 2,
};

function useImportRequests(
  dispatch: DispatchAction,
  { onImported, onStockUncertain }: ImportBottlesWizardProps,
) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const submitting = useRef(false);

  async function preview(file: File) {
    dispatch({ type: 'preview' });
    try {
      dispatch({ type: 'previewed', preview: checkPreview(await bottlesApi.importPreview(file)) });
    } catch (error) {
      dispatch({
        type: 'previewFailed',
        error: error instanceof ApiError ? error.message : t('bottles.importWizard.previewError'),
      });
    }
  }

  async function refresh(rows: BottleImportPreviewResponse['bottles']) {
    onStockUncertain?.();
    try {
      const stock = await refreshBottleStock(client);
      dispatch({ type: 'refreshed', matches: matchingStock(rows, stock.bottles) });
    } catch {
      dispatch({ type: 'refreshFailed' });
    }
  }

  async function confirm({ preview, resolutions }: BottleImportDraft) {
    if (submitting.current) return;
    submitting.current = true;
    dispatch({ type: 'submit' });
    let result: BottleImportConfirmResponse;
    try {
      result = confirmationShape.parse(
        await bottlesApi.importConfirm({ payload: preview.payload, resolutions }),
      );
    } catch (error) {
      // The route rejects invalid or conflicting choices without writing. Authentication,
      // size and rate limits run before the route. Treat every other failure as uncertain.
      if (error instanceof ApiError && [400, 401, 409, 413, 429].includes(error.status)) {
        dispatch({ type: 'refused', error: validationErrorMessage(error) ?? error.message });
      } else {
        dispatch({ type: 'uncertain' });
        await refresh(preview.bottles);
      }
      return;
    } finally {
      submitting.current = false;
    }
    dispatch({ type: 'success', result });
    onImported?.();
  }

  async function review(draft: BottleImportDraft, categories: Category[]) {
    const { preview, resolutions } = draft;
    const include = draft.checked && destinationsOutsidePreview(preview, resolutions, categories);
    if (!include) {
      dispatch({ type: 'next' });
      return;
    }
    dispatch({ type: 'check' });
    try {
      const { bottles } = await refreshBottleStock(client);
      const matches = matchingStock(preview.bottles, bottles.filter(include));
      dispatch({ type: 'checked', draft, matches });
    } catch {
      dispatch({ type: 'checked', draft });
    }
  }

  return { preview, confirm, refresh, review };
}

interface RowsProps {
  draft: BottleImportDraft;
  existingCategories: Category[];
  categoryTypes: CategoryType[];
  dispatch: DispatchAction;
}

function Rows({
  draft: { preview, resolutions },
  existingCategories,
  categoryTypes,
  dispatch,
}: RowsProps) {
  const { t } = useTranslation();
  const updateCategory = (key: string, resolution: BottleCategoryResolution) => {
    dispatch({
      type: 'edit',
      resolutions: { ...resolutions, categories: { ...resolutions.categories, [key]: resolution } },
    });
  };
  const updateRow = (index: string, resolution: BottleRowResolution) => {
    dispatch({
      type: 'edit',
      resolutions: { ...resolutions, bottles: { ...resolutions.bottles, [index]: resolution } },
    });
  };
  const warnings = preview.warnings ?? [];
  const unreadableTranslations = warnings.filter(isUnreadableTranslations);
  const rowsLeftOut = countRowsLeftOut(preview.errors);
  return (
    <div className="space-y-6 max-h-[60vh] overflow-y-auto pr-1">
      <div className="bg-surface-2 border border-line rounded-control p-3 text-sm text-fg-muted">
        <div className="flex gap-6">
          <span>
            {t('bottles.importWizard.summaryCategories', {
              count: preview.categories.length,
            })}
          </span>
          <span>{t('bottles.importWizard.summaryBottles', { count: preview.bottles.length })}</span>
        </div>
        {/* The translations left out can push the errors out of sight. Plain text: the
            alert below already announces them */}
        {unreadableTranslations.length > 0 && rowsLeftOut > 0 && (
          <p className="mt-2 text-danger">
            {t('bottles.importWizard.rowErrors.title', { count: rowsLeftOut })}
          </p>
        )}
      </div>
      {/* Before the errors: there can be many, and "Next" is within reach without scrolling */}
      <BottleImportUnreadableTranslations warnings={unreadableTranslations} />
      <BottleImportRowErrors errors={preview.errors} />
      <BottleImportRowWarnings
        warnings={warnings.filter((warning) => !isUnreadableTranslations(warning))}
      />
      <BottleImportCategoryStep
        categories={preview.categories}
        resolutions={resolutions.categories}
        categoryTypes={categoryTypes}
        existingCategories={existingCategories}
        onChange={updateCategory}
      />
      <BottleImportRowsStep
        rows={preview.bottles}
        resolutions={resolutions.bottles}
        categories={rowCategories(existingCategories, resolutions.categories)}
        onChange={updateRow}
      />
    </div>
  );
}

function Upload({
  state,
  dispatch,
  preview,
}: {
  state: Extract<BottleImportState, { step: 'upload' }>;
  dispatch: DispatchAction;
  preview: (file: File) => void;
}) {
  const { t } = useTranslation();
  const { file, error } = state;
  const discard = useDiscardChanges(false, file);
  const select = (action: BottleImportAction) => discard(() => dispatch(action), !!file);
  const selectFile = (file: File) => {
    if (exceedsUploadLimit(file, MAX_BOTTLE_IMPORT_BYTES))
      select({ type: 'select', error: t('common.requestTooLarge') });
    else select({ type: 'select', file });
  };
  return (
    <div className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <BottleImportFormat />
      <FileDropzone
        accept=".json,.csv,.zip"
        onFile={selectFile}
        onReject={() => select({ type: 'select', error: t('bottles.importWizard.invalidFile') })}
        label={t('bottles.importWizard.dropzone')}
        fileName={file?.name}
      />
      {file && (
        <div className="flex justify-end">
          <Button onClick={() => preview(file)}>{t('bottles.importWizard.next')}</Button>
        </div>
      )}
    </div>
  );
}

// The modal mounts its body only after showModal(). Keep it open across steps and
// focus the new content, never the action that replaces Next in the footer.
function StepContent({ label, children }: { label: string; children: ReactNode }) {
  const content = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = content.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    const dialog = node.closest('dialog');
    if (!dialog) return;
    dialog.scrollTop = 0;
    // Keep the focused step when a second press lands where the old footer was.
    const keepStepFocus = (event: MouseEvent) => {
      if (event.detail > 1 && document.activeElement === node) event.preventDefault();
    };
    dialog.addEventListener('mousedown', keepStepFocus);
    return () => dialog.removeEventListener('mousedown', keepStepFocus);
  }, [label]);
  return (
    <section ref={content} aria-label={label} tabIndex={-1} className="space-y-4">
      {children}
    </section>
  );
}

function useBlockingReasons(
  draft: BottleImportDraft | undefined,
  existingCategories: Category[],
  categoryTypes: CategoryType[],
) {
  const { t } = useTranslation();
  if (!draft) return { disabled: false };
  const { preview, resolutions } = draft;
  const categoriesWithoutType = countCategoriesWithoutType(resolutions, categoryTypes);
  const categoriesToResolve = countCategoriesToResolve(preview, resolutions, existingCategories);
  // Says why "Next" or "Import" is disabled: the flagged category can be out of sight
  const blockingReasons: string[] = [];
  if (categoriesToResolve > 0)
    blockingReasons.push(
      t('bottles.importWizard.categoriesToResolve', { count: categoriesToResolve }),
    );
  if (categoriesWithoutType > 0)
    blockingReasons.push(
      t('bottles.importWizard.categoriesWithoutType', { count: categoriesWithoutType }),
    );
  const blockingWarning = blockingReasons.length > 0 && (
    <Alert tone="warning">
      {blockingReasons.map((reason) => (
        <p key={reason}>{reason}</p>
      ))}
    </Alert>
  );

  return {
    disabled: blockingReasons.length > 0 || countRowsWithoutCategory(preview, resolutions) > 0,
    blockingWarning,
  };
}

function useStepLabel(state: BottleImportState) {
  const { t } = useTranslation();
  if (state.step === 'success')
    return t('bottles.importWizard.successCount', { count: state.result.created.bottles });
  if (state.step === 'upload') return state.error ?? t('bottles.importWizard.steps.upload');
  const keys = {
    previewing: 'common.loading',
    resolve: 'bottles.importWizard.steps.resolve',
    checking: 'bottles.importWizard.checkingDestinations',
    checkFailed: 'bottles.importWizard.destinationError',
    confirm: 'bottles.importWizard.confirmTitle',
    submitting: 'bottles.importWizard.importing',
    refused: 'bottles.importWizard.error',
    refreshing: 'bottles.importWizard.refreshing',
    refreshFailed: 'bottles.importWizard.refreshFailed',
    refreshed: 'bottles.importWizard.uncertain',
  } as const;
  return t(keys[state.step]);
}

function useCategoryWarning(
  draft: BottleImportDraft | undefined,
  categories: ReturnType<typeof useCategories>,
) {
  const { t } = useTranslation();
  if (!draft?.checked) return null;
  if (categories.fetchStatus !== 'idle')
    return <Alert tone="info">{t('bottles.importWizard.loadingCategories')}</Alert>;
  if (!categories.isError && !missingDestination(draft.resolutions, categories.data ?? []))
    return null;
  return (
    <Alert tone="warning">
      <p>{t('bottles.importWizard.staleCategories')}</p>
      <Button
        variant="secondary"
        onClick={(event) => {
          // This action disappears as soon as the list starts loading.
          event.currentTarget.closest('section')?.focus();
          void categories.refetch();
        }}
      >
        {t('bottles.importWizard.reloadCategories')}
      </Button>
    </Alert>
  );
}

export default function ImportBottlesWizard(props: ImportBottlesWizardProps) {
  const { t } = useTranslation();
  const [state, dispatch] = props.session;
  const { preview, confirm, refresh, review } = useImportRequests(dispatch, props);
  const categories = useCategories();
  const existingCategories = categories.data ?? [];
  const { data: categoryTypes = [] } = useCategoryTypes();
  const { step } = state;
  const label = useStepLabel(state);
  const draft =
    state.step === 'resolve' || state.step === 'confirm' || state.step === 'checkFailed'
      ? state.draft
      : undefined;
  const { disabled: incomplete, blockingWarning } = useBlockingReasons(
    draft,
    existingCategories,
    categoryTypes,
  );
  const waitingForCategories = useCategoryWarning(draft, categories);
  const disabled = incomplete || !!waitingForCategories;
  const discard = useDiscardChanges(false, state);
  const close = () => discard(props.onClose, losesBottleDraft(state));
  const back = () =>
    discard(
      () => dispatch({ type: 'back' }),
      state.step === 'resolve' && hasBottleEdits(state.draft),
    );
  const closeButton = (
    <Button variant={step === 'success' ? 'primary' : 'ghost'} onClick={close}>
      {t('bottles.importWizard.close')}
    </Button>
  );
  function footer() {
    if (!draft) return;
    return (
      <>
        <Button variant="ghost" className="mr-auto" onClick={back}>
          {t('bottles.importWizard.back')}
        </Button>
        {state.step !== 'confirm' ? (
          <Button
            key={state.step}
            onClick={(event) => {
              if (event.detail < 2) void review(draft, existingCategories);
            }}
            disabled={disabled}
          >
            {state.step === 'checkFailed'
              ? t('bottles.importWizard.retryRefresh')
              : t('bottles.importWizard.next')}
          </Button>
        ) : (
          <Button
            key="confirm"
            onClick={(event) => {
              // A double click on Next is not consent to import.
              if (event.detail < 2) void confirm(draft);
            }}
            disabled={disabled}
          >
            {t('bottles.importWizard.confirmImport')}
          </Button>
        )}
      </>
    );
  }

  function screen() {
    switch (state.step) {
      case 'upload':
        return <Upload state={state} dispatch={dispatch} preview={preview} />;
      case 'checking':
      case 'previewing':
      case 'submitting':
        return <p role="status">{label}</p>;
      case 'checkFailed':
        return <Alert tone="danger">{label}</Alert>;
      case 'resolve':
        return (
          <Rows
            draft={state.draft}
            dispatch={dispatch}
            existingCategories={existingCategories}
            categoryTypes={categoryTypes}
          />
        );
      case 'confirm':
        return (
          <BottleImportConfirmStep
            current={state.current}
            preview={state.draft.preview}
            resolutions={state.draft.resolutions}
            existingCategories={existingCategories}
          />
        );
      case 'refused':
      case 'success':
        return <BottleImportResult state={state} closeButton={closeButton} back={back} />;
      default:
        return (
          <BottleImportRecovery
            state={state}
            preview={preview}
            retry={() => {
              if (state.step === 'refreshFailed') {
                dispatch({ type: 'retryRefresh' });
                void refresh(state.rows);
              }
            }}
            closeButton={closeButton}
          />
        );
    }
  }
  return (
    <WizardModal
      title={t('bottles.importWizard.title')}
      steps={[
        t('bottles.importWizard.steps.upload'),
        t('bottles.importWizard.steps.resolve'),
        t('bottles.importWizard.steps.confirm'),
      ]}
      currentStep={STEP_INDICATOR_INDEX[step] ?? null}
      onClose={close}
      footer={footer()}
    >
      <StepContent label={label}>
        <StockNotice state={state} />
        {waitingForCategories}
        {blockingWarning}
        {screen()}
      </StepContent>
    </WizardModal>
  );
}
