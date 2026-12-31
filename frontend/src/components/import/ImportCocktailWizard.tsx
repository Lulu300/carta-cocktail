import {
  useEffect,
  useEffectEvent,
  useReducer,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useDiscardChanges } from '../../hooks/useUnsavedChanges';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cocktails as api } from '../../services/api';
import type { CocktailExportFormat, ImportPreviewResponse } from '../../types';
import { qk } from '../../queries/keys';
import { useInvalidateQueries } from '../../queries/invalidate';
import { refusalDetails } from '../../utils/refusalDetails';
import Spinner from '../ui/Spinner';
import WizardModal from './WizardModal';
import ImportStepUpload from './ImportStepUpload';
import ImportStepResolve from './ImportStepResolve';
import ImportStepConfirm from './ImportStepConfirm';
import {
  BatchProgress,
  ImportBatchSummary,
  ImportFailure,
  ImportSuccess,
} from './ImportCocktailResults';
import {
  canGoBack,
  currentRecipe,
  importCocktailReducer,
  initialCocktailImportState,
  isBatch,
  sameContent,
  type CocktailImportAction,
  type CocktailImportState,
  type CocktailImportStep,
  type ImportRefusal,
} from './importCocktailReducer';
import { countIncompleteResolutions, createsEntities } from './importResolutions';
import { recipeBottleChoices } from './recipeBottleChoices';
import { applyCorrections } from './quantityCorrections';
import {
  useBottleReads,
  IMPORT_REFERENCE_KEYS,
  useImportReferenceLists,
} from './useImportReferenceLists';

interface ConfirmVariables {
  recipe: CocktailExportFormat;
  summary: Pick<ComponentProps<typeof ImportStepConfirm>, 'preview' | 'resolutions' | 'lists'>;
}

interface ImportCocktailWizardProps {
  onClose: () => void;
}

// Position in the 1-2-3 indicator; result screens hide it
const STEP_INDICATOR_INDEX: Partial<Record<CocktailImportStep, number>> = {
  upload: 0,
  previewing: 1,
  resolve: 1,
  confirm: 2,
};

function useRecipeScreen(state: CocktailImportState, pending: boolean) {
  const { t } = useTranslation();
  const labels = {
    upload: t('cocktails.importWizard.steps.upload'),
    previewing: t('common.loading'),
    resolve: t('cocktails.importWizard.steps.resolve'),
    confirm: t('cocktails.importWizard.steps.confirm'),
    submitting: t('cocktails.importWizard.importing'),
    success: t('cocktails.importWizard.success'),
    error: t('cocktails.importWizard.error'),
    batchSummary: t('cocktails.importWizard.batchComplete'),
  };
  // The pending mutation disables the focused action without changing the reducer step.
  const screen = state.step === 'confirm' && pending ? 'submitting' : state.step;
  let stepLabel = labels[screen];
  if (isBatch(state) && screen !== 'upload' && screen !== 'batchSummary') {
    const progress = t('cocktails.importWizard.batchProgress', {
      current: state.currentIndex + 1,
      total: state.recipes.length,
      name: currentRecipe(state)?.cocktail.name,
    });
    stepLabel = screen === 'submitting' ? progress : `${stepLabel} · ${progress}`;
  }
  return {
    steps: [labels.upload, labels.resolve, labels.confirm],
    currentStep: STEP_INDICATOR_INDEX[state.step] ?? null,
    screenId: `${state.currentIndex}-${screen}`,
    stepLabel,
  };
}

// The backend's message, and the recipe rows or inputs its refusal names
function refusalOf(error: unknown, fallback: string): ImportRefusal {
  return {
    message: error instanceof Error ? error.message : fallback,
    details: refusalDetails(error),
  };
}

function usePendingIcons(recipe: CocktailExportFormat | undefined, edited: () => void) {
  const [draft, setDraft] = useState({ recipe, icons: new Map<string, string>() });
  if (draft.recipe !== recipe) setDraft({ recipe, icons: new Map() });
  return (key: string) => ({
    initialInput: draft.icons.get(key) ?? '',
    onPending: (text: string) => {
      edited();
      setDraft((current) => ({ recipe, icons: new Map(current.icons).set(key, text) }));
    },
  });
}

