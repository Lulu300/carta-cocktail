import type {
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  BottleImportResolutions,
} from '../../types';
import { buildAutoBottleImportResolutions, type StockMatch } from './bottleImportResolutions';

export interface StockCheck {
  fileName: string;
  matches: StockMatch[];
}

interface ImportFile {
  file: File;
  checked?: StockCheck;
}

export interface BottleImportDraft extends ImportFile {
  preview: BottleImportPreviewResponse;
  resolutions: BottleImportResolutions;
}

export type BottleImportState =
  | ({ step: 'upload'; error?: string } & Partial<ImportFile>)
  | ({ step: 'previewing' } & ImportFile)
  | { step: 'resolve' | 'confirm' | 'submitting'; draft: BottleImportDraft }
  | { step: 'refused'; draft: BottleImportDraft; error: string }
  | {
      step: 'refreshing' | 'refreshFailed';
      file: File;
      rows: BottleImportPreviewResponse['bottles'];
    }
  | { step: 'refreshed'; file: File; checked: StockCheck }
  | { step: 'success'; result: BottleImportConfirmResponse };

export type BottleImportAction =
  | { type: 'select'; file?: File; error?: string }
  | { type: 'preview' | 'dismiss' }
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
  const { file, checked } = state;
  if (action.type === 'previewFailed')
    return { step: 'upload', file, error: action.error, checked };
  if (action.type !== 'previewed') return state;
  const { preview } = action;
  // Row indexes and category matches belong to this preview alone.
  const resolutions = buildAutoBottleImportResolutions(preview);
  return { step: 'resolve', draft: { file, preview, resolutions, checked } };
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
      ? { step: 'upload', file: draft.file, checked: draft.checked }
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
      ? { step: 'previewing', file: state.file, checked: state.checked }
      : state;
  if (action.type === 'refreshFailed') return { ...state, step: 'refreshFailed' };
  if (action.type === 'refreshed')
    return {
      step: 'refreshed',
      file: state.file,
      checked: { fileName: state.file.name, matches: action.matches },
    };
  return state;
}

// The page outlives the dialog. Let pending requests finish there, even when
// the result or a failed stock read won't be seen until the next opening.
function dismiss(state: BottleImportState): BottleImportState {
  switch (state.step) {
    case 'success':
      return { step: 'upload' };
    case 'upload':
      return state.checked ? state : { step: 'upload' };
    case 'refused':
    case 'resolve':
    case 'confirm': {
      const { file, checked } = state.draft;
      return checked ? { step: 'refreshed', file, checked } : { step: 'upload' };
    }
    default:
      return state;
  }
}

export function importBottlesReducer(
  state: BottleImportState,
  action: BottleImportAction,
): BottleImportState {
  if (action.type === 'dismiss') return dismiss(state);
  if ('draft' in state) return draftTransition(state, action);
  switch (state.step) {
    case 'upload':
      if (action.type === 'select')
        return { step: 'upload', file: action.file, error: action.error, checked: state.checked };
      if (action.type === 'preview' && state.file)
        return { step: 'previewing', file: state.file, checked: state.checked };
      return state;
    case 'previewing':
      return previewTransition(state, action);
    case 'success':
      return state;
    default:
      return recoveryTransition(state, action);
  }
}
