import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { createPrismaClient } from '../lib/prisma';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  prisma,
  seedCategory,
  seedUnit,
  seedBottle,
  seedIngredient,
  seedCocktailUsing,
} from '../test/helpers';
import {
  calculateCocktailAvailability,
  calculateAllCocktailsAvailability,
  calculateAvailabilities,
  computeAvailability,
  computeEvening,
  buildStockSnapshot,
  withManualSwitch,
  LOW_STOCK_THRESHOLD,
  UNLIMITED_SERVINGS,
  type RecipeLine,
  type StockBottle,
  type StockIngredient,
  type StockSnapshot,
} from './availabilityService';
import { NotFoundError } from '../errors';

beforeAll(async () => {
  await setupTestDatabase();
});
afterAll(async () => {
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
});

const ML = { abbreviation: 'ml', conversionFactorToMl: 1 };
const CL = { abbreviation: 'cl', conversionFactorToMl: 10 };
const DASH = { abbreviation: 'dash', conversionFactorToMl: 0.6 };
const CUP = { abbreviation: 'tasse', conversionFactorToMl: 250 };
const GRAM = { abbreviation: 'g', conversionFactorToMl: null };
const SLICE = { abbreviation: 'rondelle', conversionFactorToMl: null };

const RUM = { id: 1, name: 'Rum', nameTranslations: { fr: 'Rhum' } };
const GIN = { id: 2, name: 'Gin', nameTranslations: null };
const LIME = {
  id: 1,
  name: 'Lime',
  nameTranslations: { fr: 'Citron vert' },
  icon: '🍋',
  isAvailable: true,
};

function bottle(id: number, overrides: Partial<StockBottle> = {}): StockBottle {
  return {
    id,
    name: `Bottle ${id}`,
    categoryId: RUM.id,
    capacityMl: 700,
    remainingPercent: 100,
    ...overrides,
  };
}

/** Stock built by hand: the computeAvailability tests need no database. */
function stock(bottles: StockBottle[], ingredients: StockIngredient[] = [LIME]): StockSnapshot {
  return buildStockSnapshot(bottles, [RUM, GIN], ingredients);
}

function missingOf(result: { ingredients: { name: string; isAvailable: boolean }[] }): string[] {
  return result.ingredients
    .filter((ingredient) => !ingredient.isAvailable)
    .map((ingredient) => ingredient.name);
}

let nextLineId = 1;
function line(source: Partial<RecipeLine>): RecipeLine {
  return {
    id: nextLineId++,
    sourceType: 'BOTTLE',
    quantity: 1,
    unit: ML,
    bottleId: null,
    categoryId: null,
    ingredientId: null,
    preferredBottleIds: [],
    ...source,
  };
}

function bottleLine(bottleId: number, quantity: number, unit: RecipeLine['unit'] = ML): RecipeLine {
  return line({ sourceType: 'BOTTLE', bottleId, quantity, unit });
}

function categoryLine(
  categoryId: number,
  quantity: number,
  unit: RecipeLine['unit'] = ML,
  preferredBottleIds: number[] = [],
): RecipeLine {
  return line({ sourceType: 'CATEGORY', categoryId, quantity, unit, preferredBottleIds });
}