function useRecipeDraft() {
  const [state, dispatch] = useReducer(importCocktailReducer, initialCocktailImportState);
  const unfinished =
    state.recipes.length > 0 && state.step !== 'success' && state.step !== 'batchSummary';
  const [reading, setReading] = useState(false);
  // Kept with the selection: the upload step unmounts while the next ones are shown.
  const [ignoredFiles, setIgnoredFiles] = useState<string[]>([]);
  // Only a new choice can cancel an approved navigation. A preview or a
  // response for another recipe in the batch can also arrive while leaving.
  const [revision, edited] = useReducer((version: number) => version + 1, 0);
  const discard = useDiscardChanges(reading || unfinished, revision, state.currentIndex);
  const iconFor = usePendingIcons(currentRecipe(state), edited);
  const edit = (action: CocktailImportAction) => {
    edited();
    dispatch(action);
  };
  const upload = {
    recipes: state.recipes,
    ignoredFiles,
    onReading: (pending: boolean) => {
      if (pending) edited();
      if (!unfinished) setReading(pending);
    },
    replaceSelection: (apply: () => void) => discard(apply, true),
    onLoaded: (recipes: CocktailExportFormat[], ignored: string[]) => {
      // Finishing the first read does not supersede a question about that file.
      dispatch({ type: 'LOADED', recipes });
      setIgnoredFiles(ignored);
    },
    onNext: () => dispatch({ type: 'PREVIEW_REQUESTED' }),
  };
  return { state, dispatch, edit, discard, upload, iconFor };
}

