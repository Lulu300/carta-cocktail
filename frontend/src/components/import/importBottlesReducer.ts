import type {
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  BottleImportResolutions,
} from '../../types';
import { buildAutoBottleImportResolutions, type StockMatch } from './bottleImportResolutions';

export interface StockCheck {
  fileName: string;
  reselected?: boolean;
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
  | { step: 'resolve' | 'submitting' | 'checking' | 'checkFailed'; draft: BottleImportDraft }
  | { step: 'confirm'; draft: BottleImportDraft; current?: StockMatch[] }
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
  | { type: 'next' | 'back' | 'submit' | 'check' }
  | { type: 'checked'; draft: BottleImportDraft; matches?: StockMatch[] }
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

/** The page keeps a pending request and its file even when the wizard is hidden. */
export function selectedBottleFile(state: BottleImportState) {
  if ('draft' in state) return state.draft.file;
  return 'file' in state ? state.file : undefined;
}

/** Back to the file, or dismissing a recovery preview, only loses manual choices. */
export function hasBottleEdits({ preview, resolutions }: BottleImportDraft) {
  const initial = buildAutoBottleImportResolutions(preview);
  return (['categories', 'bottles'] as const).some((kind) =>
    Object.entries(resolutions[kind]).some(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(initial[kind][key]),
    ),
  );
}

export function losesBottleDraft(state: BottleImportState) {
  const next = dismiss(state);
  if (next === state) return false;
  if (selectedBottleFile(state) !== selectedBottleFile(next)) return true;
  return 'draft' in state && hasBottleEdits(state.draft);
}

function submissionTransition(state: DraftState, action: BottleImportAction): BottleImportState {
  const { draft } = state;
  if (action.type === 'success') return { step: 'success', result: action.result };
  if (action.type === 'refused') return { step: 'refused', draft, error: action.error };
  // Discard the confirmable payload immediately, even if the stock read fails.
  if (action.type === 'uncertain')
    return { step: 'refreshing', file: draft.file, rows: draft.preview.bottles };

  return state;
}

function checkTransition(state: DraftState, action: BottleImportAction): BottleImportState {
  const { draft } = state;
  if (state.step === 'checkFailed') {
    if (action.type === 'back' || action.type === 'next') return { step: 'resolve', draft };
    if (action.type === 'check') return { step: 'checking', draft };
    return state;
  }
  // Closing discards this review. A delayed response cannot settle a later draft.
  if (action.type !== 'checked' || action.draft !== draft) return state;
  return action.matches
    ? { step: 'confirm', draft, current: action.matches }
    : { step: 'checkFailed', draft };
}

function draftTransition(state: DraftState, action: BottleImportAction): BottleImportState {
  const { draft, step } = state;
  if (step === 'submitting') return submissionTransition(state, action);
  if (step === 'checking' || step === 'checkFailed') return checkTransition(state, action);
  if (action.type === 'back')
    return step === 'resolve'
      ? { step: 'upload', file: draft.file, checked: draft.checked }
      : { step: 'resolve', draft };
  if (step === 'confirm' && action.type === 'submit') return { step: 'submitting', draft };
  return step === 'resolve' ? resolveTransition(state, action) : state;
}

function resolveTransition(state: DraftState, action: BottleImportAction): BottleImportState {
  const { draft } = state;
  if (action.type === 'check') return { step: 'checking', draft };
  if (action.type === 'next') return { step: 'confirm', draft };
  if (action.type === 'edit')
    return { step: 'resolve', draft: { ...draft, resolutions: action.resolutions } };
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
  if (state.step === 'success') return { step: 'upload' };
  if (state.step === 'upload') return state.checked ? state : { step: 'upload' };
  if (!('draft' in state) || state.step === 'submitting') return state;
  const { file, checked } = state.draft;
  if (!checked) return { step: 'upload' };
  return { step: checked.reselected ? 'upload' : 'refreshed', file, checked };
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
        return {
          step: 'upload',
          file: action.file,
          error: action.error,
          // A new selection can have the same filename but different contents.
          checked: state.checked && { ...state.checked, reselected: true },
        };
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
