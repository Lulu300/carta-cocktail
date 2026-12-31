import { describe, expect, it } from 'vitest';
import type { Cocktail, SourceType } from '../../../types';
import { buildBottle, buildCocktailIngredient, buildUnit } from '../../../test/factories';
import {
  EMPTY_COCKTAIL_FORM,
  cocktailFormSchema,
  fromCocktail,
  sameRecipe,
  newIngredientRow,
  refusedPreferences,
  toCocktailInput,
  type CocktailFormValues,
  type IngredientRowValues,
  isKeptStoredDefect,
  withoutRowPreferences,
} from './cocktailFormSchema';

const EMPTY_ROW: IngredientRowValues = {
  sourceType: 'INGREDIENT',
  bottleId: null,
  categoryId: null,
  ingredientId: null,
  preferredBottleIds: [],
  quantity: 2,
  unitId: 1,
  storedLine: null,
};

function formWith(
  rows: IngredientRowValues[],
  overrides: Partial<CocktailFormValues> = {},
): CocktailFormValues {
  return { ...EMPTY_COCKTAIL_FORM, name: 'Mojito', ingredients: rows, ...overrides };
}

it('ignores only the order of preferences when comparing recipe drafts', () => {
  const first = { ...EMPTY_ROW, preferredBottleIds: [1, 2] };
  const second = { ...EMPTY_ROW, quantity: 3 };
  const steps = [{ text: 'Mix' }, { text: 'Pour' }];
  const initial = formWith([first, second], { instructions: steps });
  const withRows = (...rows: IngredientRowValues[]) => formWith(rows, { instructions: steps });
  expect(sameRecipe(initial, withRows({ ...first, preferredBottleIds: [2, 1] }, second))).toBe(
    true,
  );
  expect(sameRecipe(initial, withRows({ ...first, preferredBottleIds: [2] }, second))).toBe(false);
  expect(sameRecipe(initial, withRows(second, first))).toBe(false);
  expect(sameRecipe(initial, { ...initial, instructions: [...steps].reverse() })).toBe(false);
});

it('distinguishes a cleared quantity from an untouched or filled one', () => {
  const withQuantity = (quantity: number | null) => formWith([{ ...EMPTY_ROW, quantity }]);
  const cleared = withQuantity(Number.NaN);
  expect(sameRecipe(cleared, structuredClone(cleared))).toBe(true);
  expect(sameRecipe(cleared, withQuantity(null))).toBe(false);
  expect(sameRecipe(cleared, withQuantity(2))).toBe(false);
});

/** Error messages by path, e.g. { 'ingredients.0.bottleId': 'validation.sourceRequired' }. */
function errorsOf(values: CocktailFormValues): Record<string, string> {
  const result = cocktailFormSchema.safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(
    result.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
  );
}

