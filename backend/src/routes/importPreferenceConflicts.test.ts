import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { z } from 'zod';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedBottle,
  seedCategory,
  seedCocktailUsing,
  seedUnit,
} from '../test/helpers';
import en from '../i18n/en.json';
import fr from '../i18n/fr.json';
import { type CocktailExportFormat, ImportPreviewResponse } from '../validation/cocktailImport';

// Import of an exported recipe whose preferred bottles have moved to another category (C-86).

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

type RecipeFile = z.output<typeof CocktailExportFormat>;
type Preview = z.output<typeof ImportPreviewResponse>;

const removed = { action: 'skip', explicit: true };
const replacedBy = (existingId: number) => ({
  action: 'use_existing',
  existingId,
  explicit: true,
});

async function seedStock() {
  const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
  const rum = await seedCategory({ name: 'Rum' });
  const whisky = await seedCategory({ name: 'Whisky' });
  const havana = await seedBottle({ name: 'Havana', categoryId: rum.id });
  return { unit, rum, whisky, havana };
}

/** Moves a bottle by its route, like the admin does. */
async function moveBottle(bottleId: number, categoryId: number) {
  await request.put(`/api/bottles/${bottleId}`).set(authHeader()).send({ categoryId }).expect(200);
}

/** The file of a recipe with a line of rum for each list of preferred bottles. */
async function exportRumRecipe(
  { unit, rum }: { unit: { id: number }; rum: { id: number } },
  preferences: number[][],
  afterSave: () => Promise<void>,
): Promise<RecipeFile> {
  const cocktail = await seedCocktailUsing(
    'Daiquiri',
    unit.id,
    preferences.map((preferredBottleIds, index) => ({
      sourceType: 'CATEGORY' as const,
      categoryId: rum.id,
      preferredBottleIds,
      quantity: index + 4,
    })),
  );
  await afterSave();
  const res = await request
    .get(`/api/cocktails/${cocktail.id}/export`)
    .set(authHeader())
    .expect(200);
  return res.body;
}

async function preview(recipe: RecipeFile): Promise<Preview> {
  const res = await request
    .post('/api/cocktails/import/preview')
    .set(authHeader())
    .send(recipe)
    .expect(200);
  // Strict: a field the contract does not declare fails here
  return ImportPreviewResponse.parse(res.body);
}

function confirm(recipe: RecipeFile, resolutions: object, language = 'en') {
  return request
    .post('/api/cocktails/import/confirm')
    .set(authHeader())
    .set('Accept-Language', language)
    .send({ recipe, resolutions });
}

/** The unit and the category the preview matched, plus the given bottle choices. */
function choices({ units, categories }: Preview, bottleOccurrences?: object) {
  const matched = (entities: { ref: object; existingMatch: { id: number } | null }[]) =>
    entities.map(({ existingMatch }) => ({
      action: 'use_existing',
      existingId: existingMatch!.id,
    }));
  return {
    units: { [units[0]!.ref.abbreviation]: matched(units)[0] },
    categories: Object.fromEntries(
      categories.map(({ ref }, index) => [ref.name.toLowerCase(), matched(categories)[index]]),
    ),
    ...(bottleOccurrences && { bottleOccurrences }),
  };
}

async function rowCounts() {
  return {
    cocktails: await prisma.cocktail.count(),
    lines: await prisma.cocktailIngredient.count(),
    preferences: await prisma.cocktailPreferredBottle.count(),
    instructions: await prisma.cocktailInstruction.count(),
    units: await prisma.unit.count(),
    categories: await prisma.category.count(),
    bottles: await prisma.bottle.count(),
    ingredients: await prisma.ingredient.count(),
  };
}

/** Sends a confirmation the server must refuse without writing anything. */
async function expectRefused(
  recipe: RecipeFile,
  resolutions: object,
  key: keyof typeof en.errors,
  details?: unknown[],
) {
  const before = await rowCounts();
  const res = await confirm(recipe, resolutions);
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: en.errors[key], ...(details && { details }) });
  expect(await rowCounts()).toEqual(before);
}

/** The preferred bottles of each line the import wrote. */
function preferencesOf(cocktail: { ingredients: { preferredBottles: { bottleId: number }[] }[] }) {
  return cocktail.ingredients.map(({ preferredBottles }) =>
    preferredBottles.map(({ bottleId }) => bottleId),
  );
}

