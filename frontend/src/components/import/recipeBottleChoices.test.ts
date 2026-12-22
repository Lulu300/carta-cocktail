import { describe, expect, it } from 'vitest';
import { buildBottle, buildBottleRef, buildCategory, buildCategoryRef } from '../../test/factories';
import type { ImportPreviewResponse } from '../../types';
import { buildAutoResolutions, hasDuplicatePreferences } from './importResolutions';
import { recipeBottleChoices } from './recipeBottleChoices';

const category = buildCategory({ id: 9, name: 'Rhum' });
const bottles = [1, 2].map((id) => buildBottle({ id, category, name: 'Maison' }));
const lists = {
  bottles,
  categories: [category],
  units: [],
  ingredients: [],
  categoryTypes: [],
  hasError: false,
};
const preview: ImportPreviewResponse = {
  cocktail: { name: 'Punch', tags: [], alreadyExists: false },
  units: [],
  ingredients: [],
  categories: [{ ref: buildCategoryRef({ name: 'Rum' }), status: 'missing', existingMatch: null }],
  bottles: [
    {
      ref: buildBottleRef({ name: 'Maison', categoryName: 'Rum' }),
      status: 'missing',
      existingMatch: null,
    },
  ],
  negativeQuantities: [],
};

describe('recipeBottleChoices', () => {
  it('keeps Maison under RUM out of Rum until the admin switches to RUM', () => {
    const rum = buildCategory({ id: 11, name: 'Rum' });
    const upper = buildCategory({ id: 12, name: 'RUM' });
    const local = buildBottle({ name: 'Maison', category: upper });
    const stock = { ...lists, categories: [rum, upper], bottles: [local] };
    const input: ImportPreviewResponse = {
      ...preview,
      categories: [
        { ref: buildCategoryRef({ name: 'Rum' }), status: 'matched', existingMatch: rum },
      ],
    };
    const choices = buildAutoResolutions(input);
    const initial = recipeBottleChoices(input, choices, stock);
    expect(initial.preview.bottles[0]).toMatchObject({
      targetCategoryId: 11,
      status: 'missing',
      existingMatch: null,
    });
    choices.categories.rum = { action: 'use_existing', existingId: 12 };
    const changed = recipeBottleChoices(input, choices, stock);
    expect(changed.preview.bottles[0]).toMatchObject({
      targetCategoryId: 12,
      status: 'matched',
      existingMatch: local,
    });
    expect(changed.resolutions.bottles['0']).toEqual({
      action: 'use_existing',
      existingId: local.id,
    });
  });

  it('requires a choice when the edited category name resolves to several local bottles', () => {
    const resolutions = buildAutoResolutions(preview);
    resolutions.categories.rum = { action: 'create', data: { name: 'RHUM' } };
    const result = recipeBottleChoices(preview, resolutions, lists);
    expect(result.preview.bottles[0]).toMatchObject({
      status: 'ambiguous',
      ambiguousMatches: bottles,
      targetCategoryId: 9,
    });
    expect(result.resolutions.bottles).toEqual({});
  });

  it('recognizes a duplicate preference by its creation key, even before a stock id exists', () => {
    const repeated: ImportPreviewResponse = {
      ...preview,
      bottles: [0, 1].map((preferredIndex) => ({
        ref: buildBottleRef({
          key: `0/${preferredIndex}`,
          preferredIndex,
          categoryName: 'Rum',
          name: 'Maison',
        }),
        status: 'ambiguous',
        existingMatch: null,
      })),
    };
    const resolutions = buildAutoResolutions(repeated);
    resolutions.bottles['0/0'] = {
      action: 'create',
      explicit: true,
      data: { name: 'Maison', capacityMl: 700 },
    };
    resolutions.bottles['0/1'] = { action: 'reuse_created', explicit: true, createdKey: '0/0' };
    const result = recipeBottleChoices(repeated, resolutions, lists);
    expect(hasDuplicatePreferences(repeated, result.resolutions)).toBe(true);
    delete resolutions.bottles['0/0'];
    expect(recipeBottleChoices(repeated, resolutions, lists).resolutions.bottles).toEqual({});
  });
});