describe('computeEvening', () => {
  function simulate(snapshot: StockSnapshot, ...orders: [number, RecipeLine[]][]) {
    const recipes = orders.map(([glasses], index) => ({ cocktailId: index + 1, glasses }));
    return computeEvening(
      { recipes },
      {
        stock: snapshot,
        recipes: new Map(orders.map(([, lines], index) => [index + 1, { offered: false, lines }])),
      },
    );
  }

  it('scales and pools repeated lines across recipes before comparing with the remaining stock', () => {
    const snapshot = stock([bottle(1, { capacityMl: 600, remainingPercent: 50 })]);
    const before = structuredClone(snapshot);
    const first = [bottleLine(1, 2.5, CL), bottleLine(1, 25)];
    const second = [bottleLine(1, 4, CL)];
    expect(simulate(snapshot, [4, first]).feasible).toBe(true);
    expect(simulate(snapshot, [3, second]).feasible).toBe(true);
    expect(simulate(snapshot, [4, first], [3, second])).toMatchObject({
      feasible: false,
      volumes: [
        { sourceType: 'BOTTLE', sourceId: 1, requiredMl: 320, availableMl: 300, missingMl: 20 },
      ],
      checks: [],
    });
    expect(snapshot).toEqual(before);
    expect(first[0].quantity).toBe(2.5);
  });

  it.each([
    [50, 0, 0, 10],
    [60, 0, 0, 0],
    [30, 30, 0, 0],
    [20, 700, 10, 0],
    [20, 35, 10, 5],
  ])(
    'checks named and total demands separately with %i + %i ml',
    (named, other, directGap, totalGap) => {
      const bottles = [bottle(1, { capacityMl: named })];
      if (other) bottles.push(bottle(2, { capacityMl: other }));
      const result = simulate(
        stock(bottles),
        [3, [categoryLine(RUM.id, 10, ML, [1])]],
        [2, [bottleLine(1, 15)]],
      );
      expect(result).toMatchObject({
        feasible: !directGap && !totalGap,
        volumes: [
          {
            sourceType: 'CATEGORY',
            requiredMl: 60,
            availableMl: named + other,
            missingMl: totalGap,
          },
          { sourceType: 'BOTTLE', requiredMl: 30, availableMl: named, missingMl: directGap },
        ],
        checks: [],
      });
    },
  );

  it('counts multiple named bottles once each in the category, including repeated generic lines', () => {
    const result = simulate(
      stock([bottle(1, { capacityMl: 30 }), bottle(2, { capacityMl: 40 })]),
      [2, [bottleLine(1, 10), bottleLine(2, 15)]],
      [1, [bottleLine(1, 10), categoryLine(1, 5), categoryLine(1, 10)]],
    );
    expect(result.volumes).toMatchObject([
      { requiredMl: 30, missingMl: 0 },
      { requiredMl: 30, missingMl: 0 },
      { requiredMl: 75, missingMl: 5 },
    ]);
  });

  it('keeps floating point noise out of a fractional serving', () => {
    const result = simulate(stock([bottle(1, { capacityMl: 1, remainingPercent: 30 })]), [
      3,
      [bottleLine(1, 0.1)],
    ]);
    expect(result.feasible).toBe(true);
    expect(result.volumes[0].missingMl).toBe(0);
  });

  it('refuses overflow in a scaled quantity or a combined volume', () => {
    const snapshot = stock([bottle(1)]);
    const large = bottleLine(1, Number.MAX_VALUE);
    expect(() => simulate(snapshot, [2, [large]])).toThrow('errors.eveningAmountTooLarge');
    expect(() => simulate(snapshot, [1, [large]], [1, [large]])).toThrow(
      'errors.eveningAmountTooLarge',
    );
  });

  it('cannot confirm a lone empty recipe, free ingredient or unmeasured line', () => {
    const snapshot = stock([bottle(1)]);
    for (const lines of [
      [],
      [line({ sourceType: 'INGREDIENT', ingredientId: 1 })],
      [bottleLine(1, 1, GRAM)],
    ]) {
      const result = simulate(snapshot, [1, lines]);
      expect(result.feasible).toBe(false);
      expect(result.volumes).toEqual([]);
      expect(result.checks).toHaveLength(1);
    }
  });

  it('keeps every uncertain line with its recipe, even when measured stock is sufficient', () => {
    const result = simulate(
      stock([bottle(1)], [LIME, { ...LIME, id: 2, isAvailable: false }]),
      [2, [bottleLine(1, 20), bottleLine(1, 1.5, GRAM), categoryLine(GIN.id, 1, SLICE)]],
      [
        3,
        [
          line({ sourceType: 'INGREDIENT', ingredientId: 1 }),
          line({ sourceType: 'INGREDIENT', ingredientId: 2 }),
          bottleLine(99, 4),
          line({ sourceType: 'INVALID' }),
        ],
      ],
      [1, []],
    );
    expect(result).toMatchObject({
      feasible: false,
      volumes: [{ requiredMl: 40, missingMl: 0 }],
      checks: [
        { cocktailId: 1, reason: 'unmeasured', name: 'Bottle 1', quantity: 3, unit: 'g' },
        { cocktailId: 1, reason: 'noStock', name: 'Gin', quantity: 2 },
        {
          cocktailId: 2,
          reason: 'ingredient',
          nameTranslations: { fr: 'Citron vert' },
          quantity: 3,
        },
        { cocktailId: 2, reason: 'unavailable' },
        { cocktailId: 2, reason: 'unknownSource', quantity: 12 },
        { cocktailId: 2, reason: 'unknownSource', quantity: 3 },
        { cocktailId: 3, reason: 'emptyRecipe' },
      ],
    });
  });
});

