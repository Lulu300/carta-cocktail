import type {
  Bottle,
  CocktailExportFormat,
  EntityResolutionAction,
  ImportPreviewResponse,
} from '../../types';
import {
  buildAutoResolutions,
  emptyResolutions,
  IMPORT_ENTITY_TYPES,
  type ImportResolutions,
} from './importResolutions';
import type { QuantityCorrections } from './quantityCorrections';
import { replacedMatches } from './recipeBottleChoices';

/** `previewing`: the preview of the current recipe is requested; the wizard sends it. */
export type CocktailImportStep =
  'upload' | 'previewing' | 'resolve' | 'confirm' | 'success' | 'error' | 'batchSummary';

export interface ImportResult {
  name: string;
  success: boolean;
  id?: number;
}

export interface CocktailImportState {
  step: CocktailImportStep;
  recipes: CocktailExportFormat[];
  currentIndex: number;
  preview: ImportPreviewResponse | null;
  readsBeforePreview: number;
  resolutions: ImportResolutions;
  /** Occurrences for which a missing bottle was replaced, even if it now has matches. */
  substitutes: ReadonlyMap<string, Bottle | undefined>;
  /** Bottle choices the idle summary shows, null until this visit has shown any. */
  shownBottles: ImportResolutions['bottles'] | null;
  /** Occurrences whose match was replaced in the summary, until the admin chooses. */
  requiredChoices: ReadonlySet<string>;
  quantityCorrections: QuantityCorrections;
  /** By recipe index: retrying a recipe replaces its result instead of adding one. */
  results: Record<number, ImportResult>;
  error: string | null;
  /** What the refusal behind `error` names, one sentence each (the recipe rows it could not write). */
  errorDetails: string[];
  /** The request behind the `error` step, which decides what "Try again" does. */
  failedRequest: 'preview' | 'confirm' | null;
}

/** A failed request: the backend's message and the details it names, already translated. */
export interface ImportRefusal {
  message: string;
  details?: string[];
}

export type CocktailImportAction =
  | { type: 'LOADED'; recipes: CocktailExportFormat[] }
  | { type: 'PREVIEW_REQUESTED' }
  | { type: 'PREVIEW_OK'; preview: ImportPreviewResponse; readsBeforePreview: number }
  | ({ type: 'PREVIEW_FAILED' } & ImportRefusal)
  | { type: 'RESOLUTIONS_CHANGED'; resolutions: ImportResolutions; preview: ImportPreviewResponse }
  | { type: 'QUANTITY_CORRECTED'; line: number; value: string }
  | { type: 'NEXT' }
  | { type: 'SUMMARY_SHOWN'; bottles: ImportResolutions['bottles'] }
  | { type: 'CONFIRM_OK'; cocktail: { id: number; name: string } }
  | ({ type: 'CONFIRM_FAILED' } & ImportRefusal)
  | { type: 'RETRY' }
  | { type: 'SKIP' }
  | { type: 'BACK' };

const NO_ERROR = {
  error: null,
  errorDetails: [],
  failedRequest: null,
} satisfies Partial<CocktailImportState>;

export const initialCocktailImportState: CocktailImportState = {
  step: 'upload',
  recipes: [],
  currentIndex: 0,
  preview: null,
  readsBeforePreview: 0,
  resolutions: emptyResolutions(),
  substitutes: new Map(),
  shownBottles: null,
  requiredChoices: new Set(),
  quantityCorrections: {},
  results: {},
  ...NO_ERROR,
};

export function isBatch(state: CocktailImportState): boolean {
  return state.recipes.length > 1;
}

export function currentRecipe(state: CocktailImportState): CocktailExportFormat | undefined {
  return state.recipes[state.currentIndex];
}

export function hasNextRecipe(state: CocktailImportState): boolean {
  return state.currentIndex < state.recipes.length - 1;
}

/**
 * Where "Back" leads, or null when the button is hidden. Only the first recipe
 * goes back to the file: the next ones are already part of the batch.
 */
