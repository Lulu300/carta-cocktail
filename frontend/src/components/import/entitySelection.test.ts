import { describe, expect, it } from 'vitest';
import type { EntityResolutionAction, ImportEntityResolution } from '../../types';
import {
  entitySelection,
  matchStatusPresentation,
  mergedConversionGap,
  type MatchPresentation,
} from './entitySelection';
import type { ExistingRows, ImportEntityType } from './importResolutions';

const havana = { id: 1, name: 'Havana', categoryId: 9, category: { name: 'Rhum' } };
const maison = { id: 2, name: 'Maison', categoryId: 9, category: { name: 'RHUM' } };
const gordon = { id: 3, name: 'Gordon', categoryId: 8, category: { name: 'Gin' } };
const stock = [havana, maison, gordon];

const missing: ImportEntityResolution = {
  ref: { name: 'Havana', categoryName: 'Rhum' },
  status: 'missing',
  existingMatch: null,
};
const matched: ImportEntityResolution = { ...missing, status: 'matched', existingMatch: maison };
const ambiguous: ImportEntityResolution = {
  ...missing,
  status: 'ambiguous',
  ambiguousMatches: [havana, maison],
};

const NO_ROWS: ExistingRows = { categoryTypes: [], categories: [], units: [] };

describe('entitySelection', () => {
  it.each([matched, missing])(
    'clears only the displayed choice after lost reuse ($status)',
    (entity) => {
      const lost = { action: 'reuse_created', explicit: true } as const;
      const automatic =
        entity.status === 'matched'
          ? { action: 'use_existing' as const, existingId: maison.id }
          : { action: 'create' as const };
      const initial = entitySelection(entity, 'bottles', stock, automatic);
      expect(initial.choice).toBe(automatic.action);
      expect(initial.selectedId).toBe(automatic.existingId ?? '');
      expect(entitySelection(entity, 'bottles', stock, lost)).toEqual({
        ...initial,
        choice: undefined,
        selectedId: '',
      });
    },
  );

  it.each<[string, ImportEntityResolution, ImportEntityType, object]>([
    ['uses the match', matched, 'bottles', { choice: 'use_existing', suggestedId: 2 }],
    ['creates a missing entity', missing, 'ingredients', { choice: 'create', suggestedId: 1 }],
    [
      'never picks one of several substitutes for a missing bottle',
      missing,
      'bottles',
      { choice: 'create', suggestedId: undefined, selectedId: '' },
    ],
    [
      'never picks one of several matches',
      ambiguous,
      'bottles',
      { choice: 'use_existing', suggestedId: undefined, selectedId: '' },
    ],
  ])('without a choice, %s', (_case, entity, type, expected) => {
    expect(entitySelection(entity, type, stock, undefined)).toMatchObject(expected);
  });

  it.each([
    ['another bottle', matched, [maison], maison.id],
    ['a creation', missing, [], undefined],
  ])('offers %s without selecting it while the choice is required', (_case, entity, rows, id) => {
    const held: EntityResolutionAction = { action: 'use_existing' };
    expect(entitySelection(entity, 'bottles', rows, held, true)).toEqual({
      choice: undefined,
      options: rows,
      suggestedId: id,
      selectedId: '',
    });
    expect(matchStatusPresentation(entity, 'bottles', held, NO_ROWS)).toEqual({
      tone: 'danger',
      labelKey: 'cocktails.importWizard.chooseBottle',
    });
  });

  it('shows the choice of the admin, not the suggestion', () => {
    const picked: EntityResolutionAction = { action: 'use_existing', existingId: 1 };
    expect(entitySelection(matched, 'bottles', stock, picked)).toMatchObject({
      choice: 'use_existing',
      suggestedId: 2,
      selectedId: 1,
    });
  });

  it.each<[string, ImportEntityResolution, number[]]>([
    ['the category of the file, whatever its case', missing, [1, 2]],
    ['the category chosen instead', { ...missing, targetCategoryId: 8 }, [3]],
    ['no bottle for a category to create', { ...missing, targetCategoryId: null }, []],
    ['every bottle when the file gives no category', { ...missing, ref: { name: 'X' } }, [1, 2, 3]],
  ])('offers the bottles of %s', (_case, entity, ids) => {
    const { options } = entitySelection(entity, 'bottles', stock, undefined);
    expect(options.map(({ id }) => id)).toEqual(ids);
  });

  it.each(['substitute', 'matched', 'ambiguous'])(
    'filters the original category after reassignment (%s)',
    (source) => {
      const ref = { name: 'Maison', categoryName: 'Rhum' };
      const bottle = { id: 43, name: 'Maison', categoryId: 10, category: { name: 'Rhum' } };
      const dorado = { id: 42, name: 'Dorado', categoryId: 11, category: { name: 'Gin' } };
      const entity: ImportEntityResolution = {
        ref,
        targetCategoryId: 11,
        existingMatch: source === 'matched' ? bottle : null,
        status:
          source === 'substitute' ? 'missing' : source === 'matched' ? 'matched' : 'ambiguous',
        ambiguousMatches: source === 'ambiguous' ? [bottle, dorado] : undefined,
      };
      const manual = { action: 'use_existing', explicit: true, existingId: 43 } as const;
      const fallback = source === 'substitute' ? bottle : undefined;
      expect(
        entitySelection(entity, 'bottles', [dorado, bottle], manual, false, fallback),
      ).toMatchObject({
        options: [dorado],
        selectedId: '',
        suggestedId: undefined,
      });
      if (source === 'matched')
        expect(entitySelection(entity, 'bottles', [dorado], undefined)).toMatchObject({
          selectedId: '',
          suggestedId: undefined,
        });
      const stillInGin = { ...dorado, id: 43, name: 'Clairin' };
      expect(
        entitySelection(entity, 'bottles', [dorado, stillInGin], manual, false, fallback),
      ).toMatchObject({
        options: [dorado, stillInGin],
        selectedId: 43,
      });
    },
  );

  it('lists the matches of the backend while the stock is loading', () => {
    expect(entitySelection(ambiguous, 'bottles', [], undefined).options).toEqual([havana, maison]);
  });

  it('offers the same candidates before and after the admin picks one', () => {
    const pick = { action: 'use_existing', explicit: true, existingId: maison.id } as const;
    for (const choice of [undefined, pick]) {
      expect(entitySelection(ambiguous, 'bottles', [havana], choice, false).options).toEqual([
        maison,
        havana,
      ]);
      expect(entitySelection(ambiguous, 'bottles', [havana], choice, true).options).toEqual([
        havana,
      ]);
    }
  });

  it('only uses preview candidates as a fallback until the destination stock arrives', () => {
    const pick = { action: 'use_existing', explicit: true, existingId: maison.id } as const;
    expect(entitySelection(matched, 'bottles', [havana], pick, false)).toMatchObject({
      selectedId: maison.id,
      options: [maison, havana],
    });
    expect(entitySelection(matched, 'bottles', [havana], pick, true)).toMatchObject({
      selectedId: '',
      suggestedId: undefined,
      options: [havana],
    });
    const valid = { ...pick, existingId: havana.id };
    expect(entitySelection(matched, 'bottles', [havana], valid, true)).toMatchObject({
      selectedId: havana.id,
      suggestedId: havana.id,
      options: [havana],
    });
  });

  it('does not show the only option in place of a pending or lost substitute', () => {
    const pick = { action: 'use_existing', explicit: true } as const;
    for (const choice of [pick, { ...pick, existingId: havana.id }]) {
      expect(entitySelection(missing, 'bottles', [maison], choice)).toMatchObject({
        selectedId: '',
        suggestedId: undefined,
      });
    }
  });
});