describe('a preferred bottle moved to another category before the export', () => {
  it('is reported by the preview with both categories, and nothing is suggested', async () => {
    const stock = await seedStock();
    const file = await exportRumRecipe(stock, [[stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    // The format of the file does not change
    expect(file.cocktail.ingredients[0]).toMatchObject({
      sourceName: 'Rum',
      preferredBottles: [{ name: 'Havana', categoryName: 'Whisky' }],
    });

    const { bottles, categories } = await preview(file);

    expect(bottles).toEqual([
      {
        ref: {
          key: '0/0',
          line: 0,
          preferredIndex: 0,
          name: 'Havana',
          categoryName: 'Rum',
          categoryType: 'SPIRIT',
          conflictingCategoryName: 'Whisky',
        },
        existingMatch: null,
        status: 'ambiguous',
        ambiguousMatches: [],
      },
    ]);
    // The line does not need the other category: the admin is not asked to match or create it
    expect(categories.map(({ ref }) => ref.name)).toEqual(['Rum']);
  });

  it('is imported once removed or replaced, with the rest of the recipe kept', async () => {
    const stock = await seedStock();
    const ron = await seedBottle({ name: 'Diplomatico', categoryId: stock.rum.id });
    const file = await exportRumRecipe(stock, [[stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    file.cocktail.description = 'Short and sour';
    file.cocktail.notes = 'Chill the glass';
    file.cocktail.tags = ['classic'];
    file.cocktail.instructions = [{ stepNumber: 1, text: 'Shake' }];
    const matches = await preview(file);

    for (const [choice, expected] of [
      [removed, []],
      [replacedBy(ron.id), [ron.id]],
    ] as const) {
      const res = await confirm(file, choices(matches, { '0/0': choice })).expect(201);
      const saved = await request
        .get(`/api/cocktails/${res.body.id}`)
        .set(authHeader())
        .expect(200);
      expect(saved.body).toMatchObject({
        name: 'Daiquiri',
        description: 'Short and sour',
        notes: 'Chill the glass',
        tags: 'classic',
        ingredients: [
          { sourceType: 'CATEGORY', categoryId: stock.rum.id, quantity: 4, unitId: stock.unit.id },
        ],
        instructions: [{ stepNumber: 1, text: 'Shake' }],
      });
      expect(preferencesOf(saved.body)).toEqual([expected]);
    }
  });

  it.each([
    ['en', en],
    ['fr', fr],
  ])('is refused without a choice, naming the line and the bottle, in %s', async (language, m) => {
    const stock = await seedStock();
    const file = await exportRumRecipe(stock, [[], [stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    const before = await rowCounts();

    const res = await confirm(file, choices(await preview(file)), language);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: m.errors.importPreferenceConflict,
      details: [{ line: 1, preferredIndex: 0, name: 'Havana' }],
    });
    expect(await rowCounts()).toEqual(before);
  });

  it('accepts only the two explicit choices, and creates nothing with another one', async () => {
    const stock = await seedStock();
    // A namesake in the category of the line is only a candidate
    const namesake = await seedBottle({ name: 'Havana', categoryId: stock.rum.id });
    const file = await exportRumRecipe(stock, [[stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    const matches = await preview(file);
    expect(matches.bottles).toMatchObject([
      { status: 'ambiguous', existingMatch: null, ambiguousMatches: [{ id: namesake.id }] },
    ]);

    const existing = { action: 'use_existing', existingId: namesake.id };
    const creation = { action: 'create', data: { capacityMl: 700 } };
    const conflict = [{ line: 0, preferredIndex: 0, name: 'Havana' }];
    for (const choice of [
      { action: 'skip' },
      { action: 'skip', explicit: false },
      existing,
      { action: 'use_existing', explicit: true },
      { ...creation, explicit: true },
      { action: 'reuse_created', explicit: true, createdKey: '0/0' },
    ]) {
      await expectRefused(
        file,
        choices(matches, { '0/0': choice }),
        'importPreferenceConflict',
        conflict,
      );
    }
    // Older clients send a choice by name, which says nothing of the occurrence
    for (const choice of [{ action: 'skip' }, existing, creation]) {
      await expectRefused(
        file,
        { ...choices(matches), bottles: { havana: choice } },
        'importPreferenceConflict',
        conflict,
      );
    }

    const saved = await confirm(file, choices(matches, { '0/0': replacedBy(namesake.id) })).expect(
      201,
    );
    expect(preferencesOf(saved.body)).toEqual([[namesake.id]]);
  });

  it('leaves the other preferences of the line as they are', async () => {
    const stock = await seedStock();
    const diplomatico = await seedBottle({ name: 'Diplomatico', categoryId: stock.rum.id });
    const file = await exportRumRecipe(stock, [[stock.havana.id, diplomatico.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    const matches = await preview(file);
    const byName = Object.fromEntries(matches.bottles.map((bottle) => [bottle.ref.name, bottle]));
    expect(byName.Diplomatico).toMatchObject({
      status: 'matched',
      existingMatch: { id: diplomatico.id },
    });
    expect(byName.Diplomatico!.ref).not.toHaveProperty('conflictingCategoryName');
    const automatic = { action: 'use_existing', existingId: diplomatico.id };
    const send = (choice: object) =>
      choices(matches, {
        [byName.Havana!.ref.key]: choice,
        [byName.Diplomatico!.ref.key]: automatic,
      });

    // The replacement may not repeat the other preference
    await expectRefused(file, send(replacedBy(diplomatico.id)), 'importDuplicatePreference');
    const saved = await confirm(file, send(removed)).expect(201);
    expect(preferencesOf(saved.body)).toEqual([[diplomatico.id]]);
  });

  it('asks for a choice on each line, and applies a different one to each', async () => {
    const stock = await seedStock();
    const diplomatico = await seedBottle({ name: 'Diplomatico', categoryId: stock.rum.id });
    const file = await exportRumRecipe(stock, [[stock.havana.id], [stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    const matches = await preview(file);
    expect(matches.bottles.map(({ ref }) => ref.key)).toEqual(['0/0', '1/0']);

    await expectRefused(file, choices(matches), 'importPreferenceConflict', [
      { line: 0, preferredIndex: 0, name: 'Havana' },
      { line: 1, preferredIndex: 0, name: 'Havana' },
    ]);
    await expectRefused(
      file,
      choices(matches, { '0/0': replacedBy(diplomatico.id) }),
      'importPreferenceConflict',
      [{ line: 1, preferredIndex: 0, name: 'Havana' }],
    );
    const saved = await confirm(
      file,
      choices(matches, { '0/0': replacedBy(diplomatico.id), '1/0': removed }),
    ).expect(201);
    expect(preferencesOf(saved.body)).toEqual([[diplomatico.id], []]);
  });

  it('asks for a choice for each preference of one line', async () => {
    const stock = await seedStock();
    const second = await seedBottle({ name: 'Clairin', categoryId: stock.rum.id });
    const diplomatico = await seedBottle({ name: 'Diplomatico', categoryId: stock.rum.id });
    const file = await exportRumRecipe(stock, [[stock.havana.id, second.id]], async () => {
      await moveBottle(stock.havana.id, stock.whisky.id);
      await moveBottle(second.id, stock.whisky.id);
    });
    const matches = await preview(file);
    const [first, last] = matches.bottles.map(({ ref }) => ref);

    await expectRefused(
      file,
      choices(matches, { [first!.key]: removed }),
      'importPreferenceConflict',
      [{ line: 0, preferredIndex: 1, name: last!.name }],
    );
    const saved = await confirm(
      file,
      choices(matches, { [first!.key]: removed, [last!.key]: replacedBy(diplomatico.id) }),
    ).expect(201);
    expect(preferencesOf(saved.body)).toEqual([[diplomatico.id]]);
  });

  it('refuses a bottle outside the category, without details', async () => {
    const stock = await seedStock();
    const file = await exportRumRecipe(stock, [[stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    const resolutions = choices(await preview(file), { '0/0': replacedBy(stock.havana.id) });
    await expectRefused(file, resolutions, 'importBottleCategory');
  });

  it('refuses the bottle chosen once it has moved or left the stock, then takes another', async () => {
    const stock = await seedStock();
    const diplomatico = await seedBottle({ name: 'Diplomatico', categoryId: stock.rum.id });
    const clairin = await seedBottle({ name: 'Clairin', categoryId: stock.rum.id });
    const file = await exportRumRecipe(stock, [[stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    const matches = await preview(file);
    const chosen = choices(matches, { '0/0': replacedBy(diplomatico.id) });

    // The choice was made: this refusal is not the one of a missing choice, and names nothing
    await moveBottle(diplomatico.id, stock.whisky.id);
    await expectRefused(file, chosen, 'importBottleCategory');
    await request.delete(`/api/bottles/${diplomatico.id}`).set(authHeader()).expect(200);
    await expectRefused(file, chosen, 'importUnresolved', [
      { line: 0, kind: 'bottle', name: 'Havana' },
    ]);

    // A refreshed preview still suggests nothing
    const refreshed = await preview(file);
    expect(refreshed.bottles).toEqual(matches.bottles);
    const saved = await confirm(file, choices(refreshed, { '0/0': replacedBy(clairin.id) })).expect(
      201,
    );
    expect(preferencesOf(saved.body)).toEqual([[clairin.id]]);
  });

  it('checks the bottle against the category chosen for the line', async () => {
    const stock = await seedStock();
    const diplomatico = await seedBottle({ name: 'Diplomatico', categoryId: stock.rum.id });
    const file = await exportRumRecipe(stock, [[stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    const matches = await preview(file);
    const toWhisky = { rum: { action: 'use_existing', existingId: stock.whisky.id } };
    const send = (choice?: object) => ({
      ...choices(matches, choice && { '0/0': choice }),
      categories: toWhisky,
    });

    await expectRefused(file, send(replacedBy(diplomatico.id)), 'importBottleCategory');
    // The category now holds the bottle: that is still for the admin to say
    await expectRefused(file, send(), 'importPreferenceConflict', [
      { line: 0, preferredIndex: 0, name: 'Havana' },
    ]);
    const saved = await confirm(file, send(replacedBy(stock.havana.id))).expect(201);
    expect(saved.body.ingredients[0].categoryId).toBe(stock.whisky.id);
    expect(preferencesOf(saved.body)).toEqual([[stock.havana.id]]);
  });

  it('can only be removed on a stock without the bottle nor the category', async () => {
    const stock = await seedStock();
    const file = await exportRumRecipe(stock, [[stock.havana.id]], () =>
      moveBottle(stock.havana.id, stock.whisky.id),
    );
    await cleanDatabase();
    await seedRequiredData();
    const other = await seedBottle({
      name: 'Lagavulin',
      categoryId: (await seedCategory({ name: 'Whisky' })).id,
    });
    const matches = await preview(file);
    expect(matches.bottles).toMatchObject([
      { status: 'ambiguous', existingMatch: null, ambiguousMatches: [] },
    ]);
    const send = (choice: object) => ({
      units: { cl: { action: 'create', data: {} } },
      categories: { rum: { action: 'create', data: {} } },
      bottleOccurrences: { '0/0': choice },
    });

    // The new unit and category are written before the bottle is checked, then cancelled
    await expectRefused(file, send(replacedBy(other.id)), 'importBottleCategory');
    const saved = await confirm(file, send(removed)).expect(201);
    expect(saved.body.ingredients[0].category.name).toBe('Rum');
    expect(preferencesOf(saved.body)).toEqual([[]]);
    expect(await prisma.bottle.count()).toBe(1);
  });
});

describe('the other bottles of a file with a conflicting preference', () => {
  /** A line of whisky and a line of rum, which both name Havana. */
  async function previewWith(whiskyLine: object, conflictingCategory: string) {
    const line = { quantity: 4, unit: { abbreviation: 'cl' } };
    const { bottles } = await preview({
      version: 1,
      cocktail: {
        name: 'Mixed',
        ingredients: [
          { ...line, ...whiskyLine },
          {
            ...line,
            sourceType: 'CATEGORY',
            sourceName: 'Rum',
            preferredBottles: [{ name: 'Havana', categoryName: conflictingCategory }],
          },
        ],
      },
    } as unknown as RecipeFile);
    return bottles.map(({ status }) => status);
  }
  const whiskyBottle = {
    sourceType: 'BOTTLE',
    sourceName: 'Havana',
    sourceDetail: { categoryName: 'Whisky' },
  };

  it('are compared by the category the file gives, like every repeated reference', async () => {
    const { whisky } = await seedStock();
    await seedBottle({ name: 'Havana', categoryId: whisky.id });
    await seedCategory({ name: 'Gin' });

    // The file may mean one stock or two under Havana of Whisky
    expect(await previewWith(whiskyBottle, 'Whisky')).toEqual(['ambiguous', 'ambiguous']);
    // Havana of Gin is another bottle: the first line keeps its match
    expect(await previewWith(whiskyBottle, 'Gin')).toEqual(['matched', 'ambiguous']);
  });
});