describe('computeAvailability', () => {
  it('treats a unit without ml factor as not measured: available while the bottle has stock', () => {
    const result = computeAvailability(
      1,
      [bottleLine(1, 2, GRAM)],
      stock([bottle(1, { remainingPercent: 5 })]),
    );

    expect(result.isAvailable).toBe(true);
    expect(result.maxServings).toBe(UNLIMITED_SERVINGS);
    expect(result.ingredients[0]).toMatchObject({
      isAvailable: true,
      availableCount: null,
      unit: 'g',
    });
  });

  it('treats a unit without ml factor as not measured: unavailable once the bottle is empty', () => {
    const result = computeAvailability(
      1,
      [bottleLine(1, 1, SLICE)],
      stock([bottle(1, { remainingPercent: 0 })]),
    );

    expect(result.isAvailable).toBe(false);
    expect(result.maxServings).toBe(0);
    expect(result.ingredients[0]).toMatchObject({ isAvailable: false, availableCount: 0 });
    expect(missingOf(result)).toEqual(['Bottle 1']);
  });

  it('uses the unit factor of the database: one cup takes 250 ml', () => {
    const result = computeAvailability(1, [bottleLine(1, 1, CUP)], stock([bottle(1)]));

    expect(result.maxServings).toBe(2);
    expect(result.ingredients[0].availableCount).toBe(2);
  });

  it('treats a zero factor as not measured instead of dividing by zero', () => {
    const zero = { abbreviation: 'x', conversionFactorToMl: 0 };
    const result = computeAvailability(1, [bottleLine(1, 3, zero)], stock([bottle(1)]));

    expect(result.maxServings).toBe(UNLIMITED_SERVINGS);
  });

  it('adds up the lines that use the same bottle', () => {
    const lines = [bottleLine(1, 40), bottleLine(1, 40)];
    const result = computeAvailability(1, lines, stock([bottle(1, { capacityMl: 100 })]));

    expect(result.maxServings).toBe(1);
    expect(result.ingredients.map((ingredient) => ingredient.availableCount)).toEqual([1, 1]);
  });

  it('adds up the lines that use the same category', () => {
    const lines = [categoryLine(RUM.id, 4, CL), categoryLine(RUM.id, 2, CL)];
    const result = computeAvailability(1, lines, stock([bottle(1, { capacityMl: 300 })]));

    // 300 ml / (40 + 20) ml
    expect(result.maxServings).toBe(5);
  });

  it('sums the non-empty bottles of a category', () => {
    const bottles = [
      bottle(1, { capacityMl: 700, remainingPercent: 100 }),
      bottle(2, { capacityMl: 700, remainingPercent: 50 }),
      bottle(3, { capacityMl: 700, remainingPercent: 0 }),
      bottle(4, { categoryId: GIN.id }),
    ];
    const result = computeAvailability(1, [categoryLine(RUM.id, 4, CL)], stock(bottles));

    // (700 + 350) ml / 40 ml
    expect(result.maxServings).toBe(26);
    expect(result.ingredients[0]).toMatchObject({ name: 'Rum', availableCount: 26 });
  });

  it('gives a line that is not measured the servings of its measured resource', () => {
    const lines = [bottleLine(1, 40), bottleLine(1, 1, SLICE)];
    const result = computeAvailability(1, lines, stock([bottle(1, { capacityMl: 100 })]));

    expect(result.ingredients.map((ingredient) => ingredient.availableCount)).toEqual([2, 2]);
  });

  it('reports a category without stock', () => {
    const empty = stock([bottle(1, { remainingPercent: 0 })]);

    expect(
      computeAvailability(1, [categoryLine(RUM.id, 4, CL)], empty).ingredients[0],
    ).toMatchObject({ isAvailable: false, availableCount: 0 });
    expect(
      computeAvailability(1, [categoryLine(RUM.id, 1, SLICE)], empty).ingredients[0],
    ).toMatchObject({ isAvailable: false, availableCount: 0 });
  });

  it('reports a bottle with too little left', () => {
    const result = computeAvailability(
      1,
      [bottleLine(1, 50)],
      stock([bottle(1, { capacityMl: 40 })]),
    );

    expect(result.maxServings).toBe(0);
    expect(result.ingredients[0]).toMatchObject({
      isAvailable: false,
      availableCount: 0,
    });
  });

  it('counts every bottle of the category but flags an empty preferred bottle', () => {
    const bottles = [bottle(1, { remainingPercent: 0 }), bottle(2, { capacityMl: 100 })];
    const result = computeAvailability(1, [categoryLine(RUM.id, 40, ML, [1])], stock(bottles));

    expect(result.isAvailable).toBe(true);
    expect(result.maxServings).toBe(2);
    expect(result.ingredients[0].preferredAvailable).toBe(false);
  });

  it('flags a CATEGORY line whose preferred bottle has stock', () => {
    const result = computeAvailability(
      1,
      [categoryLine(RUM.id, 40, ML, [1, 99])],
      stock([bottle(1)]),
    );

    expect(result.ingredients[0].preferredAvailable).toBe(true);
  });

  it('ignores a preferred bottle that moved to another category, but keeps the warning', () => {
    const moved = bottle(1, { categoryId: GIN.id });
    const lineOfRum = categoryLine(RUM.id, 40, ML, [1]);

    const alone = computeAvailability(1, [lineOfRum], stock([moved]));
    expect(alone.ingredients[0]).toMatchObject({
      isAvailable: false,
      missingReason: 'noBottle',
      preferredAvailable: false,
    });

    const withAnother = computeAvailability(1, [lineOfRum], stock([moved, bottle(2)]));
    expect(withAnother.isAvailable).toBe(true);
    expect(withAnother.ingredients[0].preferredAvailable).toBe(false);
  });

  it('leaves preferredAvailable out of lines without preferred bottles', () => {
    const result = computeAvailability(1, [categoryLine(RUM.id, 40)], stock([bottle(1)]));

    expect(result.ingredients[0]).not.toHaveProperty('preferredAvailable');
  });

  // Orphan lines: the source was deleted before v1.8.0 (key set to NULL) or no longer exists
  it.each([
    ['a BOTTLE line without bottle', () => line({ sourceType: 'BOTTLE', bottleId: null })],
    ['a CATEGORY line without category', () => line({ sourceType: 'CATEGORY', categoryId: null })],
    [
      'an INGREDIENT line without ingredient',
      () => line({ sourceType: 'INGREDIENT', ingredientId: null }),
    ],
    [
      'an orphan line with quantity 0',
      () => line({ sourceType: 'BOTTLE', bottleId: null, quantity: 0 }),
    ],
    [
      'a BOTTLE line without bottle but with a category key',
      () => line({ sourceType: 'BOTTLE', bottleId: null, categoryId: RUM.id }),
    ],
    ['a line on a missing bottle', () => bottleLine(99, 40)],
    ['a line on a missing category', () => categoryLine(99, 40)],
    ['a line on a missing ingredient', () => line({ sourceType: 'INGREDIENT', ingredientId: 99 })],
  ])(
    'flags %s but keeps the cocktail available from the rest of the stock',
    (_label, buildLine) => {
      const result = computeAvailability(1, [bottleLine(1, 350), buildLine()], stock([bottle(1)]));

      expect(result.isAvailable).toBe(true);
      expect(result.maxServings).toBe(2);
      expect(result.ingredients[1]).toMatchObject({
        name: '',
        nameTranslations: null,
        orphan: true,
        isAvailable: false,
        availableCount: null,
      });
      expect(result.ingredients[0].orphan).toBe(false);
    },
  );

  it('shows unlimited servings when every line is an orphan', () => {
    const result = computeAvailability(
      1,
      [line({ sourceType: 'BOTTLE', bottleId: null })],
      stock([bottle(1)]),
    );

    expect(result.isAvailable).toBe(true);
    expect(result.maxServings).toBe(UNLIMITED_SERVINGS);
  });

  it('keeps a cocktail with an orphan line unavailable when its other source is out of stock', () => {
    const lines = [bottleLine(1, 40), line({ sourceType: 'CATEGORY', categoryId: null })];
    const result = computeAvailability(1, lines, stock([bottle(1, { remainingPercent: 0 })]));

    expect(result.isAvailable).toBe(false);
    expect(result.maxServings).toBe(0);
    expect(missingOf(result)).toEqual(['Bottle 1', '']);
  });

  it('makes a line with an unknown source type, and its cocktail, unavailable', () => {
    const result = computeAvailability(
      1,
      [line({ sourceType: 'GARNISH', bottleId: 1 })],
      stock([bottle(1)]),
    );

    expect(result.isAvailable).toBe(false);
    expect(result.maxServings).toBe(0);
    expect(result.ingredients[0]).toMatchObject({
      name: '',
      orphan: true,
      isAvailable: false,
      availableCount: null,
    });
  });

  it('makes the cocktail unavailable when a free ingredient is marked unavailable, even next to an orphan line', () => {
    const mint = { id: 2, name: 'Mint', nameTranslations: null, icon: null, isAvailable: false };
    const lines = [
      bottleLine(1, 40),
      line({ sourceType: 'INGREDIENT', ingredientId: 2 }),
      line({ sourceType: 'BOTTLE', bottleId: null }),
    ];
    const result = computeAvailability(1, lines, stock([bottle(1)], [mint]));

    expect(result.isAvailable).toBe(false);
    expect(result.maxServings).toBe(0);
    expect(result.ingredients[1]).toMatchObject({
      name: 'Mint',
      isAvailable: false,
      availableCount: 0,
    });
  });

  it('does not limit the servings with an available free ingredient', () => {
    const result = computeAvailability(
      1,
      [line({ sourceType: 'INGREDIENT', ingredientId: LIME.id })],
      stock([]),
    );

    expect(result.maxServings).toBe(UNLIMITED_SERVINGS);
    expect(result.ingredients[0]).toMatchObject({
      name: 'Lime',
      icon: '🍋',
      isAvailable: true,
      availableCount: null,
    });
  });

  it('absorbs float error: 3 dashes on 1.8 ml make one serving', () => {
    const smallBottle = bottle(1, { capacityMl: 180, remainingPercent: 1 });
    const result = computeAvailability(1, [bottleLine(1, 3, DASH)], stock([smallBottle]));

    expect(result.maxServings).toBe(1);
  });

  it('absorbs float error: 0.1 ml on 0.3 ml makes three servings', () => {
    // 0.3 / 0.1 is 2.9999999999999996 in binary floating point
    const smallBottle = bottle(1, { capacityMl: 30, remainingPercent: 1 });
    const result = computeAvailability(1, [bottleLine(1, 0.1)], stock([smallBottle]));

    expect(result.maxServings).toBe(3);
  });

  it('takes the smallest servings across resources', () => {
    const lines = [bottleLine(1, 40), bottleLine(2, 40)];
    const result = computeAvailability(
      1,
      lines,
      stock([bottle(1), bottle(2, { remainingPercent: 20 })]),
    );

    expect(result.maxServings).toBe(3);
  });

  it('tells the 999 servings of an unmeasured recipe from as many measured ones (C-78)', () => {
    const lime = line({ sourceType: 'INGREDIENT', ingredientId: LIME.id });
    const measured = (capacityMl: number, unit = ML) =>
      computeAvailability(1, [lime, bottleLine(1, 1, unit)], stock([bottle(1, { capacityMl })]));

    expect(computeAvailability(1, [lime], stock([]))).toMatchObject({
      maxServings: UNLIMITED_SERVINGS,
      unlimitedServings: true,
    });
    expect(measured(998)).toMatchObject({ maxServings: 998, unlimitedServings: false });
    expect(measured(999)).toMatchObject({ maxServings: 999, unlimitedServings: false });
    expect(measured(700, DASH)).toMatchObject({ maxServings: 1166, unlimitedServings: false });
  });

  it('never calls an unavailable cocktail unlimited, measured or not (C-78)', () => {
    const emptyBottle = stock([bottle(1, { remainingPercent: 0 })]);
    const unavailable = { isAvailable: false, maxServings: 0, unlimitedServings: false };

    expect(computeAvailability(1, [bottleLine(1, 1, SLICE)], emptyBottle)).toMatchObject(
      unavailable,
    );
    expect(computeAvailability(1, [bottleLine(1, 1, DASH)], emptyBottle)).toMatchObject(
      unavailable,
    );
    expect(computeAvailability(1, [], emptyBottle)).toMatchObject(unavailable);
  });

  it('keeps a recipe of orphan lines without stock limit (C-24)', () => {
    expect(computeAvailability(1, [line({ sourceType: 'BOTTLE' })], stock([]))).toMatchObject({
      maxServings: UNLIMITED_SERVINGS,
      unlimitedServings: true,
    });
  });

  it('makes an empty recipe unavailable, with no servings (U18)', () => {
    const result = computeAvailability(1, [], stock([bottle(1)]));

    expect(result).toMatchObject({ isAvailable: false, maxServings: 0, ingredients: [] });
  });

  describe('why a line is missing (U20)', () => {
    const SODA = { id: 3, name: 'Soda water', nameTranslations: { fr: 'Eau gazeuse' } };
    const MARASCHINO = { id: 4, name: 'Maraschino', nameTranslations: null };
    const withCategories = (bottles: StockBottle[], ingredients: StockIngredient[] = [LIME]) =>
      buildStockSnapshot(bottles, [RUM, GIN, SODA, MARASCHINO], ingredients);

    it('names a category without any bottle', () => {
      const [missing] = computeAvailability(
        1,
        [categoryLine(MARASCHINO.id, 20)],
        withCategories([]),
      ).ingredients;

      expect(missing).toMatchObject({
        sourceId: MARASCHINO.id,
        isAvailable: false,
        missingReason: 'noBottle',
        emptyBottleNames: [],
      });
    });

    it('names the empty bottles of a category, measured or not', () => {
      const perrier = bottle(7, { name: 'Perrier', categoryId: SODA.id, remainingPercent: 0 });
      const stockOf = withCategories([perrier]);
      const measured = computeAvailability(1, [categoryLine(SODA.id, 20)], stockOf);
      const pieces = computeAvailability(1, [categoryLine(SODA.id, 1, SLICE)], stockOf);

      for (const result of [measured, pieces]) {
        expect(result.ingredients[0]).toMatchObject({
          sourceId: SODA.id,
          missingReason: 'emptyBottles',
          emptyBottleNames: ['Perrier'],
        });
      }
    });

    it('flags an empty bottle without repeating its name', () => {
      const [missing] = computeAvailability(
        1,
        [bottleLine(1, 40)],
        stock([bottle(1, { remainingPercent: 0 })]),
      ).ingredients;

      expect(missing).toMatchObject({
        sourceId: 1,
        missingReason: 'emptyBottles',
        emptyBottleNames: [],
      });
    });

    it('flags a bottle with less than one serving left', () => {
      const [missing] = computeAvailability(
        1,
        [bottleLine(1, 40)],
        stock([bottle(1, { capacityMl: 100, remainingPercent: 30 })]),
      ).ingredients;

      expect(missing).toMatchObject({ sourceId: 1, missingReason: 'notEnough' });
    });

    it('flags a free ingredient marked unavailable', () => {
      const lime = { ...LIME, isAvailable: false };
      const [missing] = computeAvailability(
        1,
        [line({ sourceType: 'INGREDIENT', ingredientId: LIME.id })],
        stock([], [lime]),
      ).ingredients;

      expect(missing).toMatchObject({ sourceId: LIME.id, missingReason: 'unavailable' });
    });

    it('gives no reason for an available line or an orphan line', () => {
      const result = computeAvailability(
        1,
        [bottleLine(1, 40), line({ sourceType: 'BOTTLE', bottleId: null })],
        stock([bottle(1)]),
      );

      expect(
        result.ingredients.map(({ sourceId, missingReason }) => [sourceId, missingReason]),
      ).toEqual([
        [1, null],
        [null, null],
      ]);
    });
  });

  describe('a bottle named next to its category (C-77)', () => {
    /** Millilitres left in bottles 1, 2, 3… of the rum category. */
    const rums = (...volumesMl: number[]) =>
      stock(
        volumesMl.map((leftMl, index) =>
          bottle(index + 1, leftMl > 0 ? { capacityMl: leftMl } : { remainingPercent: 0 }),
        ),
      );
    const servingsOf = (lines: RecipeLine[], stockOf: StockSnapshot) =>
      computeAvailability(1, lines, stockOf).maxServings;

    it.each([
      [0, 'the bottle alone, 50 ml', [50]],
      [1, 'the bottle alone, 60 ml', [60]],
      [1, 'the bottle alone, 119 ml', [119]],
      [2, 'the bottle alone, 120 ml', [120]],
      [1, '30 ml in it and 30 ml in another', [30, 30]],
      [0, '20 ml in it, whatever the other holds', [20, 700]],
      [1, '30 ml in it, whatever the other holds', [30, 700]],
      [0, '700 ml in the other only', [0, 700]],
    ])('makes %i servings of 30 ml + 30 ml with %s', (servings, _label, volumesMl) => {
      const lines = [bottleLine(1, 30), categoryLine(RUM.id, 30)];

      expect(servingsOf(lines, rums(...volumesMl))).toBe(servings);
      expect(servingsOf([...lines].reverse(), rums(...volumesMl))).toBe(servings);
    });

    it('flags the category line when each line alone would fit but not both', () => {
      const result = computeAvailability(
        1,
        [bottleLine(1, 30), categoryLine(RUM.id, 30)],
        rums(50),
      );

      expect(result).toMatchObject({ isAvailable: false, maxServings: 0 });
      expect(result.ingredients).toMatchObject([
        { sourceId: 1, isAvailable: true, availableCount: 1, missingReason: null },
        { sourceId: RUM.id, isAvailable: false, availableCount: 0, missingReason: 'notEnough' },
      ]);
      // The bottle keeps its own count, next to the category that stops the cocktail
      expect(result.lowStock).toMatchObject([{ sourceType: 'BOTTLE', sourceId: 1, servings: 1 }]);
    });

    it('flags both lines when the named bottle and the category are short', () => {
      const result = computeAvailability(
        1,
        [bottleLine(1, 30), categoryLine(RUM.id, 30)],
        rums(20, 35),
      );

      expect(result).toMatchObject({ isAvailable: false, maxServings: 0, lowStock: [] });
      expect(result.ingredients).toMatchObject([
        { sourceId: 1, isAvailable: false, availableCount: 0, missingReason: 'notEnough' },
        // (20 + 35) ml / (30 + 30) ml
        { sourceId: RUM.id, isAvailable: false, availableCount: 0, missingReason: 'notEnough' },
      ]);
    });

    it('flags the bottle line when only the named bottle is short', () => {
      const result = computeAvailability(
        1,
        [bottleLine(1, 30), categoryLine(RUM.id, 30)],
        rums(20, 700),
      );

      expect(result).toMatchObject({ isAvailable: false, maxServings: 0 });
      expect(result.ingredients).toMatchObject([
        { sourceId: 1, isAvailable: false, availableCount: 0, missingReason: 'notEnough' },
        // (20 + 700) ml / (30 + 30) ml
        { sourceId: RUM.id, isAvailable: true, availableCount: 12, missingReason: null },
      ]);
    });

    it('counts each volume once when the recipe names several bottles of the category', () => {
      const lines = [bottleLine(1, 30), bottleLine(2, 30), categoryLine(RUM.id, 30)];

      expect(servingsOf(lines, rums(30, 30))).toBe(0);
      expect(servingsOf(lines, rums(50, 39))).toBe(0);
      expect(servingsOf(lines, rums(50, 40))).toBe(1);
      expect(servingsOf(lines, rums(30, 30, 30))).toBe(1);
    });

    it('adds up repeated lines of the bottle and of the category', () => {
      const lines = [
        bottleLine(1, 10),
        categoryLine(RUM.id, 1, CL),
        bottleLine(1, 2, CL),
        categoryLine(RUM.id, 20),
      ];

      expect(servingsOf(lines, rums(59))).toBe(0);
      expect(servingsOf(lines, rums(60))).toBe(1);
    });

    it('absorbs the float error of the sum: 0.1 ml + 0.2 ml on 0.6 ml make two servings', () => {
      // 0.1 + 0.2 is 0.30000000000000004 in binary floating point
      const lines = [bottleLine(1, 0.1), categoryLine(RUM.id, 0.2)];

      expect(servingsOf(lines, rums(0.6))).toBe(2);
    });

    it('leaves out the lines whose unit is not measured', () => {
      const pieceOfCategory = [bottleLine(1, 30), categoryLine(RUM.id, 1, SLICE)];
      const pieceOfBottle = [bottleLine(1, 1, SLICE), categoryLine(RUM.id, 30)];

      expect(servingsOf(pieceOfCategory, rums(50))).toBe(1);
      expect(servingsOf(pieceOfBottle, rums(50))).toBe(1);
      expect(servingsOf(pieceOfBottle, rums(0, 50))).toBe(0);
    });

    it('leaves out the bottles of another category and the lines without source', () => {
      const lines = [
        bottleLine(2, 30),
        categoryLine(RUM.id, 30),
        line({ sourceType: 'BOTTLE', quantity: 30 }),
        line({ sourceType: 'CATEGORY', quantity: 30 }),
      ];
      const gin = bottle(2, { capacityMl: 30, categoryId: GIN.id });

      expect(servingsOf(lines, stock([bottle(1, { capacityMl: 30 }), gin]))).toBe(1);
    });

    it.each([
      ['the named bottle', 1, true],
      ['another bottle', 2, true],
      ['an empty bottle', 3, false],
    ])('does not limit the servings to %s when preferred', (_label, preferredId, isLeft) => {
      const lines = [bottleLine(1, 30), categoryLine(RUM.id, 30, ML, [preferredId])];
      const result = computeAvailability(1, lines, rums(60, 60, 0));

      expect(result.maxServings).toBe(2);
      expect(result.ingredients[1].preferredAvailable).toBe(isLeft);
    });
  });

  it('warns once per resource at the low stock threshold, not above', () => {
    const lines = [bottleLine(1, 10), bottleLine(1, 10), bottleLine(2, 10)];
    const bottles = [
      bottle(1, { capacityMl: 20 * LOW_STOCK_THRESHOLD }),
      bottle(2, { capacityMl: 10 * (LOW_STOCK_THRESHOLD + 1) }),
    ];
    const result = computeAvailability(1, lines, stock(bottles));

    expect(result.lowStock).toEqual([
      {
        sourceType: 'BOTTLE',
        sourceId: 1,
        name: 'Bottle 1',
        nameTranslations: null,
        servings: LOW_STOCK_THRESHOLD,
      },
    ]);
  });
});