describe('matchStatusPresentation', () => {
  const emptyRows: ExistingRows = { categoryTypes: [], categories: [], units: [] };
  const rowsWithTwins: ExistingRows = {
    categoryTypes: [{ name: 'SPIRIT', color: 'amber', nameTranslations: null }],
    categories: [
      { id: 1, name: 'Rhum' },
      { id: 2, name: 'RHUM' },
    ],
    units: [
      { id: 1, name: 'Once', abbreviation: 'OZ', conversionFactorToMl: 30 },
      { id: 2, name: 'Once US', abbreviation: 'Oz', conversionFactorToMl: 29.57 },
    ],
  };

  const validBottleCreate: EntityResolutionAction = {
    action: 'create',
    data: { name: 'Havana 3', categoryName: 'Rhum', capacityMl: 700, remainingPercent: 100 },
  };
  const invalidBottleCreate: EntityResolutionAction = {
    action: 'create',
    data: { name: '', categoryName: 'Rhum', capacityMl: 700, remainingPercent: 100 },
  };

  it.each<[string, EntityResolutionAction | undefined, MatchPresentation]>([
    [
      'unpicked ambiguous bottle',
      undefined,
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'use_existing without id',
      { action: 'use_existing' },
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'replaced bottle',
      { action: 'use_existing', existingId: 1 },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'valid creation',
      validBottleCreate,
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'invalid creation (blank name)',
      invalidBottleCreate,
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'reuse created',
      { action: 'reuse_created', createdKey: '0' },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'skipped bottle',
      { action: 'skip' },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
  ])('presents an ambiguous bottle: %s', (_case, resolution, expected) => {
    expect(matchStatusPresentation(ambiguous, 'bottles', resolution, emptyRows)).toEqual(expected);
  });

  it.each<[string, EntityResolutionAction | undefined, MatchPresentation]>([
    [
      'missing resolution (invalidated reuse)',
      undefined,
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'default valid creation',
      validBottleCreate,
      { tone: 'warning', labelKey: 'cocktails.importWizard.missing' },
    ],
    [
      'default incomplete creation',
      invalidBottleCreate,
      { tone: 'warning', labelKey: 'cocktails.importWizard.missing' },
    ],
    [
      'use_existing without id (lost substitute)',
      { action: 'use_existing', explicit: true },
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'picked substitute',
      { action: 'use_existing', existingId: 1, explicit: true },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'skipped missing bottle',
      { action: 'skip', explicit: true },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
  ])('presents a missing bottle: %s', (_case, resolution, expected) => {
    expect(matchStatusPresentation(missing, 'bottles', resolution, emptyRows)).toEqual(expected);
  });

  it.each<[string, EntityResolutionAction | undefined, MatchPresentation]>([
    [
      'missing resolution (invalidated reuse)',
      undefined,
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'automatic match id',
      { action: 'use_existing', existingId: maison.id },
      { tone: 'success', labelKey: 'cocktails.importWizard.matched' },
    ],
    [
      'different existing bottle',
      { action: 'use_existing', existingId: havana.id, explicit: true },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'lost substitute on matched bottle',
      { action: 'use_existing', explicit: true },
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'switched to valid creation',
      validBottleCreate,
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'switched to invalid creation',
      invalidBottleCreate,
      { tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' },
    ],
    [
      'switched to skip',
      { action: 'skip', explicit: true },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
  ])('presents a matched bottle: %s', (_case, resolution, expected) => {
    expect(matchStatusPresentation(matched, 'bottles', resolution, emptyRows)).toEqual(expected);
  });

  it.each<[string, ImportEntityType, EntityResolutionAction | undefined, MatchPresentation]>([
    [
      'unpicked ambiguous unit',
      'units',
      undefined,
      { tone: 'danger', labelKey: 'importMatches.ambiguous' },
    ],
    [
      'picked ambiguous unit',
      'units',
      { action: 'use_existing', existingId: 1 },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'ambiguous unit creation with conflicting abbreviation',
      'units',
      { action: 'create', data: { name: 'Once', abbreviation: 'oz' } },
      { tone: 'danger', labelKey: 'importMatches.ambiguous' },
    ],
    [
      'ambiguous unit creation with unique abbreviation',
      'units',
      { action: 'create', data: { name: 'Once', abbreviation: 'oz2' } },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'ambiguous category picked',
      'categories',
      { action: 'use_existing', existingId: 2 },
      { tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' },
    ],
    [
      'ambiguous category unpicked after cancel',
      'categories',
      { action: 'use_existing' },
      { tone: 'danger', labelKey: 'importMatches.ambiguous' },
    ],
  ])('presents ambiguous units and categories: %s', (_case, type, resolution, expected) => {
    expect(matchStatusPresentation(ambiguous, type, resolution, rowsWithTwins)).toEqual(expected);
  });

  it('handles non-bottle matched overrides, including incomplete creation and unpicked use_existing', () => {
    const matchedUnit: ImportEntityResolution = {
      ref: { name: 'Once', abbreviation: 'OZ' },
      status: 'matched',
      existingMatch: { id: 1, name: 'OZ' },
    };
    expect(
      matchStatusPresentation(
        matchedUnit,
        'units',
        { action: 'use_existing', existingId: 1 },
        rowsWithTwins,
      ),
    ).toEqual({ tone: 'success', labelKey: 'cocktails.importWizard.matched' });
    expect(
      matchStatusPresentation(
        matchedUnit,
        'units',
        { action: 'use_existing', existingId: 2 },
        rowsWithTwins,
      ),
    ).toEqual({ tone: 'info', labelKey: 'cocktails.importWizard.bottleChosen' });
    expect(
      matchStatusPresentation(
        matchedUnit,
        'units',
        { action: 'create', data: { name: 'Once', abbreviation: '' } },
        rowsWithTwins,
      ),
    ).toEqual({ tone: 'warning', labelKey: 'cocktails.importWizard.missing' });
    expect(
      matchStatusPresentation(matchedUnit, 'units', { action: 'use_existing' }, rowsWithTwins),
    ).toEqual({ tone: 'danger', labelKey: 'cocktails.importWizard.chooseBottle' });
    expect(matchStatusPresentation(matchedUnit, 'units', undefined, rowsWithTwins)).toEqual({
      tone: 'danger',
      labelKey: 'cocktails.importWizard.chooseBottle',
    });
  });
});

describe('mergedConversionGap', () => {
  const cl = { id: 1, name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 100 };
  const ref = { abbreviation: 'CL', conversionFactorToMl: 10 };
  const merged = { spellings: ['CL', 'Cl'], differingFields: [] };
  const gapOf = (entity: ImportEntityResolution, resolution: EntityResolutionAction | undefined) =>
    mergedConversionGap(
      entity,
      'units',
      resolution,
      entitySelection(entity, 'units', [cl], resolution),
      { units: [cl], categories: [], categoryTypes: [] },
    );
  const use: EntityResolutionAction = { action: 'use_existing', existingId: 1 };

  it('only concerns units whose spellings are merged', () => {
    const entity: ImportEntityResolution = { ref, status: 'matched', existingMatch: cl };

    expect(gapOf(entity, use)).toBeUndefined();
    expect(gapOf({ ...entity, ref: { ...ref, merged } }, use)).toEqual({
      unit: 'cl',
      inFile: 10,
      inStock: 100,
    });
  });

  it('waits for the choice between several matches', () => {
    const entity: ImportEntityResolution = {
      ref: { ...ref, merged },
      status: 'ambiguous',
      existingMatch: null,
      ambiguousMatches: [cl, { ...cl, id: 2 }],
    };

    expect(gapOf(entity, undefined)).toBeUndefined();
    expect(gapOf(entity, use)).toMatchObject({ inStock: 100 });
  });
});
