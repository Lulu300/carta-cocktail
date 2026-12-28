import { describe, it, expect } from 'vitest';
import {
  buildBottle,
  buildBottleRef,
  buildCategory,
  buildIngredientRef,
} from '../../test/factories';
import type {
  CocktailExportFormat,
  EntityResolutionAction,
  ImportPreviewResponse,
} from '../../types';
import {
  canGoBack,
  importCocktailReducer,
  initialCocktailImportState,
  type CocktailImportAction,
  type CocktailImportState,
} from './importCocktailReducer';
import { recipeBottleChoices } from './recipeBottleChoices';
import { emptyResolutions } from './importResolutions';

function recipe(name: string): CocktailExportFormat {
  return {
    version: 1,
    exportedAt: '2026-10-12T00:00:00.000Z',
    cocktail: { name, description: null, notes: null, tags: [], ingredients: [], instructions: [] },
  };
}

const preview: ImportPreviewResponse = {
  cocktail: { name: 'Mojito', description: null, tags: [], alreadyExists: false },
  units: [],
  categories: [],
  bottles: [],
  ingredients: [
    { ref: buildIngredientRef({ name: 'Mint' }), existingMatch: null, status: 'missing' },
  ],
  negativeQuantities: [],
};

function run(state: CocktailImportState, ...actions: CocktailImportAction[]): CocktailImportState {
  return actions.reduce(importCocktailReducer, state);
}

function loaded(...names: string[]): CocktailImportState {
  return run(initialCocktailImportState, { type: 'LOADED', recipes: names.map(recipe) });
}

const toConfirm: CocktailImportAction[] = [
  { type: 'PREVIEW_REQUESTED' },
  { type: 'PREVIEW_OK', readsBeforePreview: 0, preview },
  { type: 'NEXT' },
];

