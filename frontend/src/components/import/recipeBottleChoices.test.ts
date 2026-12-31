import { describe, expect, it } from 'vitest';
import { buildBottle, buildBottleRef, buildCategory, buildCategoryRef } from '../../test/factories';
import type { ImportPreviewResponse } from '../../types';
import {
  buildAutoResolutions,
  countIncompleteResolutions,
  hasDuplicatePreferences,
} from './importResolutions';
import { recipeBottleChoices, replacedMatches } from './recipeBottleChoices';

const category = buildCategory({ id: 9, name: 'Rhum' });
const bottles = [1, 2].map((id) => buildBottle({ id, category, name: 'Maison' }));
const lists = {
  bottles,
  categories: [category],
  units: [],
  ingredients: [],
  categoryTypes: [],
  hasError: false,
  areBottlesKnown: true,
  bottleRead: 'sincePreview' as const,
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
  it.each(['matched', 'missing'] as const)(
    'keeps lost reuse unresolved across edits to the source (%s)',
    (status) => {
      const syrup = buildCategory({ id: 20, name: 'Sirop' });
      const match = buildBottle({ id: 201, name: 'Maison', category: syrup });
      const stock = { ...lists, categories: [syrup], bottles: status === 'matched' ? [match] : [] };
      const input: ImportPreviewResponse = {
        ...preview,
        categories: [
          ...preview.categories,
          { ref: buildCategoryRef({ name: 'Sirop' }), status: 'matched', existingMatch: syrup },
        ],
        bottles: [
          ...preview.bottles,
          {
            ref: buildBottleRef({ key: '1', line: 1, name: 'Maison', categoryName: 'Sirop' }),
            existingMatch: status === 'matched' ? match : null,
            status,
          },
        ],
      };
      const choices = buildAutoResolutions(input);
      const initial = recipeBottleChoices(input, choices, stock);
      expect(initial.resolutions.bottles['1']).toEqual(choices.bottles['1']);
      expect(countIncompleteResolutions(input, initial.resolutions, stock)).toBe(0);

      const joined = buildAutoResolutions(input);
      joined.categories.rum = { action: 'use_existing', existingId: syrup.id };
      joined.bottles['0'] = { ...choices.bottles['0']!, explicit: true };
      joined.bottles['1'] = { action: 'reuse_created', createdKey: '0', explicit: true };
      const shared = recipeBottleChoices(input, joined, stock);
      expect(shared.resolutions.bottles['1']).toEqual(joined.bottles['1']);
      const split = recipeBottleChoices(
        input,
        { ...shared.resolutions, categories: choices.categories },
        stock,
      );
      expect(countIncompleteResolutions(input, split.resolutions, stock)).toBe(1);
      const edited = {
        ...split.resolutions,
        bottles: { ...split.resolutions.bottles, 0: { action: 'skip', explicit: true } as const },
      };
      const checked = recipeBottleChoices(input, edited, stock);
      expect(countIncompleteResolutions(input, checked.resolutions, stock)).toBe(1);
      expect(checked.invalidated).toBeUndefined();
      expect(checked.resolutions.bottles['1']).toEqual({ action: 'reuse_created', explicit: true });
    },
  );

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

  describe('a choice required after a replaced match', () => {
    const [first, second] = bottles;
    const reassigned = buildAutoResolutions(preview);
    reassigned.categories.rum = { action: 'use_existing', existingId: category.id };
    const required = new Set(['0']);

    it.each([
      ['another bottle', [second!]],
      ['a creation', []],
      ['the first match, back again', [first!]],
    ])('withholds the proposal of %s until the admin chooses', (_case, stock) => {
      const input = { ...lists, bottles: stock };
      const proposed = recipeBottleChoices(preview, reassigned, input);
      expect(countIncompleteResolutions(proposed.preview, proposed.resolutions, input)).toBe(0);
      const held = recipeBottleChoices(preview, reassigned, input, required);
      expect(held.preview).toEqual(proposed.preview);
      expect(held.resolutions.bottles['0']).toEqual({ action: 'use_existing' });
      expect(countIncompleteResolutions(held.preview, held.resolutions, input)).toBe(1);

      const chosen = { ...proposed.resolutions.bottles['0']!, explicit: true };
      const settled = recipeBottleChoices(
        preview,
        { ...reassigned, bottles: { 0: chosen } },
        input,
        required,
      );
      expect(settled.resolutions.bottles['0']).toEqual(chosen);
    });

    it('leaves the other occurrences and an ambiguous match as they are', () => {
      const input = { ...lists, bottles: [second!] };
      expect(recipeBottleChoices(preview, reassigned, input, new Set(['1']))).toEqual(
        recipeBottleChoices(preview, reassigned, input),
      );
      expect(recipeBottleChoices(preview, reassigned, lists, required)).toEqual(
        recipeBottleChoices(preview, reassigned, lists),
      );
    });

    it('names only the automatic matches replaced by another complete proposal', () => {
      const match = (existingId: number) => ({ action: 'use_existing', existingId }) as const;
      const before = { a: match(1), b: match(1), c: match(1), d: match(1), e: match(1) };
      const after = {
        a: match(2),
        b: { action: 'create' } as const,
        c: match(1),
        e: { ...match(2), explicit: true },
      };
      expect(replacedMatches(before, after)).toEqual(['a', 'b']);
    });
  });

  describe('a substitute picked in the destination category', () => {
    const clairin = buildBottle({ id: 3, name: 'Clairin', category });
    const choices = buildAutoResolutions(preview);
    choices.categories.rum = { action: 'use_existing', existingId: category.id };
    const manual = { action: 'use_existing', explicit: true, existingId: clairin.id } as const;
    choices.bottles['0'] = manual;
    const substitute = (rows: typeof bottles, areBottlesKnown = true) =>
      recipeBottleChoices(preview, choices, {
        ...lists,
        bottles: rows,
        areBottlesKnown,
        bottleRead: areBottlesKnown ? 'sincePreview' : 'none',
      });

    it('keeps a valid choice and waits for a successful read before ruling it out', () => {
      expect(substitute([clairin]).resolutions.bottles['0']).toEqual(manual);
      expect(substitute([], false).resolutions.bottles['0']).toEqual(manual);
      expect(substitute(bottles, false).resolutions.bottles['0']).toEqual(manual);
    });

    it('checks a stock-only pick against the last successful read even if another preview started', () => {
      const current = (bottles: typeof lists.bottles) =>
        recipeBottleChoices(preview, choices, {
          ...lists,
          bottles,
          areBottlesKnown: false,
          bottleRead: 'beforePreview',
        }).resolutions.bottles['0'];
      expect(current([clairin])).toEqual(manual);
      expect(current([])).toEqual({ action: 'use_existing', explicit: true });
    });

    it.each(['matched', 'ambiguous'] as const)(
      'checks the actual stock despite a stale %s candidate',
      (status) => {
        const renamed = { ...clairin, name: 'Maison' };
        const input: ImportPreviewResponse = {
          ...preview,
          categories: [{ ref: buildCategoryRef(), existingMatch: category, status: 'matched' }],
          bottles: [
            {
              ref: buildBottleRef({ name: 'Maison' }),
              status,
              existingMatch: status === 'matched' ? renamed : null,
              ambiguousMatches: status === 'ambiguous' ? [...bottles, renamed] : undefined,
            },
          ],
        };
        const resolutions = { ...buildAutoResolutions(input), bottles: { '0': manual } };
        const current = (areBottlesKnown: boolean, hasReadStockSincePreview: boolean) =>
          recipeBottleChoices(input, resolutions, {
            ...lists,
            areBottlesKnown,
            bottleRead: hasReadStockSincePreview ? 'sincePreview' : 'beforePreview',
          }).resolutions.bottles['0'];
        expect(current(false, false)).toEqual(manual);
        expect(current(true, false)).toEqual(manual);
        const lost = { action: 'use_existing', explicit: true };
        expect(current(true, true)).toEqual(lost);
        expect(current(false, true)).toEqual(lost);
      },
    );

    it('requires a new choice after a move or deletion, even with one match left', () => {
      const moved = buildBottle({ id: clairin.id, name: clairin.name, categoryId: 10 });
      for (const rows of [[], [moved], [bottles[0]!], [...bottles, moved]]) {
        const result = substitute(rows);
        expect(result.resolutions.bottles['0']).toEqual({ action: 'use_existing', explicit: true });
        expect(countIncompleteResolutions(result.preview, result.resolutions, lists)).toBe(1);
      }
    });
  });

  describe('a preference the file puts in another category than its line', () => {
    const rum = buildCategory({ id: 11, name: 'Rum' });
    const whisky = buildCategory({ id: 12, name: 'Whisky' });
    const namesake = buildBottle({ id: 21, name: 'Maison', category: rum });
    const other = buildBottle({ id: 22, name: 'Clairin', category: rum });
    const malt = buildBottle({ id: 23, name: 'Maison', category: whisky });
    const stock = { ...lists, categories: [rum, whisky], bottles: [namesake, other, malt] };
    const ref = buildBottleRef({
      key: '0/0',
      preferredIndex: 0,
      name: 'Maison',
      categoryName: 'Rum',
      conflictingCategoryName: 'Whisky',
    });
    const conflict: ImportPreviewResponse = {
      ...preview,
      categories: [rum, whisky].map((row) => ({
        ref: buildCategoryRef({ name: row.name }),
        status: 'matched',
        existingMatch: row,
      })),
      bottles: [{ ref, status: 'ambiguous', existingMatch: null, ambiguousMatches: [namesake] }],
    };
    const pick = (existingId: number) =>
      ({ action: 'use_existing', explicit: true, existingId }) as const;

    it('has no choice until the admin makes one, even once the category is changed', () => {
      const choices = buildAutoResolutions(conflict);
      expect(recipeBottleChoices(conflict, choices, stock).resolutions.bottles).toEqual({});
      // The new destination holds a single bottle of that name: still not picked
      choices.categories.rum = { action: 'use_existing', existingId: whisky.id };
      const changed = recipeBottleChoices(conflict, choices, stock);
      expect(changed.preview.bottles[0]).toMatchObject({
        targetCategoryId: whisky.id,
        status: 'ambiguous',
        existingMatch: null,
        ambiguousMatches: [malt],
      });
      expect(changed.resolutions.bottles).toEqual({});
    });

    it('is open again when the bottle chosen has left the category or the stock', () => {
      const choices = buildAutoResolutions(conflict);
      choices.bottles['0/0'] = pick(other.id);
      const chosenIn = (rows: typeof stock.bottles) =>
        recipeBottleChoices(conflict, choices, { ...stock, bottles: rows }).resolutions.bottles;
      expect(chosenIn(stock.bottles)).toEqual({ '0/0': pick(other.id) });
      const moved = { ...other, categoryId: whisky.id, category: whisky };
      expect(chosenIn([namesake, moved, malt])).toEqual({});
      expect(chosenIn([namesake, malt])).toEqual({});
      choices.bottles['0/0'] = { action: 'skip', explicit: true };
      expect(chosenIn([])).toEqual({ '0/0': { action: 'skip', explicit: true } });
    });

    it('cannot reuse a bottle the import creates', () => {
      const line = buildBottleRef({ key: '1', line: 1, name: 'Maison', categoryName: 'Rum' });
      const input: ImportPreviewResponse = {
        ...conflict,
        bottles: [{ ref: line, status: 'missing', existingMatch: null }, conflict.bottles[0]!],
      };
      const result = recipeBottleChoices(input, buildAutoResolutions(input), stock);
      expect(result.resolutions.bottles['1']).toMatchObject({ action: 'create' });
      expect(result.reusable['0/0']).toEqual([]);
    });

    it('counts as a bottle of the category the file gives it when names repeat', () => {
      const line = buildBottleRef({ key: '1', line: 1, name: 'Maison', categoryName: 'Gin' });
      const gin = {
        ref: buildCategoryRef({ name: 'Gin' }),
        status: 'missing' as const,
        existingMatch: null,
      };
      const input: ImportPreviewResponse = {
        ...conflict,
        categories: [...conflict.categories, gin],
        bottles: [conflict.bottles[0]!, { ref: line, status: 'missing', existingMatch: null }],
      };
      const statusIn = (category: number) => {
        const choices = buildAutoResolutions(input);
        choices.categories.gin = { action: 'use_existing', existingId: category };
        return recipeBottleChoices(input, choices, stock).preview.bottles[1]!.status;
      };
      expect(statusIn(rum.id)).toBe('matched');
      expect(statusIn(whisky.id)).toBe('ambiguous');
    });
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
    const lost = recipeBottleChoices(repeated, resolutions, lists).resolutions;
    expect(hasDuplicatePreferences(repeated, lost)).toBe(false);
    expect(countIncompleteResolutions(repeated, lost, lists)).toBe(2);
  });
});