describe('withManualSwitch (U17)', () => {
  const available = computeAvailability(1, [bottleLine(1, 40)], stock([bottle(1)]));
  const outOfStock = computeAvailability(
    1,
    [bottleLine(1, 40)],
    stock([bottle(1, { remainingPercent: 0 })]),
  );

  it('shows guests a cocktail offered and in stock', () => {
    expect(withManualSwitch(available, true)).toMatchObject({
      offered: true,
      availableToGuests: true,
      maxServings: 17,
    });
  });

  it('hides from guests a cocktail switched off, and keeps what the stock allows', () => {
    expect(withManualSwitch(available, false)).toMatchObject({
      offered: false,
      availableToGuests: false,
      isAvailable: true,
      maxServings: 17,
    });
  });

  it('hides from guests a cocktail offered but out of stock', () => {
    expect(withManualSwitch(outOfStock, true)).toMatchObject({
      offered: true,
      availableToGuests: false,
    });
  });
});

describe('loading the stock', () => {
  /** Runs a calculation on a throwaway client that counts the SQL queries it sends. */
  async function countQueries(run: (db: PrismaClient) => Promise<unknown>): Promise<number> {
    const db = createPrismaClient(undefined, { log: [{ emit: 'event', level: 'query' }] });
    let queries = 0;
    db.$on('query', () => {
      queries += 1;
    });
    try {
      await run(db);
    } finally {
      await db.$disconnect();
    }
    return queries;
  }

  async function seedCocktails(count: number) {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const category = await seedCategory();
    const rum = await seedBottle({ categoryId: category.id });
    const lime = await seedIngredient({ name: 'Lime' });
    for (let index = 0; index < count; index++) {
      await seedCocktailUsing(`Cocktail ${index}`, unit.id, [
        { sourceType: 'BOTTLE', bottleId: rum.id },
        { sourceType: 'CATEGORY', categoryId: category.id, preferredBottleIds: [rum.id] },
        { sourceType: 'INGREDIENT', ingredientId: lime.id },
      ]);
    }
  }

  it('sends the same small number of queries for 1 and 20 cocktails', async () => {
    await seedCocktails(1);
    const forOne = await countQueries((db) => calculateAllCocktailsAvailability(db));
    await cleanDatabase();
    await seedRequiredData();
    await seedCocktails(20);
    const forTwenty = await countQueries((db) => calculateAllCocktailsAvailability(db));

    expect(forOne).toBeGreaterThan(0);
    expect(forTwenty).toBe(forOne);
    expect(forTwenty).toBeLessThanOrEqual(8);
  });

  it('gives the same result in as many queries with bottles no recipe can use (C-79)', async () => {
    await seedCocktails(3);
    const calculate = async () => {
      let result: Awaited<ReturnType<typeof calculateAllCocktailsAvailability>> = {};
      const queries = await countQueries(async (db) => {
        result = await calculateAllCocktailsAvailability(db);
      });
      return { result, queries };
    };
    const before = await calculate();
    const other = await seedCategory({ name: 'Outside the recipes' });
    await prisma.bottle.createMany({
      data: Array.from({ length: 200 }, (_, index) => ({
        name: `Other ${index}`,
        categoryId: other.id,
        capacityMl: 700,
      })),
    });

    // 700 ml / (10 + 10) ml
    expect(before.result[Number(Object.keys(before.result)[0])].maxServings).toBe(35);
    expect(await calculate()).toEqual(before);
  });

  it('sends no query for an empty list of cocktails', async () => {
    await seedCocktails(1);
    let result: Map<number, unknown> | undefined;
    const queries = await countQueries(async (db) => {
      result = await calculateAvailabilities(db, []);
    });

    expect(queries).toBe(0);
    expect(result?.size).toBe(0);
  });

  it('loads the recipe lines in position order, with their preferred bottles', async () => {
    await seedCocktails(1);
    const [cocktail] = await prisma.cocktail.findMany();

    const result = await calculateCocktailAvailability(cocktail.id);

    expect(result.ingredients.map((ingredient) => ingredient.sourceType)).toEqual([
      'BOTTLE',
      'CATEGORY',
      'INGREDIENT',
    ]);
    expect(result.ingredients[1].preferredAvailable).toBe(true);
    // The rum bottle serves its own line and its category's: 700 ml / (10 + 10) ml
    expect(result.maxServings).toBe(35);
  });
});