describe('refusedPreferences', () => {
  const gin: IngredientRowValues = {
    ...EMPTY_ROW,
    sourceType: 'CATEGORY',
    categoryId: 1,
    preferredBottleIds: [7, 8],
  };
  const sent = { ids: ['a', 'b'], rows: [gin, gin] };
  const refusal = (line: number, id = 7, field = 'preferredBottleIds') => ({ line, field, id });

  it('groups the refused bottles by row, whatever the order of the refusal', () => {
    const references = [refusal(1), refusal(0, 1, 'unitId'), refusal(0, 8), refusal(1, 8)];
    expect(refusedPreferences([...references, refusal(1)], sent, sent)).toEqual(
      new Map([
        ['b', new Set([7, 8])],
        ['a', new Set([8])],
      ]),
    );
  });

  it('follows a row that moved, never the one that took its place', () => {
    const moved = { ids: ['b', 'c', 'a'], rows: [gin, gin, gin] };
    expect(refusedPreferences([refusal(0)], sent, moved)).toEqual(new Map([['a', new Set([7])]]));
    const replaced = { ids: ['c', 'b'], rows: [gin, gin] };
    expect(refusedPreferences([refusal(0)], sent, replaced).size).toBe(0);
  });

  it.each<[string, Partial<IngredientRowValues>]>([
    ['another category', { categoryId: 2 }],
    ['another source', { sourceType: 'INGREDIENT' }],
  ])('leaves out a row that now has %s', (_case, change) => {
    const draft = { ...sent, rows: [{ ...gin, ...change }, gin] };
    expect(refusedPreferences([refusal(0)], sent, draft).size).toBe(0);
  });

  it('keeps a preference unticked since then, which can be ticked again', () => {
    const draft = { ...sent, rows: [{ ...gin, preferredBottleIds: [8] }, gin] };
    expect(refusedPreferences([refusal(0)], sent, draft)).toEqual(new Map([['a', new Set([7])]]));
  });

  it('ties nothing when the rows cannot be told apart', () => {
    expect(refusedPreferences([refusal(2), refusal(0, 9)], sent, sent).size).toBe(0);
    const partial = { ids: ['a'], rows: [gin, gin] };
    expect(refusedPreferences([refusal(0)], partial, sent).size).toBe(0);
    expect(refusedPreferences([refusal(0)], sent, partial).size).toBe(0);
  });

  it('takes a bottle out of the row and of the line it was loaded from', () => {
    const loaded = { ...gin, quantity: 0 };
    const row = { ...loaded, storedLine: loaded };
    const updated = withoutRowPreferences(row, new Set([7]));
    expect(updated).toMatchObject({
      preferredBottleIds: [8],
      storedLine: { preferredBottleIds: [8] },
    });
    expect(isKeptStoredDefect(updated)).toBe(true);
    expect(withoutRowPreferences(gin, new Set([9]))).toBe(gin);
  });
});

describe('cocktailFormSchema', () => {
  it.each<[SourceType, Partial<IngredientRowValues>]>([
    ['BOTTLE', { bottleId: 3 }],
    ['CATEGORY', { categoryId: 4, preferredBottleIds: [3] }],
    ['INGREDIENT', { ingredientId: 5 }],
  ])('accepts a %s line pointing to its source', (sourceType, ids) => {
    expect(errorsOf(formWith([{ ...EMPTY_ROW, sourceType, ...ids }]))).toEqual({});
  });

  it.each([
    ['BOTTLE', 'bottleId', { categoryId: 4 }],
    ['CATEGORY', 'categoryId', { bottleId: 3 }],
    ['INGREDIENT', 'ingredientId', { bottleId: 3 }],
  ] as const)(
    'refuses a %s line without its source, even when another id is set',
    (sourceType, key, otherIds) => {
      expect(errorsOf(formWith([{ ...EMPTY_ROW, sourceType, ...otherIds }]))).toEqual({
        [`ingredients.0.${key}`]: 'validation.sourceRequired',
      });
    },
  );

  it('reports every error of a line at once', () => {
    const row = { ...EMPTY_ROW, quantity: Number.NaN, unitId: null };
    expect(errorsOf(formWith([row]))).toEqual({
      'ingredients.0.quantity': 'validation.quantityRequired',
      'ingredients.0.unitId': 'validation.unitRequired',
      'ingredients.0.ingredientId': 'validation.sourceRequired',
    });
  });

  it('refuses a negative quantity', () => {
    expect(errorsOf(formWith([{ ...EMPTY_ROW, ingredientId: 5, quantity: -1 }]))).toEqual({
      'ingredients.0.quantity': 'validation.positive',
    });
  });

  it('refuses a quantity of zero and a blank name', () => {
    const values = formWith([{ ...EMPTY_ROW, ingredientId: 5, quantity: 0 }], { name: '   ' });
    expect(errorsOf(values)).toEqual({
      name: 'validation.required',
      'ingredients.0.quantity': 'validation.positive',
    });
  });
});