describe('importCocktailReducer', () => {
  it('keeps the corrected quantities through a new preview, and drops them for the next recipe', () => {
    const corrected = run(
      loaded('Mojito', 'Punch'),
      ...toConfirm,
      { type: 'QUANTITY_CORRECTED', line: 1, value: '2' },
      { type: 'PREVIEW_REQUESTED' },
      { type: 'PREVIEW_OK', readsBeforePreview: 0, preview },
    );
    expect(corrected.quantityCorrections).toEqual({ 1: '2' });

    expect(run(corrected, { type: 'SKIP' }).quantityCorrections).toEqual({});
  });

  it('loads the recipes and starts over', () => {
    const previous = run(loaded('Mojito'), ...toConfirm, {
      type: 'CONFIRM_FAILED',
      message: 'Boom',
    });

    const state = run(previous, { type: 'LOADED', recipes: [recipe('Negroni')] });

    expect(state).toEqual({ ...initialCocktailImportState, recipes: [recipe('Negroni')] });
  });

  it('requests the preview, then resolves the entities automatically', () => {
    const requested = run(loaded('Mojito'), { type: 'PREVIEW_REQUESTED' });
    expect(requested.step).toBe('previewing');

    const state = run(requested, { type: 'PREVIEW_OK', readsBeforePreview: 3, preview });
    expect(state.readsBeforePreview).toBe(3);
    expect(state.step).toBe('resolve');
    expect(state.preview).toBe(preview);
    expect(state.resolutions.ingredients.mint).toEqual({
      action: 'create',
      data: { name: 'Mint', icon: null, nameTranslations: null },
    });
  });

  it('keeps the choices the admin makes', () => {
    const resolutions = {
      ...emptyResolutions(),
      ingredients: { mint: { action: 'skip' as const } },
    };

    const state = run(loaded('Mojito'), { type: 'RESOLUTIONS_CHANGED', preview, resolutions });

    expect(state.resolutions).toBe(resolutions);
  });

  describe('refresh of the current recipe', () => {
    const bottle = (key: string, matchId: number | null): ImportPreviewResponse['bottles'][0] => {
      const ref = buildBottleRef({ key, line: Number(key), name: `Bottle ${key}` });
      return matchId === null
        ? { ref, status: 'missing', existingMatch: null }
        : {
            ref,
            status: 'matched',
            existingMatch: buildBottle({
              id: matchId,
              name: ref.name,
              category: buildCategory({ id: 10, name: ref.categoryName }),
            }),
          };
    };
    const withBottles = (...matchIds: (number | null)[]): ImportPreviewResponse => ({
      ...preview,
      bottles: matchIds.map((id, index) => bottle(String(index), id)),
    });
    const pick: EntityResolutionAction = { action: 'use_existing', existingId: 40, explicit: true };

    it.each([201, null])(
      'keeps lost reuse through a source edit and a new match on the same occurrence (%s)',
      (id) => {
        const current = withBottles(101, id);
        const initial = run(loaded('Punch'), {
          type: 'PREVIEW_OK',
          preview: current,
          readsBeforePreview: 0,
        });
        expect(initial.resolutions.bottles['1']?.action).toBe(id ? 'use_existing' : 'create');
        const shared = { action: 'reuse_created', createdKey: '0', explicit: true } as const;
        const state = run(initial, {
          type: 'RESOLUTIONS_CHANGED',
          preview: current,
          resolutions: {
            ...initial.resolutions,
            bottles: { ...initial.resolutions.bottles, 1: shared },
          },
        });
        const split = recipeBottleChoices(current, state.resolutions, {
          bottles: [],
          categories: [],
          units: [],
          ingredients: [],
          categoryTypes: [],
          hasError: false,
          areBottlesKnown: false,
          bottleRead: 'none',
        });
        const edit = run(state, {
          type: 'RESOLUTIONS_CHANGED',
          preview: split.preview,
          resolutions: { ...split.resolutions, bottles: { ...split.resolutions.bottles, 0: pick } },
        });
        const pending = { action: 'reuse_created', explicit: true };
        expect(edit.resolutions.bottles).toEqual({ 0: pick, 1: pending });
        const refreshed = run(edit, {
          type: 'PREVIEW_OK',
          preview: withBottles(101, 202),
          readsBeforePreview: 0,
        });
        expect(refreshed.resolutions.bottles).toEqual({ 0: pick, 1: pending });
      },
    );

    /** In the second recipe of a batch: the choices made, then the preview read again. */
    function refresh(
      before: ImportPreviewResponse,
      choices: Partial<CocktailImportState['resolutions']>,
      after: ImportPreviewResponse,
    ) {
      const second = run(
        loaded('Mojito', 'Punch'),
        ...toConfirm,
        { type: 'CONFIRM_OK', cocktail: { id: 7, name: 'Mojito' } },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: before },
      );
      return run(
        second,
        {
          type: 'RESOLUTIONS_CHANGED',
          preview: before,
          resolutions: { ...second.resolutions, ...choices },
        },
        { type: 'QUANTITY_CORRECTED', line: 0, value: '2' },
        { type: 'NEXT' },
        { type: 'CONFIRM_FAILED', message: 'Stale stock' },
        { type: 'PREVIEW_REQUESTED' },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: after },
      );
    }

    it('keeps the bottles picked by hand whose matches did not change', () => {
      const automatic: EntityResolutionAction = { action: 'use_existing', existingId: 1 };
      const state = refresh(
        withBottles(1, 2, null, 4),
        // The last one was deduced from the category, not picked: it is worked out again
        { bottles: { '0': automatic, '1': pick, '2': pick, '3': automatic } },
        withBottles(5, 6, null, 4),
      );
      expect(state.resolutions.bottles).toEqual({
        '0': { action: 'use_existing', existingId: 5 },
        '1': { action: 'use_existing', existingId: 6 },
        '2': pick,
        '3': { action: 'use_existing', existingId: 4 },
      });
    });

    it('does not replace a substitute with a new match for the missing bottle', () => {
      const state = refresh(withBottles(null), { bottles: { '0': pick } }, withBottles(1));
      expect(state.resolutions.bottles['0']).toEqual(pick);
    });

    it('keeps a preview substitute only for its own occurrence and recipe', () => {
      const missing = withBottles(null, null);
      const first = run(
        loaded('Mojito', 'Punch'),
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: missing },
        {
          type: 'RESOLUTIONS_CHANGED',
          preview: missing,
          resolutions: {
            ...emptyResolutions(),
            bottles: { 0: pick, 1: { ...pick, existingId: 43 } },
          },
        },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: withBottles(40, null) },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: missing },
      );
      const checked = recipeBottleChoices(missing, first.resolutions, {
        categories: [],
        units: [],
        ingredients: [],
        categoryTypes: [],
        hasError: false,
        bottles: [],
        areBottlesKnown: true,
        bottleRead: 'beforePreview',
        substitutes: first.substitutes,
      });
      expect(checked.resolutions.bottles).toEqual({
        0: pick,
        1: { action: 'use_existing', explicit: true },
      });
      const second = run(
        first,
        { type: 'SKIP' },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: missing },
      );
      expect(second.substitutes.size).toBe(0);
      expect(second.resolutions.bottles[0]?.action).toBe('create');
    });

    it.each([null, 45])('keeps the replacement across another refresh to %s', (id) => {
      const first = refresh(withBottles(null), { bottles: { '0': pick } }, withBottles(44));
      const replacement = { ...pick, existingId: 42 };
      const second = run(
        first,
        {
          type: 'RESOLUTIONS_CHANGED',
          preview: withBottles(44),
          resolutions: { ...first.resolutions, bottles: { '0': replacement } },
        },
        { type: 'PREVIEW_REQUESTED' },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: withBottles(id) },
      );
      expect(second.resolutions.bottles['0']).toEqual(replacement);
      const category = buildCategory({ name: 'Rhum' });
      const chosen = buildBottle({ id: 42, name: 'Dorado', category });
      const remaining = id === null ? [] : [buildBottle({ id, name: 'Bottle 0', category })];
      const checked = (bottles: typeof remaining) =>
        recipeBottleChoices(second.preview!, second.resolutions, {
          bottles,
          categories: [category],
          units: [],
          ingredients: [],
          categoryTypes: [],
          hasError: false,
          areBottlesKnown: true,
          bottleRead: 'sincePreview',
        }).resolutions.bottles['0'];
      expect(checked([...remaining, chosen])).toEqual(replacement);
      expect(checked(remaining)).toEqual({ action: 'use_existing', explicit: true });
      const changed = withBottles(46);
      changed.bottles[0]!.ref.name = 'Another bottle';
      const next = run(second, { type: 'PREVIEW_OK', readsBeforePreview: 0, preview: changed });
      expect(next.resolutions.bottles['0']).toEqual({ action: 'use_existing', existingId: 46 });
    });

    it('keeps the edits to the other entities and replaces the old suggestions', () => {
      const edited = { action: 'create' as const, data: { name: 'Fresh mint', icon: null } };
      const found: ImportPreviewResponse = {
        ...preview,
        ingredients: [
          {
            ref: buildIngredientRef({ name: 'Mint' }),
            status: 'matched',
            existingMatch: { id: 3, name: 'Mint', icon: null, isAvailable: true },
          },
        ],
      } as ImportPreviewResponse;
      expect(
        refresh(preview, { ingredients: { mint: edited } }, found).resolutions.ingredients.mint,
      ).toEqual(edited);
      expect(refresh(preview, {}, found).resolutions.ingredients.mint).toEqual({
        action: 'use_existing',
        existingId: 3,
      });
    });

    it('leaves the rest of the batch as it is', () => {
      const state = refresh(withBottles(1), {}, withBottles(2));
      expect(state).toMatchObject({ step: 'resolve', currentIndex: 1, error: null });
      expect(state.results[0]).toEqual({ name: 'Mojito', success: true, id: 7 });
      expect(state.quantityCorrections).toEqual({ 0: '2' });
    });
  });

  it('moves to the confirmation only from the resolve step', () => {
    expect(run(loaded('Mojito'), { type: 'NEXT' }).step).toBe('upload');
    expect(run(loaded('Mojito'), ...toConfirm).step).toBe('confirm');
  });

  it('shows the success screen for a single recipe', () => {
    const state = run(loaded('Mojito'), ...toConfirm, {
      type: 'CONFIRM_OK',
      cocktail: { id: 7, name: 'Mojito' },
    });

    expect(state.step).toBe('success');
    expect(state.results).toEqual({ 0: { name: 'Mojito', success: true, id: 7 } });
  });

  it('moves to the next recipe of a batch after a success, then to the summary', () => {
    const second = run(loaded('Mojito', 'Negroni'), ...toConfirm, {
      type: 'CONFIRM_OK',
      cocktail: { id: 7, name: 'Mojito' },
    });
    expect(second).toMatchObject({
      step: 'previewing',
      currentIndex: 1,
      preview: null,
      resolutions: emptyResolutions(),
    });

    const done = run(
      second,
      { type: 'PREVIEW_OK', readsBeforePreview: 0, preview },
      { type: 'NEXT' },
      { type: 'CONFIRM_OK', cocktail: { id: 8, name: 'Negroni' } },
    );
    expect(done.step).toBe('batchSummary');
    expect(Object.keys(done.results)).toEqual(['0', '1']);
  });

  it('records a failed confirmation, then replaces it when the retry succeeds', () => {
    const failed = run(
      loaded('Mojito', 'Negroni', 'Daiquiri'),
      ...toConfirm,
      { type: 'CONFIRM_OK', cocktail: { id: 1, name: 'Mojito' } },
      { type: 'PREVIEW_OK', readsBeforePreview: 0, preview },
      { type: 'NEXT' },
      { type: 'CONFIRM_FAILED', message: 'Boom' },
    );
    expect(failed).toMatchObject({ step: 'error', error: 'Boom', failedRequest: 'confirm' });
    expect(failed.results[1]).toEqual({ name: 'Negroni', success: false });

    const retried = run(failed, { type: 'RETRY' });
    expect(retried).toMatchObject({ step: 'resolve', error: null, preview });

    const done = run(
      retried,
      { type: 'NEXT' },
      { type: 'CONFIRM_OK', cocktail: { id: 2, name: 'Negroni' } },
      { type: 'PREVIEW_OK', readsBeforePreview: 0, preview },
      { type: 'NEXT' },
      { type: 'CONFIRM_OK', cocktail: { id: 3, name: 'Daiquiri' } },
    );
    expect(done.step).toBe('batchSummary');
    expect(Object.values(done.results)).toEqual([
      { name: 'Mojito', success: true, id: 1 },
      { name: 'Negroni', success: true, id: 2 },
      { name: 'Daiquiri', success: true, id: 3 },
    ]);
  });

  it('keeps the details of a refused confirmation until the retry', () => {
    const details = ['Row 2: unit "cl" is neither matched nor created'];
    const failed = run(loaded('Mojito'), ...toConfirm, {
      type: 'CONFIRM_FAILED',
      message: 'Unresolved',
      details,
    });
    expect(failed).toMatchObject({ step: 'error', error: 'Unresolved', errorDetails: details });

    expect(run(failed, { type: 'RETRY' })).toMatchObject({
      step: 'resolve',
      error: null,
      errorDetails: [],
    });
  });

  it('shows an error screen when the preview of a recipe in the batch fails', () => {
    const state = run(
      loaded('Mojito', 'Negroni'),
      ...toConfirm,
      { type: 'CONFIRM_OK', cocktail: { id: 1, name: 'Mojito' } },
      { type: 'PREVIEW_FAILED', message: 'Invalid recipe' },
    );

    expect(state).toMatchObject({
      step: 'error',
      currentIndex: 1,
      preview: null,
      error: 'Invalid recipe',
      failedRequest: 'preview',
    });
    expect(canGoBack(state)).toBe(false);
  });

  it('requests the preview again on retry after a failed preview', () => {
    const state = run(
      loaded('Mojito'),
      { type: 'PREVIEW_REQUESTED' },
      { type: 'PREVIEW_FAILED', message: 'Down' },
      { type: 'RETRY' },
    );

    expect(state).toMatchObject({ step: 'previewing', error: null, failedRequest: null });
  });

  it('ignores a retry outside the error screen', () => {
    const state = loaded('Mojito');

    expect(run(state, { type: 'RETRY' })).toBe(state);
  });

  it('skips a failed recipe: recorded as not imported, the batch goes on', () => {
    const failed = run(
      loaded('Mojito', 'Negroni'),
      { type: 'PREVIEW_REQUESTED' },
      { type: 'PREVIEW_FAILED', message: 'Down' },
    );

    const next = run(failed, { type: 'SKIP' });
    expect(next).toMatchObject({ step: 'previewing', currentIndex: 1, error: null });
    expect(next.results).toEqual({ 0: { name: 'Mojito', success: false } });

    const done = run(next, { type: 'PREVIEW_FAILED', message: 'Down' }, { type: 'SKIP' });
    expect(done.step).toBe('batchSummary');
    expect(done.results[1]).toEqual({ name: 'Negroni', success: false });
  });

  describe('BACK', () => {
    it('goes from the confirmation to the resolve step', () => {
      expect(run(loaded('Mojito'), ...toConfirm, { type: 'BACK' }).step).toBe('resolve');
    });

    it('goes back to the file from the first recipe only', () => {
      const first = run(
        loaded('Mojito', 'Negroni'),
        { type: 'PREVIEW_REQUESTED' },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview },
      );
      expect(canGoBack(first)).toBe(true);
      expect(run(first, { type: 'BACK' }).step).toBe('upload');

      const second = run(
        first,
        { type: 'NEXT' },
        { type: 'CONFIRM_OK', cocktail: { id: 1, name: 'Mojito' } },
        { type: 'PREVIEW_OK', readsBeforePreview: 0, preview },
      );
      expect(canGoBack(second)).toBe(false);
      expect(run(second, { type: 'BACK' })).toBe(second);
    });

    it('goes back to the file after the first preview failed', () => {
      const failed = run(
        loaded('Mojito'),
        { type: 'PREVIEW_REQUESTED' },
        { type: 'PREVIEW_FAILED', message: 'Down' },
      );

      expect(canGoBack(failed)).toBe(true);
      expect(run(failed, { type: 'BACK' })).toMatchObject({ step: 'upload', error: null });
    });

    it('stays on the error screen of a failed confirmation: "Try again" goes back', () => {
      const failed = run(loaded('Mojito'), ...toConfirm, {
        type: 'CONFIRM_FAILED',
        message: 'Boom',
      });

      expect(canGoBack(failed)).toBe(false);
      expect(run(failed, { type: 'BACK' })).toBe(failed);
    });

    it('has nowhere to go from the file step', () => {
      expect(canGoBack(loaded('Mojito'))).toBe(false);
    });
  });
});