describe('calculateCocktailAvailability', () => {
  it('should throw a NotFoundError for non-existent cocktail', async () => {
    await expect(calculateCocktailAvailability(9999)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('makes a cocktail with no ingredients unavailable, to guests too', async () => {
    const cocktail = await prisma.cocktail.create({ data: { name: 'Empty' } });
    const result = await calculateCocktailAvailability(cocktail.id);
    expect(result).toMatchObject({
      isAvailable: false,
      maxServings: 0,
      ingredients: [],
      offered: true,
      availableToGuests: false,
    });
  });

  it('reads the manual switch of the cocktail', async () => {
    const unit = await seedUnit();
    const lime = await seedIngredient({ name: 'Lime' });
    const cocktail = await seedCocktailUsing('Switched off', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
    ]);
    await prisma.cocktail.update({ where: { id: cocktail.id }, data: { isAvailable: false } });

    const result = await calculateCocktailAvailability(cocktail.id);
    expect(result).toMatchObject({
      isAvailable: true,
      maxServings: UNLIMITED_SERVINGS,
      offered: false,
      availableToGuests: false,
    });
  });

  it('should convert cl to ml correctly for BOTTLE source', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory();
    // 700ml bottle, 100% remaining = 700ml available
    const bottle = await seedBottle({ categoryId: cat.id, capacityMl: 700, remainingPercent: 100 });

    const cocktail = await prisma.cocktail.create({ data: { name: 'CL Test' } });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'BOTTLE',
        bottleId: bottle.id,
        unitId: unit.id,
        quantity: 5,
        position: 0, // 5cl = 50ml
      },
    });

    const result = await calculateCocktailAvailability(cocktail.id);
    // 700ml / 50ml = 14 servings
    expect(result.maxServings).toBe(14);
  });

  it('should handle CATEGORY source by summing all bottles', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory();
    // Two bottles: 700ml + 350ml = 1050ml total
    await seedBottle({ name: 'B1', categoryId: cat.id, capacityMl: 700, remainingPercent: 100 });
    await seedBottle({ name: 'B2', categoryId: cat.id, capacityMl: 700, remainingPercent: 50 });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Cat Sum' } });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'CATEGORY',
        categoryId: cat.id,
        unitId: unit.id,
        quantity: 4,
        position: 0, // 4cl = 40ml
      },
    });

    const result = await calculateCocktailAvailability(cocktail.id);
    // (700 + 350) / 40 = 26 servings
    expect(result.maxServings).toBe(26);
  });

  it('should handle INGREDIENT source (available = unlimited)', async () => {
    const unit = await seedUnit();
    const ing = await seedIngredient({ name: 'Lime', isAvailable: true });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Ing Test' } });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'INGREDIENT',
        ingredientId: ing.id,
        unitId: unit.id,
        quantity: 1,
        position: 0,
      },
    });

    const result = await calculateCocktailAvailability(cocktail.id);
    expect(result.isAvailable).toBe(true);
    expect(result.maxServings).toBe(999); // unlimited
  });

  it('should handle unavailable INGREDIENT', async () => {
    const unit = await seedUnit();
    const ing = await seedIngredient({ name: 'Fresh Mint', isAvailable: false });

    const cocktail = await prisma.cocktail.create({ data: { name: 'No Mint' } });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'INGREDIENT',
        ingredientId: ing.id,
        unitId: unit.id,
        quantity: 1,
        position: 0,
      },
    });

    const result = await calculateCocktailAvailability(cocktail.id);
    expect(result.isAvailable).toBe(false);
    expect(result.maxServings).toBe(0);
    expect(missingOf(result)).toContain('Fresh Mint');
  });

  it('should generate low stock warning for <= 3 servings', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory();
    // 700ml * 10% = 70ml. 70ml / 40ml = 1 serving
    const bottle = await seedBottle({ categoryId: cat.id, capacityMl: 700, remainingPercent: 10 });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Low' } });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'BOTTLE',
        bottleId: bottle.id,
        unitId: unit.id,
        quantity: 4,
        position: 0,
      },
    });

    const result = await calculateCocktailAvailability(cocktail.id);
    expect(result.isAvailable).toBe(true);
    expect(result.maxServings).toBe(1);
    expect(result.lowStock).toEqual([
      {
        sourceType: 'BOTTLE',
        sourceId: bottle.id,
        name: bottle.name,
        nameTranslations: null,
        servings: 1,
      },
    ]);
  });
});