describe('toCocktailInput', () => {
  it('splits the tags, drops blank steps and empties the ids of the other sources', () => {
    const values = cocktailFormSchema.parse(
      formWith(
        [
          {
            ...EMPTY_ROW,
            sourceType: 'BOTTLE',
            bottleId: 3,
            categoryId: 4,
            preferredBottleIds: [3],
          },
          {
            ...EMPTY_ROW,
            sourceType: 'CATEGORY',
            categoryId: 4,
            ingredientId: 5,
            preferredBottleIds: [3],
          },
        ],
        {
          name: ' Mojito ',
          description: '  ',
          notes: 'Fresh mint',
          tags: ' rum, ,mint ',
          isAvailable: false,
          instructions: [{ text: 'Muddle' }, { text: '  ' }, { text: 'Stir' }],
        },
      ),
    );

    expect(toCocktailInput(values)).toEqual({
      name: 'Mojito',
      description: null,
      notes: 'Fresh mint',
      tags: ['rum', 'mint'],
      isAvailable: false,
      ingredients: [
        {
          sourceType: 'BOTTLE',
          bottleId: 3,
          categoryId: null,
          ingredientId: null,
          quantity: 2,
          unitId: 1,
          preferredBottleIds: undefined,
        },
        {
          sourceType: 'CATEGORY',
          bottleId: null,
          categoryId: 4,
          ingredientId: null,
          quantity: 2,
          unitId: 1,
          preferredBottleIds: [3],
        },
      ],
      instructions: [{ text: 'Muddle' }, { text: 'Stir' }],
    });
  });
});

describe('fromCocktail', () => {
  const cocktail: Cocktail = {
    id: 1,
    name: 'Mojito',
    description: null,
    notes: 'Fresh',
    imagePath: null,
    recipeVersion: 'recipe-version',
    tags: 'rum,mint',
    isAvailable: true,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    ingredients: [
      buildCocktailIngredient({
        id: 7,
        quantity: 5,
        unitId: 2,
        sourceType: 'CATEGORY',
        categoryId: 4,
        ingredientId: null,
        ingredient: null,
        position: 0,
        preferredBottles: [
          { id: 1, cocktailIngredientId: 7, bottleId: 3, bottle: buildBottle({ id: 3 }) },
        ],
      }),
      buildCocktailIngredient({
        id: 8,
        quantity: 1,
        unitId: 3,
        sourceType: 'INGREDIENT',
        ingredientId: 5,
        position: 1,
      }),
    ],
    instructions: [{ id: 1, cocktailId: 1, stepNumber: 1, text: 'Muddle' }],
  };

  it('fills the form with every field of a complete cocktail', () => {
    expect(fromCocktail(cocktail)).toEqual({
      name: 'Mojito',
      description: '',
      notes: 'Fresh',
      tags: 'rum,mint',
      isAvailable: true,
      ingredients: [
        {
          sourceType: 'CATEGORY',
          bottleId: null,
          categoryId: 4,
          ingredientId: null,
          preferredBottleIds: [3],
          quantity: 5,
          unitId: 2,
          storedLine: null,
        },
        {
          sourceType: 'INGREDIENT',
          bottleId: null,
          categoryId: null,
          ingredientId: 5,
          preferredBottleIds: [],
          quantity: 1,
          unitId: 3,
          storedLine: null,
        },
      ],
      instructions: [{ text: 'Muddle' }],
    });
  });

  it('gives an empty step to type in when the recipe has none', () => {
    const values = fromCocktail({
      ...cocktail,
      notes: null,
      ingredients: [],
      instructions: [],
    });
    expect(values.notes).toBe('');
    expect(values.ingredients).toEqual([]);
    expect(values.instructions).toEqual([{ text: '' }]);
  });
});

describe('newIngredientRow (U19)', () => {
  const units = [
    buildUnit({ id: 1, abbreviation: 'branche' }),
    buildUnit({ id: 2, abbreviation: 'CL' }),
  ];

  it('names no ingredient and no quantity, and measures in cl', () => {
    expect(newIngredientRow(units)).toMatchObject({
      sourceType: 'INGREDIENT',
      bottleId: null,
      categoryId: null,
      ingredientId: null,
      quantity: null,
      unitId: 2,
    });
  });

  it('leaves the unit empty without a cl unit', () => {
    expect(newIngredientRow(units.slice(0, 1)).unitId).toBeNull();
  });

  it('is refused until its ingredient, quantity and unit are chosen', () => {
    expect(errorsOf(formWith([newIngredientRow([])]))).toEqual({
      'ingredients.0.ingredientId': 'validation.sourceRequired',
      'ingredients.0.quantity': 'validation.quantityRequired',
      'ingredients.0.unitId': 'validation.unitRequired',
    });
  });

  it('refuses an emptied quantity like a missing one', () => {
    const row = { ...newIngredientRow(units), ingredientId: 5, quantity: Number.NaN };

    expect(errorsOf(formWith([row]))).toEqual({
      'ingredients.0.quantity': 'validation.quantityRequired',
    });
  });

  it('accepts the row once filled in', () => {
    const row = { ...newIngredientRow(units), ingredientId: 5, quantity: 2 };

    expect(errorsOf(formWith([row]))).toEqual({});
  });
});