function previousStep(state: CocktailImportState): CocktailImportStep | null {
  if (state.step === 'confirm') return 'resolve';
  if (state.currentIndex > 0) return null;
  if (state.step === 'resolve') return 'upload';
  if (state.step === 'error' && state.failedRequest === 'preview') return 'upload';
  return null;
}

export function canGoBack(state: CocktailImportState): boolean {
  return previousStep(state) !== null;
}

function failure({
  message,
  details = [],
}: ImportRefusal): Pick<CocktailImportState, 'error' | 'errorDetails'> {
  return { error: message, errorDetails: details };
}

function withResult(
  state: CocktailImportState,
  result: ImportResult,
): Record<number, ImportResult> {
  return { ...state.results, [state.currentIndex]: result };
}

function failedResult(state: CocktailImportState): ImportResult {
  return { name: currentRecipe(state)?.cocktail.name ?? '', success: false };
}

/** Moves to the next recipe of the batch, or to the summary after the last one. */
function advance(
  state: CocktailImportState,
  results: Record<number, ImportResult>,
): CocktailImportState {
  if (!hasNextRecipe(state)) return { ...state, results, step: 'batchSummary', ...NO_ERROR };
  return {
    ...state,
    results,
    step: 'previewing',
    currentIndex: state.currentIndex + 1,
    preview: null,
    readsBeforePreview: 0,
    resolutions: emptyResolutions(),
    substitutes: new Map(),
    shownBottles: null,
    requiredChoices: new Set(),
    quantityCorrections: {},
    ...NO_ERROR,
  };
}