describe('calculateAllCocktailsAvailability', () => {
  it('should return empty object when no cocktails exist', async () => {
    const result = await calculateAllCocktailsAvailability();
    expect(Object.keys(result)).toHaveLength(0);
  });

  it('should return availability for each cocktail', async () => {
    const c1 = await prisma.cocktail.create({ data: { name: 'C1' } });
    const c2 = await prisma.cocktail.create({ data: { name: 'C2' } });

    const result = await calculateAllCocktailsAvailability();
    expect(result[c1.id]).toBeDefined();
    expect(result[c2.id]).toBeDefined();
    expect(result[c1.id].cocktailId).toBe(c1.id);
  });
});

describe('translated names', () => {
  it('returns the parsed nameTranslations of categories and ingredients, and null for bottles', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory({
      name: 'Sugar syrup',
      nameTranslations: JSON.stringify({ fr: 'Sirop de sucre' }),
    });
    await seedBottle({ categoryId: cat.id, capacityMl: 700, remainingPercent: 10 });
    const bitters = await seedIngredient({
      name: 'Bitters',
      nameTranslations: JSON.stringify({ fr: 'Amer' }),
      isAvailable: false,
    });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Translated' } });
    await prisma.cocktailIngredient.createMany({
      data: [
        {
          cocktailId: cocktail.id,
          sourceType: 'CATEGORY',
          categoryId: cat.id,
          unitId: unit.id,
          quantity: 4,
          position: 0,
        },
        {
          cocktailId: cocktail.id,
          sourceType: 'INGREDIENT',
          ingredientId: bitters.id,
          unitId: unit.id,
          quantity: 1,
          position: 1,
        },
      ],
    });

    const result = await calculateCocktailAvailability(cocktail.id);
    expect(result.lowStock).toEqual([
      {
        sourceType: 'CATEGORY',
        sourceId: cat.id,
        name: 'Sugar syrup',
        nameTranslations: { fr: 'Sirop de sucre' },
        servings: 1,
      },
    ]);
    expect(result.ingredients[1]).toMatchObject({
      name: 'Bitters',
      nameTranslations: { fr: 'Amer' },
      orphan: false,
    });
  });
});