export default function ImportCocktailWizard({ onClose }: ImportCocktailWizardProps) {
  const { t } = useTranslation();
  const { state, dispatch, edit, discard, upload, iconFor } = useRecipeDraft();
  const close = () => discard(onClose);
  const { current, completed } = useBottleReads();
  const refreshStart = useRef<number | null>(null);
  const lists = useImportReferenceLists(completed > state.readsBeforePreview, state.substitutes);
  const client = useQueryClient();
  const invalidateQueries = useInvalidateQueries();
  const checkStock = (keys: typeof IMPORT_REFERENCE_KEYS) => {
    // Invalidating a pending first load alone would reuse its old response.
    void client.cancelQueries({ queryKey: qk.bottles, exact: true });
    invalidateQueries(keys);
  };
  const confirmMutation = useMutation({
    mutationFn: ({ recipe, summary: { resolutions } }: ConfirmVariables) => {
      // Keep occurrence keys separate from legacy bottle names, even a name like "0".
      const { bottles, ...others } = resolutions;
      return api.importConfirm({ recipe, resolutions: { ...others, bottleOccurrences: bottles } });
    },
    // Here rather than in mutate(): it still runs if the wizard is closed meanwhile.
    // The next recipes of a batch must be able to pick what this one created.
    onSuccess: (_cocktail, { summary: { resolutions } }) => {
      if (createsEntities(resolutions)) invalidateQueries(IMPORT_REFERENCE_KEYS);
    },
  });
  const recipe = currentRecipe(state);
  const screen = useRecipeScreen(state, confirmMutation.isPending);
  const active =
    state.preview &&
    recipeBottleChoices(state.preview, state.resolutions, lists, state.requiredChoices);
  const fallbackError = t('common.error');
  const goBack = () => dispatch({ type: 'BACK' });

  // Remember confirmed losses even while waiting for a response or showing an error.
  if (active?.invalidated) {
    const bottles = { ...state.resolutions.bottles, ...active.invalidated };
    dispatch({
      type: 'RESOLUTIONS_CHANGED',
      resolutions: { ...state.resolutions, bottles },
      preview: active.preview,
    });
  }

  // A stock refresh can also drop an automatic match without invalidating a manual choice.
  // Only interrupt an idle summary. A pending one shows the submitted choices.
  const hasIncompleteChoices = () =>
    active && countIncompleteResolutions(active.preview, active.resolutions, lists) > 0;
  if (active && state.step === 'confirm' && !confirmMutation.isPending) {
    const { bottles } = active.resolutions;
    // Compare with what this summary showed before looking for incomplete choices:
    // a replaced match must be recorded even if another one became ambiguous.
    if (!sameContent(state.shownBottles, bottles)) dispatch({ type: 'SUMMARY_SHOWN', bottles });
    else if (hasIncompleteChoices()) goBack();
  }
  const summary = confirmMutation.isPending
    ? confirmMutation.variables.summary
    : active && { preview: active.preview, resolutions: active.resolutions, lists };

  const checkSubstitutes = useEffectEvent((preview: ImportPreviewResponse) => {
    // Returning to the file can lose the only sighting of a substitute. Its
    // absence from a name match alone cannot distinguish a rename from deletion.
    const needsStock = preview.bottles.some(({ ref, existingMatch, ambiguousMatches }) => {
      const picked = state.substitutes.get(ref.key);
      return (
        picked &&
        existingMatch?.id !== picked.id &&
        !ambiguousMatches?.some((row) => row.id === picked.id)
      );
    });
    if (needsStock) checkStock([qk.bottles]);
  });

  // The reducer asks for the preview of the current recipe; the request is sent here
  useEffect(() => {
    if (state.step !== 'previewing' || !recipe) return;
    // Take the baseline before asking for the preview. Concurrent stock and preview
    // refreshes must give the same result whichever response finishes first.
    const refresh = refreshStart.current;
    refreshStart.current = null;
    const readsBeforePreview = refresh ?? current();
    let cancelled = false;
    api.importPreview(recipe).then(
      (preview) => {
        if (cancelled) return;
        if (refresh === null) checkSubstitutes(preview);
        dispatch({ type: 'PREVIEW_OK', preview, readsBeforePreview });
      },
      (error: unknown) => {
        if (!cancelled) dispatch({ type: 'PREVIEW_FAILED', ...refusalOf(error, fallbackError) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [state.step, recipe, fallbackError, current, dispatch]);

  const handleConfirm = () => {
    if (!recipe || !summary || confirmMutation.isPending) return;
    if (hasIncompleteChoices()) return goBack();
    confirmMutation.mutate(
      {
        recipe: applyCorrections(recipe, state.quantityCorrections),
        summary,
      },
      {
        onSuccess: (cocktail) => dispatch({ type: 'CONFIRM_OK', cocktail }),
        onError: (error) =>
          dispatch({ type: 'CONFIRM_FAILED', ...refusalOf(error, fallbackError) }),
      },
    );
  };

  const renderStep = () => {
    switch (state.step) {
      case 'upload':
        return <ImportStepUpload {...upload} />;
      case 'previewing':
        return (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        );
      case 'resolve':
        return (
          active && (
            <ImportStepResolve
              iconFor={iconFor}
              preview={active.preview}
              resolutions={active.resolutions}
              reusable={active.reusable}
              onChange={(resolutions) =>
                edit({ type: 'RESOLUTIONS_CHANGED', resolutions, preview: active.preview })
              }
              corrections={state.quantityCorrections}
              onCorrect={(line, value) => edit({ type: 'QUANTITY_CORRECTED', line, value })}
              lists={lists}
              canGoBack={canGoBack(state)}
              onBack={goBack}
              onNext={() => dispatch({ type: 'NEXT' })}
            />
          )
        );
      case 'confirm':
        return (
          summary && (
            <ImportStepConfirm
              {...summary}
              isLoading={confirmMutation.isPending}
              onBack={goBack}
              onConfirm={handleConfirm}
            />
          )
        );
      case 'success':
        return <ImportSuccess result={state.results[state.currentIndex]} onClose={onClose} />;
      case 'error':
        return (
          <ImportFailure
            state={state}
            onBack={goBack}
            onSkip={() => discard(() => dispatch({ type: 'SKIP' }))}
            onRetry={() => dispatch({ type: 'RETRY' })}
            onRefresh={() => {
              refreshStart.current = current();
              checkStock(IMPORT_REFERENCE_KEYS);
              dispatch({ type: 'PREVIEW_REQUESTED' });
            }}
            onClose={close}
          />
        );
      case 'batchSummary':
        return <ImportBatchSummary state={state} onClose={onClose} />;
    }
  };

  return (
    <WizardModal title={t('cocktails.importWizard.title')} {...screen} onClose={close}>
      {isBatch(state) && state.step !== 'batchSummary' && <BatchProgress state={state} />}
      {renderStep()}
    </WizardModal>
  );
}