export function sameContent(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Record the intent from the displayed matches, which can differ from the file's
// original category. Changing destination clears those choices in ImportStepResolve.
function withChoices(
  state: CocktailImportState,
  resolutions: ImportResolutions,
  preview: ImportPreviewResponse,
) {
  const substitutes = new Map<string, Bottle | undefined>();
  for (const entry of preview.bottles) {
    const { ref, status } = entry;
    const choice = resolutions.bottles[ref.key];
    if (!choice?.explicit || choice.action !== 'use_existing') continue;
    if (status !== 'missing' && !state.substitutes.has(ref.key)) continue;
    // A replacement picked from a preview may be absent from both the old cache
    // and the next preview. Retain its label only for this occurrence and id.
    const options = [
      entry.existingMatch,
      ...(entry.ambiguousMatches ?? []),
      state.substitutes.get(ref.key),
    ];
    substitutes.set(ref.key, options.find((row) => row?.id === choice.existingId) ?? undefined);
  }
  // Opening the list of bottles is explicit too, but settles nothing until one is picked
  const isChosen = (key: string) => {
    const choice = resolutions.bottles[key];
    return (
      choice?.explicit && (choice.action !== 'use_existing' || choice.existingId !== undefined)
    );
  };
  const requiredChoices = new Set([...state.requiredChoices].filter((key) => !isChosen(key)));
  return { ...state, resolutions, substitutes, requiredChoices };
}

/** Whether an occurrence key still names the same bottle of the file in a new preview. */
function sameReferences(previous: ImportPreviewResponse | null, preview: ImportPreviewResponse) {
  const byKey = (bottles: ImportPreviewResponse['bottles']) =>
    new Map(bottles.map(({ ref }) => [ref.key, ref]));
  const before = byKey(previous?.bottles ?? []);
  const after = byKey(preview.bottles);
  return (key: string) => after.has(key) && sameContent(before.get(key), after.get(key));
}

/** A new stock match says nothing about a substitute or a shared creation.
 * Keep both ends of a reuse by file reference so recipeBottleChoices can
 * check the source, order and destinations before accepting any suggestion. */
function bottleChoiceFilter(
  previous: ImportPreviewResponse,
  preview: ImportPreviewResponse,
  choices: ImportResolutions['bottles'],
  substitutes: CocktailImportState['substitutes'],
) {
  const byKey = ({ bottles }: ImportPreviewResponse) =>
    new Map(bottles.map((entry) => [entry.ref.key, entry]));
  const before = byKey(previous);
  const after = byKey(preview);
  const sameReference = sameReferences(previous, preview);
  const shared = new Set<string>();
  for (const [key, choice] of Object.entries(choices)) {
    if (
      choice.explicit &&
      choice.action === 'reuse_created' &&
      choice.createdKey &&
      sameReference(key)
    )
      shared.add(choice.createdKey);
  }
  return (key: string, choice: EntityResolutionAction) => {
    if (!choice.explicit) return false;
    if (
      substitutes.has(key) ||
      choice.action === 'reuse_created' ||
      (choice.action === 'create' && shared.has(key))
    )
      return sameReference(key);
    return sameContent(before.get(key), after.get(key));
  };
}

/**
 * The first preview of a recipe starts from the suggestions. A refresh replaces the stale ones
 * but keeps the admin's edits to unrelated dependencies.
 */
function resolutionsForPreview(
  { preview: previous, resolutions: choices, substitutes }: CocktailImportState,
  preview: ImportPreviewResponse,
): ImportResolutions {
  const resolutions = buildAutoResolutions(preview);
  if (!previous) return resolutions;
  const oldSuggestions = buildAutoResolutions(previous);
  const keepBottle = bottleChoiceFilter(previous, preview, choices.bottles, substitutes);
  for (const type of IMPORT_ENTITY_TYPES) {
    for (const [key, choice] of Object.entries(choices[type])) {
      const isKept =
        type === 'bottles'
          ? keepBottle(key, choice)
          : !sameContent(choice, oldSuggestions[type][key]);
      if (isKept) resolutions[type][key] = choice;
    }
  }
  return resolutions;
}

export function importCocktailReducer(
  state: CocktailImportState,
  action: CocktailImportAction,
): CocktailImportState {
  switch (action.type) {
    case 'LOADED':
      return { ...initialCocktailImportState, recipes: action.recipes };
    case 'PREVIEW_REQUESTED':
      return { ...state, step: 'previewing', ...NO_ERROR };
    case 'PREVIEW_OK':
      return {
        ...withChoices(
          {
            ...state,
            requiredChoices: new Set(
              [...state.requiredChoices].filter(sameReferences(state.preview, action.preview)),
            ),
          },
          resolutionsForPreview(state, action.preview),
          action.preview,
        ),
        step: 'resolve',
        preview: action.preview,
        readsBeforePreview: action.readsBeforePreview,
      };
    case 'PREVIEW_FAILED':
      return {
        ...state,
        step: 'error',
        ...failure(action),
        failedRequest: 'preview',
      };
    case 'RESOLUTIONS_CHANGED':
      return withChoices(state, action.resolutions, action.preview);
    case 'QUANTITY_CORRECTED':
      return {
        ...state,
        quantityCorrections: { ...state.quantityCorrections, [action.line]: action.value },
      };
    case 'NEXT':
      return state.step === 'resolve' ? { ...state, step: 'confirm', shownBottles: null } : state;
    case 'SUMMARY_SHOWN': {
      if (state.step !== 'confirm') return state;
      const replaced = replacedMatches(state.shownBottles ?? {}, action.bottles);
      if (replaced.length === 0) return { ...state, shownBottles: action.bottles };
      return {
        ...state,
        step: 'resolve',
        requiredChoices: new Set([...state.requiredChoices, ...replaced]),
      };
    }
    case 'CONFIRM_OK': {
      const results = withResult(state, {
        name: action.cocktail.name,
        success: true,
        id: action.cocktail.id,
      });
      return isBatch(state) ? advance(state, results) : { ...state, results, step: 'success' };
    }
    case 'CONFIRM_FAILED':
      return {
        ...state,
        step: 'error',
        ...failure(action),
        failedRequest: 'confirm',
        results: withResult(state, failedResult(state)),
      };
    case 'RETRY':
      if (state.step !== 'error') return state;
      // A failed confirmation keeps the preview and the admin's choices
      return {
        ...state,
        step: state.failedRequest === 'confirm' ? 'resolve' : 'previewing',
        ...NO_ERROR,
      };
    case 'SKIP':
      return advance(state, withResult(state, failedResult(state)));
    case 'BACK': {
      const step = previousStep(state);
      return step ? { ...state, step, ...NO_ERROR } : state;
    }
  }
}