describe('lines stored with a defect (C-21)', () => {
  const orphan: IngredientRowValues = { ...EMPTY_ROW, sourceType: 'CATEGORY', quantity: 0 };

  /** The row as fromCocktail gives it for a line stored with a defect. */
  function loaded(row: IngredientRowValues): IngredientRowValues {
    const { sourceType, bottleId, categoryId, ingredientId, preferredBottleIds, quantity, unitId } =
      row;
    return {
      ...row,
      storedLine: {
        sourceType,
        bottleId,
        categoryId,
        ingredientId,
        preferredBottleIds,
        quantity,
        unitId,
      },
    };
  }

  it('accepts a loaded line kept as it was, with its missing source and quantity of 0', () => {
    const row = loaded(orphan);
    expect(isKeptStoredDefect(row)).toBe(true);
    expect(errorsOf(formWith([row]))).toEqual({});
  });

  it('validates a loaded line strictly once it changes, even when it keeps its defect', () => {
    const row = { ...loaded(orphan), unitId: 2 };
    expect(isKeptStoredDefect(row)).toBe(false);
    expect(errorsOf(formWith([row]))).toEqual({
      'ingredients.0.categoryId': 'validation.sourceRequired',
      'ingredients.0.quantity': 'validation.positive',
    });
  });

  it('never keeps a line of an unknown source type, and accepts it once corrected (C-73)', () => {
    const unknown = loaded({ ...EMPTY_ROW, sourceType: 'GARNISH' as SourceType, ingredientId: 5 });
    expect(isKeptStoredDefect(unknown)).toBe(false);
    expect(errorsOf(formWith([unknown]))).toEqual({
      'ingredients.0.sourceType': 'validation.sourceTypeRequired',
    });

    const corrected: IngredientRowValues = { ...unknown, sourceType: 'INGREDIENT' };
    expect(errorsOf(formWith([corrected]))).toEqual({});
  });

  it('takes the preferred bottles into account, whatever their order', () => {
    const row = loaded({ ...orphan, categoryId: 4, preferredBottleIds: [1, 2] });
    expect(isKeptStoredDefect({ ...row, preferredBottleIds: [2, 1] })).toBe(true);
    expect(isKeptStoredDefect({ ...row, preferredBottleIds: [2] })).toBe(false);
  });

  it('keeps a stored copy of the defective lines only, and accepts them as loaded', () => {
    const values = fromCocktail({
      id: 1,
      name: 'Old',
      description: null,
      notes: null,
      imagePath: null,
      tags: '',
      isAvailable: true,
      createdAt: '2024-01-01',
      updatedAt: '2024-01-01',
      ingredients: [
        buildCocktailIngredient({
          id: 1,
          quantity: 0,
          sourceType: 'INGREDIENT',
          ingredientId: 5,
          position: 0,
        }),
        buildCocktailIngredient({
          id: 2,
          quantity: 2,
          sourceType: 'BOTTLE',
          ingredientId: null,
          ingredient: null,
          position: 1,
        }),
        buildCocktailIngredient({
          id: 3,
          quantity: 2,
          sourceType: 'BOTTLE',
          bottleId: 3,
          ingredientId: null,
          ingredient: null,
          position: 2,
        }),
      ],
      instructions: [],
    });
    expect(values.ingredients.map((row) => row.storedLine !== null)).toEqual([true, true, false]);
    expect(errorsOf({ ...values, name: 'Old' })).toEqual({});
  });
});
