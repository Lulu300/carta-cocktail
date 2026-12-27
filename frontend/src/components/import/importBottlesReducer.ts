import type {
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  BottleImportResolutions,
} from '../../types';
import { buildAutoBottleImportResolutions, type StockMatch } from './bottleImportResolutions';

export interface BottleImportDraft {
  file: File;
  preview: BottleImportPreviewResponse;
  resolutions: BottleImportResolutions;
  afterUncertain: boolean;
}

export type BottleImportState =
  | { step: 'upload'; file?: File; error?: string; afterUncertain?: boolean }
  | { step: 'previewing'; file: File; afterUncertain: boolean }
  | { step: 'resolve' | 'confirm' | 'submitting'; draft: BottleImportDraft }
  | { step: 'refused'; draft: BottleImportDraft; error: string }
  | {
      step: 'refreshing' | 'refreshFailed';
      file: File;
      rows: BottleImportPreviewResponse['bottles'];
    }
  | { step: 'refreshed'; file: File; matches: StockMatch[] }
  | { step: 'success'; result: BottleImportConfirmResponse };

export type BottleImportAction =
  | { type: 'select'; file?: File; error?: string }
  | { type: 'preview' }
  | { type: 'previewed'; preview: BottleImportPreviewResponse }
  | { type: 'previewFailed'; error: string }
  | { type: 'edit'; resolutions: BottleImportResolutions }
  | { type: 'next' | 'back' | 'submit' }
  | { type: 'refused'; error: string }
  | { type: 'uncertain' | 'refreshFailed' | 'retryRefresh' }
  | { type: 'refreshed'; matches: StockMatch[] }
  | { type: 'success'; result: BottleImportConfirmResponse };

function previewTransition(
  state: Extract<BottleImportState, { step: 'previewing' }>,
  action: BottleImportAction,
): BottleImportState {
  const { file, afterUncertain } = state;
  if (action.type === 'previewFailed')
    return { step: 'upload', file, error: action.error, afterUncertain };
  if (action.type !== 'previewed') return state;
  const { preview } = action;
  // Row indexes and category matches belong to this preview alone.
  const resolutions = buildAutoBottleImportResolutions(preview);
  return { step: 'resolve', draft: { file, preview, resolutions, afterUncertain } };
}

type DraftState = Extract<BottleImportState, { draft: BottleImportDraft }>;

function submissionTransition(state: DraftState, action: BottleImportAction): BottleImportState {
  const { draft } = state;
  if (action.type === 'success') return { step: 'success', result: action.result };
  if (action.type === 'refused') return { step: 'refused', draft, error: action.error };
  // Discard the confirmable payload immediately, even if the stock read fails.
  if (action.type === 'uncertain')
    return { step: 'refreshing', file: draft.file, rows: draft.preview.bottles };

  return state;
}

function draftTransition(state: DraftState, action: BottleImportAction): BottleImportState {
  const { draft, step } = state;
  if (step === 'submitting') return submissionTransition(state, action);
  if (action.type === 'back')
    return step === 'resolve'
      ? { step: 'upload', file: draft.file, afterUncertain: draft.afterUncertain }
      : { step: 'resolve', draft };
  if (step === 'confirm' && action.type === 'submit') return { step: 'submitting', draft };
  if (step !== 'resolve') return state;
  if (action.type === 'next') return { step: 'confirm', draft };
  if (action.type === 'edit') return { step, draft: { ...draft, resolutions: action.resolutions } };
  return state;
}

function recoveryTransition(
  state: Extract<BottleImportState, { step: 'refreshing' | 'refreshFailed' | 'refreshed' }>,
  action: BottleImportAction,
): BottleImportState {
  if (state.step === 'refreshFailed')
    return action.type === 'retryRefresh' ? { ...state, step: 'refreshing' } : state;
  if (state.step === 'refreshed')
    return action.type === 'preview'
      ? { step: 'previewing', file: state.file, afterUncertain: true }
      : state;
  if (action.type === 'refreshFailed') return { ...state, step: 'refreshFailed' };
  if (action.type === 'refreshed')
    return { step: 'refreshed', file: state.file, matches: action.matches };
  return state;
}

export function importBottlesReducer(
  state: BottleImportState,
  action: BottleImportAction,
): BottleImportState {
  if ('draft' in state) return draftTransition(state, action);
  switch (state.step) {
    case 'upload':
      if (action.type === 'select')
        return { step: 'upload', file: action.file, error: action.error };
      if (action.type === 'preview' && state.file)
        return { step: 'previewing', file: state.file, afterUncertain: !!state.afterUncertain };
      return state;
    case 'previewing':
      return previewTransition(state, action);
    case 'success':
      return state;
    default:
      return recoveryTransition(state, action);
  }
}
