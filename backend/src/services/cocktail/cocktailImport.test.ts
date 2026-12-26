import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  prisma,
  seedUnit,
  seedCategory,
  seedBottle,
  seedIngredient,
  seedCocktail,
} from '../../test/helpers';
import { ImportRecipeV1, ImportResolutions } from '../../validation/cocktailImport';
import { confirmImport, previewImport } from './cocktailImport';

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

const CL = { name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 };

// Parsed like the routes do, so schema defaults apply
function recipe(ingredients: unknown[], name = 'Imported') {
  return ImportRecipeV1.parse({
    version: 1,
    cocktail: { name, ingredients, instructions: [{ text: 'Shake' }] },
  }).cocktail;
}

function resolutions(value: unknown) {
  return ImportResolutions.parse(value);
}

const rumBottleLine = {
  sourceType: 'BOTTLE',
  sourceName: 'Havana',
  sourceDetail: { categoryName: 'Rum', categoryType: 'SPIRIT' },
  quantity: 4,
  unit: CL,
};

async function rowCounts() {
  return {
    cocktails: await prisma.cocktail.count(),
    lines: await prisma.cocktailIngredient.count(),
    units: await prisma.unit.count(),
    categories: await prisma.category.count(),
    bottles: await prisma.bottle.count(),
    ingredients: await prisma.ingredient.count(),
  };
}

async function expectUnresolved(promise: Promise<unknown>, details: unknown[]) {
  await expect(promise).rejects.toMatchObject({
    status: 400,
    i18nKey: 'errors.importUnresolved',
    details,
  });
}

describe('previewImport', () => {
  it('should report a cocktail of the same name whatever its case', async () => {
    await seedCocktail({ name: 'Mojito' });

    const preview = await previewImport(recipe([], 'mOJITO'));
    expect(preview.cocktail.alreadyExists).toBe(true);
  });

  it('should not report a cocktail whose name only starts the same', async () => {
    await seedCocktail({ name: 'Mojito Royal' });

    const preview = await previewImport(recipe([], 'Mojito'));
    expect(preview.cocktail.alreadyExists).toBe(false);
  });

  it('should name an existing match after the compared field', async () => {
    const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'CL' });
    const category = await seedCategory({ name: 'Rum' });

    const preview = await previewImport(
      recipe([
        { sourceType: 'CATEGORY', sourceName: 'rum', quantity: 4, unit: { abbreviation: 'cl' } },
      ]),
    );
    expect(preview.units[0]).toMatchObject({
      status: 'matched',
      existingMatch: { id: unit.id, name: 'CL' },
    });
    expect(preview.categories[0]).toMatchObject({
      status: 'matched',
      existingMatch: { id: category.id, name: 'Rum' },
    });
  });

  it('should send the translations of an existing match as an object', async () => {
    await seedCategory({ name: 'Rum', nameTranslations: JSON.stringify({ fr: 'Rhum' }) });

    const preview = await previewImport(
      recipe([
        { sourceType: 'CATEGORY', sourceName: 'rum', quantity: 4, unit: { abbreviation: 'cl' } },
      ]),
    );
    expect(preview.categories[0].existingMatch).toMatchObject({
      name: 'Rum',
      nameTranslations: { fr: 'Rhum' },
    });
  });

  it('should not list the preferred bottles of a line that is not a category line', async () => {
    const preview = await previewImport(
      recipe([{ ...rumBottleLine, preferredBottles: [{ name: 'Diplomatico' }] }]),
    );
    expect(preview.bottles.map((entity) => entity.ref.name)).toEqual(['Havana']);
  });

  it('should keep the refs of every kind of entity', async () => {
    const preview = await previewImport(
      recipe([
        rumBottleLine,
        {
          sourceType: 'INGREDIENT',
          sourceName: 'Mint',
          sourceDetail: { icon: '🌿' },
          quantity: 1,
          unit: CL,
        },
        {
          sourceType: 'CATEGORY',
          sourceName: 'Gin',
          quantity: 2,
          unit: CL,
          preferredBottles: [{ name: 'Tanqueray', categoryName: 'Gin' }],
        },
      ]),
    );
    expect(preview.units).toEqual([
      { ref: { ...CL, nameTranslations: null }, existingMatch: null, status: 'missing' },
    ]);
    expect(preview.bottles.map((entity) => entity.ref)).toEqual([
      { key: '0', line: 0, name: 'Havana', categoryName: 'Rum', categoryType: 'SPIRIT' },
      {
        key: '2/0',
        line: 2,
        preferredIndex: 0,
        name: 'Tanqueray',
        categoryName: 'Gin',
        categoryType: 'SPIRIT',
      },
    ]);
    expect(preview.categories.map((entity) => entity.ref)).toEqual([
      { name: 'Rum', type: 'SPIRIT', desiredStock: 1, nameTranslations: null },
      { name: 'Gin', type: 'SPIRIT', desiredStock: 1, nameTranslations: null },
    ]);
    expect(preview.ingredients[0].ref).toEqual({
      name: 'Mint',
      icon: '🌿',
      nameTranslations: null,
    });
  });
});

describe('confirmImport - unresolved references', () => {
  it('should refuse a line whose unit is not resolved and create nothing', async () => {
    const before = await rowCounts();

    await expectUnresolved(
      confirmImport(
        recipe([{ ...rumBottleLine, sourceType: 'INGREDIENT', sourceName: 'Lime' }]),
        resolutions({
          ingredients: { lime: { action: 'create', data: { name: 'Lime' } } },
        }),
      ),
      [{ line: 0, kind: 'unit', name: 'cl' }],
    );
    expect(await rowCounts()).toEqual(before);
  });

  it('should refuse a line without unit', async () => {
    const lime = await seedIngredient({ name: 'Lime' });

    await expectUnresolved(
      confirmImport(
        recipe([{ sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1 }]),
        resolutions({
          ingredients: { lime: { action: 'use_existing', existingId: lime.id } },
        }),
      ),
      [{ line: 0, kind: 'unit', name: null }],
    );
  });

  it('should fall back on the category of a skipped bottle', async () => {
    const unit = await seedUnit();
    const rum = await seedCategory({ name: 'Rum' });

    const cocktail = await confirmImport(
      recipe([rumBottleLine]),
      resolutions({
        units: { cl: { action: 'use_existing', existingId: unit.id } },
        categories: { rum: { action: 'use_existing', existingId: rum.id } },
        bottles: { havana: { action: 'skip' } },
      }),
    );
    expect(cocktail.ingredients).toMatchObject([
      {
        sourceType: 'CATEGORY',
        categoryId: rum.id,
        bottleId: null,
        ingredientId: null,
        unitId: unit.id,
      },
    ]);
  });

  it('should refuse a skipped bottle whose category is not resolved and write nothing', async () => {
    const unit = await seedUnit();
    const before = await rowCounts();

    await expectUnresolved(
      confirmImport(
        recipe([rumBottleLine]),
        resolutions({
          units: { cl: { action: 'use_existing', existingId: unit.id } },
          categories: { rum: { action: 'skip' } },
          bottles: { havana: { action: 'skip' } },
        }),
      ),
      [{ line: 0, kind: 'bottle', name: 'Havana' }],
    );
    expect(await rowCounts()).toEqual(before);
  });

  it('should refuse a bottle to create without a resolved category', async () => {
    const unit = await seedUnit();
    const before = await rowCounts();

    await expectUnresolved(
      confirmImport(
        recipe([rumBottleLine]),
        resolutions({
          units: { cl: { action: 'use_existing', existingId: unit.id } },
          categories: { rum: { action: 'skip' } },
          bottles: {
            havana: {
              action: 'create',
              data: { name: 'Havana Club 3', categoryName: 'Rum', capacityMl: 700 },
            },
          },
        }),
      ),
      // Named as in the file, not as the admin renamed it
      [{ line: 0, kind: 'bottle', name: 'Havana' }],
    );
    expect(await rowCounts()).toEqual(before);
  });

  it('should give the line of a preferred bottle to create without a resolved category', async () => {
    const unit = await seedUnit();
    const rum = await seedCategory({ name: 'Rum' });

    await expectUnresolved(
      confirmImport(
        recipe([
          { sourceType: 'CATEGORY', sourceName: 'Rum', quantity: 2, unit: CL },
          {
            sourceType: 'CATEGORY',
            sourceName: 'Gin',
            quantity: 1,
            unit: CL,
            preferredBottles: [{ name: 'Tanqueray' }],
          },
        ]),
        resolutions({
          units: { cl: { action: 'use_existing', existingId: unit.id } },
          categories: { rum: { action: 'use_existing', existingId: rum.id } },
          bottles: {
            tanqueray: { action: 'create', data: { name: 'Tanqueray', capacityMl: 700 } },
          },
        }),
      ),
      [{ line: 1, kind: 'bottle', name: 'Tanqueray' }],
    );
  });

  it('should list every unresolved line at once', async () => {
    await expectUnresolved(
      confirmImport(
        recipe([
          { sourceType: 'CATEGORY', sourceName: 'Gin', quantity: 2, unit: CL },
          { sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit: CL },
        ]),
        resolutions({}),
      ),
      [
        { line: 0, kind: 'unit', name: 'cl' },
        { line: 0, kind: 'category', name: 'Gin' },
        { line: 1, kind: 'unit', name: 'cl' },
        { line: 1, kind: 'ingredient', name: 'Lime' },
      ],
    );
  });

  it('should refuse a use_existing choice without id', async () => {
    const unit = await seedUnit();

    await expectUnresolved(
      confirmImport(
        recipe([{ sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit: CL }]),
        resolutions({
          units: { cl: { action: 'use_existing', existingId: unit.id } },
          ingredients: { lime: { action: 'use_existing' } },
        }),
      ),
      [{ line: 0, kind: 'ingredient', name: 'Lime' }],
    );
  });

  it('should answer unknownReference for an existing id that names no row', async () => {
    const unit = await seedUnit();

    await expect(
      confirmImport(
        recipe([{ sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit: CL }]),
        resolutions({
          units: { cl: { action: 'use_existing', existingId: unit.id } },
          ingredients: { lime: { action: 'use_existing', existingId: 99999 } },
        }),
      ),
    ).rejects.toMatchObject({
      status: 400,
      i18nKey: 'errors.unknownReference',
      details: [{ line: 0, field: 'ingredientId', id: 99999 }],
    });
    expect(await prisma.cocktail.count()).toBe(0);
  });
});

describe('bottle choices at confirmation', () => {
  const file = recipe([rumBottleLine]);
  const use = (existingId: number) => ({ action: 'use_existing', existingId });
  const withUnit = { units: { cl: { action: 'create', data: CL } } };

  it('uses the exact pre-C-07 category for preview, then allows a different chosen category', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const upper = await seedCategory({ name: 'RUM' });
    const bottle = await seedBottle({ name: 'Maison', categoryId: upper.id });
    const line = { ...rumBottleLine, sourceName: 'Maison' };
    const input = recipe([line]);
    const exact = await previewImport(input);
    expect(exact.categories[0]).toMatchObject({ status: 'matched', existingMatch: { id: rum.id } });
    expect(exact.bottles[0]).toMatchObject({ status: 'missing', existingMatch: null });

    const undecidable = recipe([{ ...line, sourceDetail: { categoryName: 'rum' } }]);
    const preview = await previewImport(undecidable);
    expect(preview.categories[0].status).toBe('ambiguous');
    expect(preview.bottles[0]).toMatchObject({
      status: 'ambiguous',
      existingMatch: null,
      ambiguousMatches: [{ id: bottle.id }],
    });
    const choices = { ...withUnit, bottleOccurrences: { 0: use(bottle.id) } };
    await expect(confirmImport(undecidable, resolutions(choices))).rejects.toMatchObject({
      i18nKey: 'errors.importAmbiguousBottle',
    });
    const imported = await confirmImport(
      input,
      resolutions({ ...choices, categories: { rum: use(upper.id) } }),
    );
    expect(imported.ingredients[0].bottleId).toBe(bottle.id);
    const created = await confirmImport(
      input,
      resolutions({
        ...withUnit,
        categories: { rum: use(rum.id) },
        bottleOccurrences: { 0: { action: 'create', data: { capacityMl: 700 } } },
      }),
    );
    expect(created.ingredients[0].bottle).toMatchObject({ name: 'Maison', categoryId: rum.id });
  });

  it('accepts different category spellings when they resolve to the same stock category', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const first = await seedBottle({ name: 'First', categoryId: rum.id });
    const maison = await seedBottle({ name: 'Maison', categoryId: rum.id });
    const input = recipe([
      { ...rumBottleLine, sourceName: 'Maison', sourceDetail: { categoryName: 'RUM' } },
      {
        sourceType: 'CATEGORY',
        sourceName: 'Rum',
        quantity: 1,
        unit: CL,
        preferredBottles: [{ name: 'First', categoryName: 'rum' }],
      },
    ]);
    const preview = await previewImport(input);
    expect(preview.categories).toMatchObject([
      { status: 'matched', existingMatch: { id: rum.id } },
    ]);
    expect(preview.bottles).toMatchObject([
      { status: 'matched', existingMatch: { id: maison.id } },
      { status: 'matched', existingMatch: { id: first.id } },
    ]);
    const saved = await confirmImport(
      input,
      resolutions({
        ...withUnit,
        categories: { rum: use(rum.id) },
        bottleOccurrences: { 0: use(maison.id), '1/0': use(first.id) },
      }),
    );
    expect(saved.ingredients).toMatchObject([
      { bottleId: maison.id },
      { categoryId: rum.id, preferredBottles: [{ bottleId: first.id }] },
    ]);
  });

  it.each(['legacy', 'occurrence'])(
    'rechecks %s choices in the destination category and rolls back a stale choice',
    async (format) => {
      const category = await seedCategory({ name: 'Rhum' });
      const first = await seedBottle({ name: 'Havana', categoryId: category.id });
      expect((await previewImport(file)).bottles[0].status).toBe('missing');
      const submit = (choice: object) =>
        confirmImport(
          file,
          resolutions({
            ...withUnit,
            categories: { rum: use(category.id) },
            ...(format === 'legacy'
              ? { bottles: { havana: choice } }
              : { bottleOccurrences: { 0: choice } }),
          }),
        );
      const before = await rowCounts();
      await expect(submit({ action: 'create', data: { capacityMl: 700 } })).rejects.toMatchObject({
        i18nKey: 'errors.importAmbiguousBottle',
      });
      expect(await rowCounts()).toEqual(before);
      await prisma.bottle.update({ where: { id: first.id }, data: { name: 'Renamed' } });
      const replacement = await seedBottle({ name: 'HAVANA', categoryId: category.id });
      const afterRename = await rowCounts();
      await expect(submit(use(first.id))).rejects.toMatchObject({
        i18nKey: 'errors.importAmbiguousBottle',
      });
      expect(await rowCounts()).toEqual(afterRename);
      const saved = await submit(use(replacement.id));
      expect(saved.ingredients[0].bottleId).toBe(replacement.id);
      expect(await prisma.bottle.count()).toBe(2);
    },
  );

  it('rejects name-based creation or mapping after a new match appears between preview and confirmation', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const submit = (choice: object) =>
      confirmImport(
        file,
        resolutions({
          ...withUnit,
          categories: { rum: use(rum.id) },
          bottles: { havana: choice },
        }),
      );
    expect((await previewImport(file)).bottles[0].status).toBe('missing');
    const first = await seedBottle({ name: 'Havana', categoryId: rum.id });
    const before = await rowCounts();
    await expect(submit({ action: 'create', data: { capacityMl: 700 } })).rejects.toMatchObject({
      i18nKey: 'errors.importAmbiguousBottle',
    });
    expect(await rowCounts()).toEqual(before);
    expect((await previewImport(file)).bottles[0].existingMatch).toMatchObject({ id: first.id });
    await prisma.bottle.update({ where: { id: first.id }, data: { name: 'Renamed' } });
    await seedBottle({ name: 'Havana', categoryId: rum.id });
    const afterRename = await rowCounts();
    await expect(submit(use(first.id))).rejects.toMatchObject({
      i18nKey: 'errors.importAmbiguousBottle',
    });
    expect(await rowCounts()).toEqual(afterRename);
  });

  it('can explicitly share a newly created bottle between lines and preferences on an empty stock', async () => {
    const repeated = recipe([
      { ...rumBottleLine, position: 40 },
      { ...rumBottleLine, position: 7 },
      {
        sourceType: 'CATEGORY',
        sourceName: 'Rum',
        position: 20,
        quantity: 1,
        unit: CL,
        preferredBottles: [{ name: 'Havana' }, { name: 'Havana' }],
      },
    ]);
    const { bottles } = await previewImport(repeated);
    expect(bottles.map(({ ref, status }) => [ref.key, status])).toEqual([
      ['0', 'ambiguous'],
      ['1', 'ambiguous'],
      ['2/0', 'ambiguous'],
      ['2/1', 'ambiguous'],
    ]);
    const create = { action: 'create', explicit: true, data: { capacityMl: 700 } };
    const reuse = { action: 'reuse_created', explicit: true, createdKey: '0' };
    const submit = (secondPreference: object) =>
      confirmImport(
        repeated,
        resolutions({
          ...withUnit,
          categories: { rum: { action: 'create', data: { name: 'Rum' } } },
          bottleOccurrences: { '0': create, '1': reuse, '2/0': reuse, '2/1': secondPreference },
        }),
      );
    const before = await rowCounts();
    await expect(submit(reuse)).rejects.toMatchObject({
      i18nKey: 'errors.importDuplicatePreference',
    });
    await expect(submit({ ...reuse, createdKey: '2/1' })).rejects.toMatchObject({
      i18nKey: 'errors.importUnresolved',
    });
    expect(await rowCounts()).toEqual(before);
    const saved = await submit(create);
    const [first, second] = await prisma.bottle.findMany({ orderBy: { id: 'asc' } });
    expect(await prisma.bottle.count()).toBe(2);
    expect(saved.ingredients).toMatchObject([
      { bottleId: first.id },
      { bottleId: first.id },
      { preferredBottles: [{ bottleId: first.id }, { bottleId: second.id }] },
    ]);
  });

  it('refuses reuse of a creation from another category', async () => {
    const input = recipe([
      rumBottleLine,
      { ...rumBottleLine, sourceDetail: { categoryName: 'Syrup' } },
    ]);
    const before = await rowCounts();
    await expect(
      confirmImport(
        input,
        resolutions({
          ...withUnit,
          categories: {
            rum: { action: 'create', data: {} },
            syrup: { action: 'create', data: {} },
          },
          bottleOccurrences: {
            '0': { action: 'create', data: { capacityMl: 700 } },
            '1': { action: 'reuse_created', createdKey: '0', explicit: true },
          },
        }),
      ),
    ).rejects.toMatchObject({ i18nKey: 'errors.importBottleCategory' });
    expect(await rowCounts()).toEqual(before);
  });

  it('refuses a stale automatic match and rolls back earlier creations when a namesake appears', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const first = await seedBottle({ name: 'Havana', categoryId: rum.id });
    const preview = await previewImport(file);
    expect(preview.bottles[0].existingMatch).toMatchObject({ id: first.id });
    await seedBottle({ name: 'HAVANA', categoryId: rum.id });
    const before = await rowCounts();
    for (const choices of [
      { bottleOccurrences: { '0': use(first.id) } },
      { bottles: { havana: use(first.id) } },
      {},
    ]) {
      await expect(
        confirmImport(
          file,
          resolutions({ ...withUnit, categories: { rum: use(rum.id) }, ...choices }),
        ),
      ).rejects.toMatchObject({ status: 400, i18nKey: 'errors.importAmbiguousBottle' });
      expect(await rowCounts()).toEqual(before);
    }
  });

  it('refuses stale automatic choices but allows an intentional substitution in the category', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const other = await seedBottle({ name: 'Other rum', categoryId: rum.id });
    const choices = { ...withUnit, categories: { rum: use(rum.id) } };
    await expect(
      confirmImport(file, resolutions({ ...choices, bottleOccurrences: { '0': use(other.id) } })),
    ).rejects.toMatchObject({ i18nKey: 'errors.importAmbiguousBottle' });
    await seedBottle({ name: 'Havana', categoryId: rum.id });
    const create = { action: 'create', data: { capacityMl: 700 } };
    await expect(
      confirmImport(file, resolutions({ ...choices, bottleOccurrences: { '0': create } })),
    ).rejects.toMatchObject({ i18nKey: 'errors.importAmbiguousBottle' });
    const saved = await confirmImport(
      file,
      resolutions({ ...choices, bottleOccurrences: { '0': { ...use(other.id), explicit: true } } }),
    );
    expect(saved.ingredients[0].bottleId).toBe(other.id);
  });

  it('rejects a wrong category for both direct and preferred bottles, even with an explicit id', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const gin = await seedCategory({ name: 'Gin' });
    const other = await seedBottle({ name: 'Havana', categoryId: gin.id });
    const preferred = recipe([
      {
        sourceType: 'CATEGORY',
        sourceName: 'Rum',
        unit: CL,
        quantity: 1,
        preferredBottles: [{ name: 'Havana' }],
      },
    ]);
    for (const input of [file, preferred]) {
      const { bottles } = await previewImport(input);
      expect(bottles[0].status).toBe('missing');
      const bottleOccurrences = { [bottles[0].ref.key]: { ...use(other.id), explicit: true } };
      await expect(
        confirmImport(
          input,
          resolutions({ ...withUnit, categories: { rum: use(rum.id) }, bottleOccurrences }),
        ),
      ).rejects.toMatchObject({ i18nKey: 'errors.importBottleCategory' });
    }
    expect(await prisma.cocktail.count()).toBe(0);
  });

  it('refuses a preferred bottle moved to another category after the preview', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const gin = await seedCategory({ name: 'Gin' });
    const havana = await seedBottle({ name: 'Havana', categoryId: rum.id });
    const input = recipe([
      {
        sourceType: 'CATEGORY',
        sourceName: 'Rum',
        unit: CL,
        quantity: 1,
        preferredBottles: [{ name: 'Havana', categoryName: 'Rum' }],
      },
    ]);
    const { bottles } = await previewImport(input);
    expect(bottles[0].existingMatch).toMatchObject({ id: havana.id });
    await prisma.bottle.update({ where: { id: havana.id }, data: { categoryId: gin.id } });

    const before = await rowCounts();
    for (const explicit of [undefined, true]) {
      await expect(
        confirmImport(
          input,
          resolutions({
            ...withUnit,
            categories: { rum: use(rum.id) },
            bottleOccurrences: { [bottles[0].ref.key]: { ...use(havana.id), explicit } },
          }),
        ),
      ).rejects.toMatchObject({ status: 400, i18nKey: 'errors.importBottleCategory' });
    }
    expect(await rowCounts()).toEqual(before);
  });

  // The journeys by the routes are in routes/importPreferenceConflicts.test.ts
  it('leaves a preference that contradicts its category line to the admin', async () => {
    const inconsistent = recipe([
      {
        sourceType: 'CATEGORY',
        sourceName: 'Rum',
        unit: CL,
        quantity: 1,
        preferredBottles: [{ name: 'Havana', categoryName: 'Gin' }, { name: 'Clairin' }],
      },
    ]);
    const { bottles, categories } = await previewImport(inconsistent);
    expect(bottles.map(({ ref, status }) => [ref.conflictingCategoryName, status])).toEqual([
      ['Gin', 'ambiguous'],
      [undefined, 'missing'],
    ]);
    expect(categories.map(({ ref }) => ref)).toEqual([
      { name: 'Rum', type: 'SPIRIT', desiredStock: 1, nameTranslations: null },
    ]);
    const before = await rowCounts();
    await expect(confirmImport(inconsistent, undefined)).rejects.toMatchObject({
      status: 400,
      i18nKey: 'errors.importPreferenceConflict',
      details: [{ line: 0, preferredIndex: 0, name: 'Havana' }],
    });
    expect(await rowCounts()).toEqual(before);
  });

  it('never falls back to the category for an omitted choice', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    await expectUnresolved(
      confirmImport(file, resolutions({ ...withUnit, categories: { rum: use(rum.id) } })),
      [{ line: 0, kind: 'bottle', name: 'Havana' }],
    );
  });

  it('does not silently share a single local match between repeated v1 references', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const bottle = await seedBottle({ name: 'Havana', categoryId: rum.id });
    const repeated = recipe([rumBottleLine, { ...rumBottleLine, sourceName: 'HAVANA' }]);
    const preview = await previewImport(repeated);
    expect(preview.bottles.map(({ status }) => status)).toEqual(['ambiguous', 'ambiguous']);
    const first = { ...use(bottle.id), explicit: true };
    const second = { action: 'create', explicit: true, data: { capacityMl: 700 } };
    const saved = await confirmImport(
      repeated,
      resolutions({
        ...withUnit,
        categories: { rum: use(rum.id) },
        bottleOccurrences: { '0': first, '1': second },
      }),
    );
    expect(saved.ingredients[0].bottleId).toBe(bottle.id);
    expect(saved.ingredients[1].bottleId).not.toBe(bottle.id);
  });

  // The database refuses a bottle in a category deleted since the preview
  it('names the first line at fault, whether a check or the database refuses it', async () => {
    const other = { ...rumBottleLine, sourceName: 'Other' };
    const refusedByDatabase = { action: 'create', data: { capacityMl: 700 } };
    const submit = (first: object, second: object) =>
      confirmImport(
        recipe([rumBottleLine, other]),
        resolutions({
          ...withUnit,
          categories: { rum: use(99999) },
          bottleOccurrences: { '0': first, '1': second },
        }),
      );
    const before = await rowCounts();
    await expect(submit(refusedByDatabase, use(99999))).rejects.toMatchObject({ code: 'P2003' });
    await expectUnresolved(submit(use(99999), refusedByDatabase), [
      { line: 0, kind: 'bottle', name: 'Havana' },
    ]);
    expect(await rowCounts()).toEqual(before);
  });

  it('cancels the entities already created when a later line is refused', async () => {
    const before = await rowCounts();
    const lime = { sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit: CL };
    const submit = (sugar: object) =>
      confirmImport(
        recipe([rumBottleLine, lime, { ...lime, sourceName: 'Sugar' }]),
        resolutions({
          ...withUnit,
          categories: { rum: { action: 'create', data: { desiredStock: 0 } } },
          bottleOccurrences: { '0': { action: 'create', data: { capacityMl: 700 } } },
          ingredients: { lime: { action: 'create', data: {} }, sugar },
        }),
      );
    await expectUnresolved(submit({ action: 'skip' }), [
      { line: 2, kind: 'ingredient', name: 'Sugar' },
    ]);
    await expect(submit(use(99999))).rejects.toMatchObject({
      i18nKey: 'errors.unknownReference',
    });
    expect(await rowCounts()).toEqual(before);

    await submit({ action: 'create', data: {} });
    expect(await rowCounts()).toEqual({
      cocktails: before.cocktails + 1,
      lines: before.lines + 3,
      units: before.units + 1,
      categories: before.categories + 1,
      bottles: before.bottles + 1,
      ingredients: before.ingredients + 2,
    });
    // An explicit target of zero is not a missing one (C-74)
    expect(await prisma.category.findFirst({ where: { name: 'Rum' } })).toMatchObject({
      desiredStock: 0,
    });
  });

  it('refuses a creation sent under another category of the recipe', async () => {
    const [rum, gin] = [await seedCategory({ name: 'Rum' }), await seedCategory({ name: 'Gin' })];
    const input = recipe([
      rumBottleLine,
      { sourceType: 'CATEGORY', sourceName: 'Gin', quantity: 1, unit: CL },
    ]);
    const submit = (categoryName: string) =>
      confirmImport(
        input,
        resolutions({
          ...withUnit,
          categories: { rum: use(rum.id), gin: use(gin.id) },
          bottleOccurrences: {
            '0': { action: 'create', explicit: true, data: { capacityMl: 700, categoryName } },
          },
        }),
      );
    const before = await rowCounts();
    await expect(submit('Gin')).rejects.toMatchObject({
      status: 400,
      i18nKey: 'errors.importBottleCategory',
    });
    expect(await rowCounts()).toEqual(before);
    const saved = await submit('RUM');
    expect(saved.ingredients[0].bottle).toMatchObject({ name: 'Havana', categoryId: rum.id });
  });

  it('refuses a bottle when no category of the stock has the name in the file', async () => {
    const gin = await seedCategory({ name: 'Gin' });
    const bottle = await seedBottle({ name: 'Havana', categoryId: gin.id });
    const before = await rowCounts();
    for (const categories of [{}, { rum: { action: 'skip' } }]) {
      await expect(
        confirmImport(
          file,
          resolutions({
            ...withUnit,
            categories,
            bottleOccurrences: { '0': { ...use(bottle.id), explicit: true } },
          }),
        ),
      ).rejects.toMatchObject({ status: 400, i18nKey: 'errors.importBottleCategory' });
    }
    expect(await rowCounts()).toEqual(before);
  });

  it('matches a bottle of any category when the file gives none', async () => {
    const gin = await seedCategory({ name: 'Gin' });
    const havana = await seedBottle({ name: 'Havana', categoryId: gin.id });
    const other = await seedBottle({ name: 'Other', categoryId: gin.id });
    const input = recipe([{ sourceType: 'BOTTLE', sourceName: 'Havana', quantity: 4, unit: CL }]);
    expect((await previewImport(input)).bottles[0].existingMatch).toMatchObject({ id: havana.id });
    for (const choice of [use(havana.id), { ...use(other.id), explicit: true }]) {
      const saved = await confirmImport(
        input,
        resolutions({ ...withUnit, bottleOccurrences: { '0': choice } }),
      );
      expect(saved.ingredients[0].bottleId).toBe(choice.existingId);
    }
  });

  it.each([
    ['an existing bottle without id', { action: 'use_existing', explicit: true }],
    ['an existing bottle with a null id', { action: 'use_existing', existingId: null }],
    ['a creation without data', { action: 'create', explicit: true }],
  ])('names the line of an incomplete choice: %s', async (_case, choice) => {
    const rum = await seedCategory({ name: 'Rum' });
    const before = await rowCounts();
    await expectUnresolved(
      confirmImport(
        file,
        resolutions({
          ...withUnit,
          categories: { rum: use(rum.id) },
          bottleOccurrences: { '0': choice },
        }),
      ),
      [{ line: 0, kind: 'bottle', name: 'Havana' }],
    );
    expect(await rowCounts()).toEqual(before);
  });

  it.each([
    ['both formats', { bottles: { havana: 'skip' }, bottleOccurrences: { '0': 'skip' } }],
    ['two names equal ignoring case', { bottles: { havana: 'skip', HAVANA: 'skip' } }],
  ])('refuses choices sent under %s, even to skip the bottle', async (_case, sent) => {
    const rum = await seedCategory({ name: 'Rum' });
    const choices = Object.fromEntries(
      Object.entries(sent).map(([format, byKey]) => [
        format,
        Object.fromEntries(Object.entries(byKey).map(([key, action]) => [key, { action }])),
      ]),
    );
    const before = await rowCounts();
    await expect(
      confirmImport(
        file,
        resolutions({ ...withUnit, categories: { rum: use(rum.id) }, ...choices }),
      ),
    ).rejects.toMatchObject({ i18nKey: 'errors.importAmbiguousBottle' });
    expect(await rowCounts()).toEqual(before);
  });
});

describe('confirmImport - recipe lines', () => {
  it('should write every line with its unit and the key of its source type', async () => {
    const cocktail = await confirmImport(
      recipe([
        rumBottleLine,
        { sourceType: 'CATEGORY', sourceName: 'Rum', quantity: 2, unit: CL },
        { sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit: CL },
      ]),
      resolutions({
        units: { cl: { action: 'create', data: CL } },
        categories: { rum: { action: 'create', data: { name: 'Rum' } } },
        bottles: {
          havana: {
            action: 'create',
            data: { name: 'Havana', categoryName: 'Rum', capacityMl: 700 },
          },
        },
        ingredients: { lime: { action: 'create', data: { name: 'Lime' } } },
      }),
    );

    expect(cocktail.ingredients.map((line) => line.sourceType)).toEqual([
      'BOTTLE',
      'CATEGORY',
      'INGREDIENT',
    ]);
    const orphans = await prisma.cocktailIngredient.count({
      where: {
        OR: [
          { sourceType: 'BOTTLE', bottleId: null },
          { sourceType: 'CATEGORY', categoryId: null },
          { sourceType: 'INGREDIENT', ingredientId: null },
        ],
      },
    });
    expect(orphans).toBe(0);
    expect(cocktail.instructions).toMatchObject([{ stepNumber: 1, text: 'Shake' }]);
  });

  it('should create a bottle in the category named by the file when the admin clears it', async () => {
    const cocktail = await confirmImport(
      recipe([rumBottleLine]),
      resolutions({
        units: { cl: { action: 'create', data: CL } },
        categories: { rum: { action: 'create', data: { name: 'Rum' } } },
        bottles: {
          havana: { action: 'create', data: { name: 'Havana', categoryName: '', capacityMl: 700 } },
        },
      }),
    );

    const rum = await prisma.category.findUniqueOrThrow({ where: { name: 'Rum' } });
    expect(cocktail.ingredients[0].bottle).toMatchObject({ name: 'Havana', categoryId: rum.id });
  });

  it('should keep the resolved preferred bottles of a category line and drop the skipped ones', async () => {
    const unit = await seedUnit();
    const gin = await seedCategory({ name: 'Gin' });
    const tanqueray = await seedBottle({ name: 'Tanqueray', categoryId: gin.id });

    const cocktail = await confirmImport(
      recipe([
        {
          sourceType: 'CATEGORY',
          sourceName: 'Gin',
          quantity: 2,
          unit: CL,
          preferredBottles: [
            { name: 'Tanqueray', categoryName: 'Gin' },
            { name: 'Bombay', categoryName: 'Gin' },
          ],
        },
      ]),
      resolutions({
        units: { cl: { action: 'use_existing', existingId: unit.id } },
        categories: { gin: { action: 'use_existing', existingId: gin.id } },
        bottles: {
          tanqueray: { action: 'use_existing', existingId: tanqueray.id },
          bombay: { action: 'skip' },
        },
      }),
    );

    expect(cocktail.ingredients[0].preferredBottles.map((preferred) => preferred.bottleId)).toEqual(
      [tanqueray.id],
    );
  });

  it('should drop the preferred bottles of a line that is not a category line', async () => {
    const unit = await seedUnit();
    const rum = await seedCategory({ name: 'Rum' });
    const havana = await seedBottle({ name: 'Havana', categoryId: rum.id });
    const other = await seedBottle({ name: 'Diplomatico', categoryId: rum.id });

    const cocktail = await confirmImport(
      recipe([
        {
          ...rumBottleLine,
          preferredBottles: [{ name: 'Diplomatico', categoryName: 'Rum' }],
        },
      ]),
      resolutions({
        units: { cl: { action: 'use_existing', existingId: unit.id } },
        categories: { rum: { action: 'use_existing', existingId: rum.id } },
        bottles: {
          havana: { action: 'use_existing', existingId: havana.id },
          diplomatico: { action: 'use_existing', existingId: other.id },
        },
      }),
    );

    expect(cocktail.ingredients[0]).toMatchObject({
      sourceType: 'BOTTLE',
      bottleId: havana.id,
      preferredBottles: [],
    });
  });

  it('should collapse the inner spaces of a category type it creates', async () => {
    const cocktail = await confirmImport(
      recipe([{ sourceType: 'CATEGORY', sourceName: 'Mezcal', quantity: 2, unit: CL }]),
      resolutions({
        units: { cl: { action: 'create', data: CL } },
        categories: {
          mezcal: { action: 'create', data: { name: 'Mezcal', type: 'AGAVE   SPIRIT' } },
        },
      }),
    );

    expect(cocktail.ingredients[0].category).toMatchObject({
      name: 'Mezcal',
      type: 'AGAVE SPIRIT',
    });
    expect(await prisma.categoryType.findUnique({ where: { name: 'AGAVE   SPIRIT' } })).toBeNull();
  });

  // Data older than v1.9.0 can hold ' SPIRIT ' next to 'SPIRIT': the wizard lists both, and the
  // category goes under the one picked, as when it is created by hand (C-57)
  describe('type picked for a category to create', () => {
    /** Imports one category line per category, each category created under the type given. */
    function importUnderTypes(typesByCategory: Record<string, string>) {
      const names = Object.keys(typesByCategory);
      const lines = names.map((name) => ({
        sourceType: 'CATEGORY',
        sourceName: name,
        quantity: 2,
        unit: CL,
      }));
      const categories = Object.fromEntries(
        names.map((name) => [
          name.toLowerCase(),
          { action: 'create', data: { name, type: typesByCategory[name] } },
        ]),
      );
      return confirmImport(
        recipe(lines),
        resolutions({ units: { cl: { action: 'create', data: CL } }, categories }),
      );
    }

    async function typeOf(categoryName: string) {
      return (await prisma.category.findUniqueOrThrow({ where: { name: categoryName } })).type;
    }

    it('should keep an existing type with surrounding spaces, and create no type', async () => {
      await prisma.categoryType.create({ data: { name: ' AGAVE ', color: 'red' } });
      const typeCount = await prisma.categoryType.count();

      await importUnderTypes({ Mezcal: ' AGAVE ' });

      expect(await typeOf('Mezcal')).toBe(' AGAVE ');
      expect(await prisma.categoryType.count()).toBe(typeCount);
    });

    it("should file each category under the type picked when ' SPIRIT ' and 'SPIRIT' both exist", async () => {
      await prisma.categoryType.create({ data: { name: ' SPIRIT ', color: 'red' } });
      const typesBefore = await prisma.categoryType.findMany({ orderBy: { name: 'asc' } });

      await importUnderTypes({ Mezcal: ' SPIRIT ', Gin: 'SPIRIT' });

      expect(await typeOf('Mezcal')).toBe(' SPIRIT ');
      expect(await typeOf('Gin')).toBe('SPIRIT');
      expect(await prisma.categoryType.findMany({ orderBy: { name: 'asc' } })).toEqual(typesBefore);
    });

    it('should trim and collapse a new type, created in gray', async () => {
      await importUnderTypes({ Mezcal: ' agave  x ' });

      expect(await typeOf('Mezcal')).toBe('agave x');
      expect(await prisma.categoryType.findUnique({ where: { name: 'agave x' } })).toEqual({
        name: 'agave x',
        nameTranslations: null,
        color: 'gray',
      });
    });

    it.each([
      ['a blank new type', '   '],
      ['a new type of invisible characters', '\u200B\u2060'],
      ['a new type of blank characters', '\u2800'],
    ])('should refuse %s, pointing at its resolution, and write nothing', async (_case, type) => {
      const before = await rowCounts();
      const typeCount = await prisma.categoryType.count();

      await expect(importUnderTypes({ Mezcal: type })).rejects.toMatchObject({
        status: 400,
        details: [{ path: 'body.resolutions.categories.mezcal.data.type', code: 'too_small' }],
      });
      expect(await rowCounts()).toEqual(before);
      expect(await prisma.categoryType.count()).toBe(typeCount);
    });
  });

  it('should read resolution keys whatever their case', async () => {
    const unit = await seedUnit();
    const lime = await seedIngredient({ name: 'Lime' });

    const cocktail = await confirmImport(
      recipe([{ sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit: CL }]),
      resolutions({
        units: { CL: { action: 'use_existing', existingId: unit.id } },
        ingredients: { LIME: { action: 'use_existing', existingId: lime.id } },
      }),
    );

    expect(cocktail.ingredients[0]).toMatchObject({ unitId: unit.id, ingredientId: lime.id });
  });

  it('should not create an entity the recipe does not name', async () => {
    const unit = await seedUnit();

    await confirmImport(
      recipe([]),
      resolutions({
        units: { cl: { action: 'use_existing', existingId: unit.id } },
        ingredients: { lime: { action: 'create', data: { name: 'Lime' } } },
      }),
    );

    expect(await prisma.ingredient.count()).toBe(0);
  });
});

// The routes refuse a second category or unit that differs only by case (C-07): an import uses the
// existing one instead of creating it (C-19). Older data may still hold 'Rum' next to 'RUM'.
describe('units and categories that exist ignoring case', () => {
  const rumLine = { sourceType: 'CATEGORY', sourceName: 'rum', quantity: 4, unit: CL };

  describe('previewImport', () => {
    it('should match the exact row before the others equal ignoring case', async () => {
      await seedCategory({ name: 'Rum' });
      const rum = await seedCategory({ name: 'rum' });
      await seedUnit({ abbreviation: 'CL' });
      const cl = await seedUnit({ abbreviation: 'cl' });

      const preview = await previewImport(recipe([rumLine]));

      expect(preview.categories[0]).toMatchObject({
        status: 'matched',
        existingMatch: { id: rum.id, name: 'rum' },
      });
      expect(preview.units[0]).toMatchObject({
        status: 'matched',
        existingMatch: { id: cl.id, name: 'cl' },
      });
    });

    it('should list the rows a name could mean when several are equal ignoring case and none exactly', async () => {
      const rum = await seedCategory({
        name: 'Rum',
        nameTranslations: JSON.stringify({ fr: 'Rhum' }),
      });
      const upperRum = await seedCategory({ name: 'RUM' });
      const upperCl = await seedUnit({ abbreviation: 'CL' });
      const titleCl = await seedUnit({ abbreviation: 'Cl' });

      const preview = await previewImport(recipe([rumLine]));

      expect(preview.categories[0]).toMatchObject({
        status: 'ambiguous',
        existingMatch: null,
        ambiguousMatches: [
          { id: rum.id, name: 'Rum', nameTranslations: { fr: 'Rhum' } },
          { id: upperRum.id, name: 'RUM' },
        ],
      });
      expect(preview.units[0]).toMatchObject({
        status: 'ambiguous',
        existingMatch: null,
        ambiguousMatches: [
          { id: upperCl.id, name: 'CL' },
          { id: titleCl.id, name: 'Cl' },
        ],
      });
    });

    it('should always ask for a bottle choice on a case tie, preserving ingredient matches', async () => {
      const rum = await seedCategory({ name: 'Rum' });
      const havana = await seedBottle({ name: 'Havana', categoryId: rum.id });
      const lowerHavana = await seedBottle({ name: 'havana', categoryId: rum.id });
      const lime = await seedIngredient({ name: 'Lime' });
      const lowerLime = await seedIngredient({ name: 'lime' });

      const preview = await previewImport(
        recipe([
          { ...rumBottleLine, sourceName: 'havana' },
          { sourceType: 'INGREDIENT', sourceName: 'lime', quantity: 1, unit: CL },
        ]),
      );

      expect(preview.bottles).toEqual([
        expect.objectContaining({
          status: 'ambiguous',
          existingMatch: null,
          ambiguousMatches: [
            expect.objectContaining({ id: havana.id }),
            expect.objectContaining({ id: lowerHavana.id }),
          ],
        }),
      ]);
      expect(preview.ingredients).toEqual([
        expect.objectContaining({
          status: 'matched',
          existingMatch: expect.objectContaining({ id: lowerLime.id }),
        }),
      ]);

      const upperPreview = await previewImport(
        recipe([
          { ...rumBottleLine, sourceName: 'HAVANA' },
          { sourceType: 'INGREDIENT', sourceName: 'LIME', quantity: 1, unit: CL },
        ]),
      );
      expect(upperPreview.bottles[0]).toMatchObject({
        status: 'ambiguous',
        existingMatch: null,
        ambiguousMatches: [{ id: havana.id }, { id: lowerHavana.id }],
      });
      expect(upperPreview.ingredients[0]).toMatchObject({
        status: 'matched',
        existingMatch: { id: lime.id },
      });
    });
  });

  describe('confirmImport', () => {
    it.each([
      ['in another case', 'rum'],
      ['exactly', 'Rum'],
      ['under the name the admin typed', 'RUM'],
    ])(
      'should use a category that exists %s instead of creating it, with its own type',
      async (_case, name) => {
        const rum = await seedCategory({ name: 'Rum', type: 'SPIRIT' });
        const unit = await seedUnit();
        const typeCount = await prisma.categoryType.count();

        const cocktail = await confirmImport(
          recipe([rumLine]),
          resolutions({
            units: { cl: { action: 'use_existing', existingId: unit.id } },
            categories: { rum: { action: 'create', data: { name, type: 'NEW TYPE' } } },
          }),
        );

        expect(cocktail.ingredients[0]).toMatchObject({
          sourceType: 'CATEGORY',
          categoryId: rum.id,
        });
        expect(await prisma.category.count()).toBe(1);
        expect(await prisma.category.findUniqueOrThrow({ where: { id: rum.id } })).toMatchObject({
          name: 'Rum',
          type: 'SPIRIT',
        });
        expect(await prisma.categoryType.count()).toBe(typeCount);
      },
    );

    it('should use a unit whose abbreviation exists in another case instead of creating it', async () => {
      const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'CL' });

      const cocktail = await confirmImport(
        recipe([{ sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit: CL }]),
        resolutions({
          units: { cl: { action: 'create', data: CL } },
          ingredients: { lime: { action: 'create', data: { name: 'Lime' } } },
        }),
      );

      expect(cocktail.ingredients[0]).toMatchObject({ unitId: unit.id });
      expect(await prisma.unit.findMany({ select: { abbreviation: true } })).toEqual([
        { abbreviation: 'CL' },
      ]);
    });

    it('should create a category once when two references create it under names equal ignoring case', async () => {
      const cocktail = await confirmImport(
        recipe([
          { sourceType: 'CATEGORY', sourceName: 'Mezcal', quantity: 2, unit: CL },
          { sourceType: 'CATEGORY', sourceName: 'Agave', quantity: 1, unit: CL },
        ]),
        resolutions({
          units: { cl: { action: 'create', data: CL } },
          categories: {
            mezcal: { action: 'create', data: { name: 'Mezcal' } },
            agave: { action: 'create', data: { name: 'MEZCAL' } },
          },
        }),
      );

      const mezcal = await prisma.category.findUniqueOrThrow({ where: { name: 'Mezcal' } });
      expect(cocktail.ingredients.map((line) => line.categoryId)).toEqual([mezcal.id, mezcal.id]);
      expect(await prisma.category.count()).toBe(1);
    });

    it.each([
      [
        'category',
        'errors.ambiguousCategoryName',
        { categories: { rum: { action: 'create', data: { name: 'rum' } } } },
        'rum',
        'Rum, RUM',
      ],
      [
        'unit',
        'errors.ambiguousUnitAbbreviation',
        { units: { cl: { action: 'create', data: CL } } },
        'cl',
        'CL, Cl',
      ],
    ])(
      'should refuse a %s to create that several rows hold ignoring case, naming them, and write nothing',
      async (_kind, i18nKey, chosen, name, matches) => {
        await seedCategory({ name: 'Rum' });
        await seedCategory({ name: 'RUM' });
        await seedUnit({ abbreviation: 'CL' });
        await seedUnit({ abbreviation: 'Cl' });
        const before = await rowCounts();

        await expect(confirmImport(recipe([rumLine]), resolutions(chosen))).rejects.toMatchObject({
          status: 409,
          i18nKey,
          details: { name, matches },
        });
        expect(await rowCounts()).toEqual(before);
      },
    );

    it.each([
      ['a blank', '   '],
      ['an invisible', '\u200B'],
    ])(
      'should refuse %s new type even when the category exists ignoring case, and write nothing',
      async (_case, type) => {
        await seedCategory({ name: 'Rum' });
        const unit = await seedUnit();
        const before = await rowCounts();
        const typeCount = await prisma.categoryType.count();

        await expect(
          confirmImport(
            recipe([rumLine]),
            resolutions({
              units: { cl: { action: 'use_existing', existingId: unit.id } },
              categories: { rum: { action: 'create', data: { name: 'rum', type } } },
            }),
          ),
        ).rejects.toMatchObject({
          status: 400,
          details: [{ path: 'body.resolutions.categories.rum.data.type' }],
        });
        expect(await rowCounts()).toEqual(before);
        expect(await prisma.categoryType.count()).toBe(typeCount);
      },
    );

    it('should put a category to create under the exact row when others are equal to it ignoring case', async () => {
      await seedCategory({ name: 'Rum' });
      const lowerRum = await seedCategory({ name: 'rum' });
      const unit = await seedUnit();

      const cocktail = await confirmImport(
        recipe([rumLine]),
        resolutions({
          units: { cl: { action: 'use_existing', existingId: unit.id } },
          categories: { rum: { action: 'create', data: { name: 'rum' } } },
        }),
      );

      expect(cocktail.ingredients[0]).toMatchObject({ categoryId: lowerRum.id });
      expect(await prisma.category.count()).toBe(2);
    });
  });
});

// A name pasted from a macOS file name can hold decomposed accents: 'Cre\u0300me' looks like 'Cr\u00E8me' (C-65)
describe('names in another Unicode form', () => {
  const PEEL = { name: 'E\u0301corce', abbreviation: 'e\u0301corce', conversionFactorToMl: null };
  const creamLine = { sourceType: 'CATEGORY', sourceName: 'Cre\u0300me', quantity: 2, unit: PEEL };

  it('should match a category and a unit stored in the composed form', async () => {
    const cream = await seedCategory({ name: 'Cr\u00E8me' });
    const peel = await seedUnit({ name: '\u00C9corce', abbreviation: '\u00C9CORCE' });

    const preview = await previewImport(recipe([creamLine]));

    expect(preview.categories[0]).toMatchObject({
      status: 'matched',
      existingMatch: { id: cream.id },
    });
    expect(preview.units[0]).toMatchObject({ status: 'matched', existingMatch: { id: peel.id } });
  });

  it('should use the composed category and unit instead of creating their decomposed form', async () => {
    const cream = await seedCategory({ name: 'Cr\u00E8me' });
    const peel = await seedUnit({ name: '\u00C9corce', abbreviation: '\u00E9corce' });

    const cocktail = await confirmImport(
      recipe([creamLine]),
      resolutions({
        units: { 'e\u0301corce': { action: 'create', data: PEEL } },
        categories: { 'cre\u0300me': { action: 'create', data: { name: 'Cre\u0300me' } } },
      }),
    );

    expect(cocktail.ingredients[0]).toMatchObject({ categoryId: cream.id, unitId: peel.id });
    expect(await prisma.category.count()).toBe(1);
    expect(await prisma.unit.count()).toBe(1);
  });

  it('should store a category, unit and ingredient it creates composed, translations included', async () => {
    const translations = { nameTranslations: { fr: 'Cre\u0300me' } };

    await confirmImport(
      recipe([
        creamLine,
        { sourceType: 'INGREDIENT', sourceName: 'Cre\u0300me', quantity: 1, unit: PEEL },
      ]),
      resolutions({
        units: { 'e\u0301corce': { action: 'create', data: { ...PEEL, ...translations } } },
        categories: {
          'cre\u0300me': { action: 'create', data: { name: 'Cre\u0300me', ...translations } },
        },
        ingredients: {
          'cre\u0300me': { action: 'create', data: { name: 'Cre\u0300me', ...translations } },
        },
      }),
    );

    const composed = { nameTranslations: JSON.stringify({ fr: 'Cr\u00E8me' }) };
    expect(await prisma.unit.findMany()).toEqual([
      expect.objectContaining({ name: '\u00C9corce', abbreviation: '\u00E9corce', ...composed }),
    ]);
    expect(await prisma.category.findMany()).toEqual([
      expect.objectContaining({ name: 'Cr\u00E8me', ...composed }),
    ]);
    expect(await prisma.ingredient.findMany()).toEqual([
      expect.objectContaining({ name: 'Cr\u00E8me', ...composed }),
    ]);
  });
});

// Ingredient names are unique as stored: one stored name is one ingredient, used as it is (C-65)
describe('ingredients to create that an ingredient already holds', () => {
  const COMPOSED = 'Cr\u00E8me';
  const DECOMPOSED = 'Cre\u0300me';
  const ingredientLine = (sourceName: string) => ({
    sourceType: 'INGREDIENT',
    sourceName,
    quantity: 1,
    unit: CL,
  });
  const createIngredient = (name: string) => ({ action: 'create', data: { name } });

  async function importIngredients(names: string[]) {
    return confirmImport(
      recipe(names.map(ingredientLine)),
      resolutions({
        units: { cl: { action: 'create', data: CL } },
        ingredients: Object.fromEntries(
          names.map((name) => [name.toLowerCase(), createIngredient(name)]),
        ),
      }),
    );
  }

  it('should create one ingredient for two lines naming it in each Unicode form', async () => {
    const cocktail = await importIngredients([COMPOSED, DECOMPOSED]);

    const [cream] = await prisma.ingredient.findMany();
    expect(cream.name).toBe(COMPOSED);
    expect(cocktail.ingredients.map((line) => line.ingredientId)).toEqual([cream.id, cream.id]);
    expect(await prisma.ingredient.count()).toBe(1);
  });

  it.each([
    ['in the other Unicode form', COMPOSED, DECOMPOSED],
    ['decomposed, under its composed form', DECOMPOSED, COMPOSED],
    ['under its exact name', COMPOSED, COMPOSED],
  ])(
    'should use an existing ingredient named %s instead of creating it',
    async (_case, stored, typed) => {
      const cream = await seedIngredient({ name: stored });

      const cocktail = await importIngredients([typed]);

      expect(cocktail.ingredients[0]).toMatchObject({ ingredientId: cream.id });
      expect(await prisma.ingredient.findMany({ select: { name: true } })).toEqual([
        { name: stored },
      ]);
    },
  );

  it('should use the ingredient stored under the composed name when both forms exist', async () => {
    await seedIngredient({ name: DECOMPOSED });
    const composed = await seedIngredient({ name: COMPOSED });

    const cocktail = await importIngredients([DECOMPOSED]);

    expect(cocktail.ingredients[0]).toMatchObject({ ingredientId: composed.id });
    expect(await prisma.ingredient.count()).toBe(2);
  });

  it('should still create an ingredient whose name differs by case', async () => {
    await seedIngredient({ name: 'Lime' });

    await importIngredients(['lime']);

    expect(
      await prisma.ingredient.findMany({ select: { name: true }, orderBy: { id: 'asc' } }),
    ).toEqual([{ name: 'Lime' }, { name: 'lime' }]);
  });
});

describe('negative quantities', () => {
  const line = (sourceName: string, quantity: number) => ({
    sourceType: 'INGREDIENT',
    sourceName,
    quantity,
    unit: CL,
  });
  const choices = resolutions({
    units: { cl: { action: 'create', data: {} } },
    ingredients: {
      lime: { action: 'create', data: {} },
      mint: { action: 'create', data: {} },
    },
  });

  it('should list each negative line in the preview, by its position in the file', async () => {
    const preview = await previewImport(
      recipe([
        line('Lime', 0),
        line('Mint', -1),
        line('Lime', 0.5),
        { ...line('Mint', -0.25), unit: null },
      ]),
    );

    expect(preview.negativeQuantities).toEqual([
      { line: 1, sourceName: 'Mint', quantity: -1, unitAbbreviation: 'cl' },
      { line: 3, sourceName: 'Mint', quantity: -0.25, unitAbbreviation: null },
    ]);
  });

  it('should refuse the confirmation without writing anything, even without a preview', async () => {
    const before = await rowCounts();

    await expect(
      confirmImport(recipe([line('Lime', 2), line('Mint', -1)]), choices),
    ).rejects.toMatchObject({
      status: 400,
      i18nKey: 'errors.importNegativeQuantity',
      details: [{ path: 'body.recipe.cocktail.ingredients.1.quantity', code: 'too_small' }],
    });
    expect(await rowCounts()).toEqual(before);
  });

  it('should persist zero and a positive fraction as given', async () => {
    const cocktail = await confirmImport(recipe([line('Lime', 0), line('Mint', 0.25)]), choices);

    const lines = await prisma.cocktailIngredient.findMany({
      where: { cocktailId: cocktail.id },
      orderBy: { position: 'asc' },
    });
    expect(lines.map((stored) => stored.quantity)).toEqual([0, 0.25]);
  });
});

// Ingredient names may differ only by case (C-19): `Lime` and `lime` are two ingredients (C-88)
describe('ingredients of a file that differ only by case', () => {
  const LIME = { fr: 'Citron vert', de: 'Limette' };
  const LOWER_LIME = { fr: 'lime' };
  const limeLine = {
    sourceType: 'INGREDIENT',
    sourceName: 'Lime',
    sourceDetail: { icon: '🍋', nameTranslations: LIME },
    quantity: 1,
    unit: CL,
  };
  const lowerLimeLine = {
    ...limeLine,
    sourceName: 'lime',
    sourceDetail: { icon: '🟢', nameTranslations: LOWER_LIME },
    quantity: 2,
  };
  const units = { cl: { action: 'create', data: CL } };
  const ORDERS = [
    { order: 'Lime then lime', lines: [limeLine, lowerLimeLine] },
    { order: 'lime then Lime', lines: [lowerLimeLine, limeLine] },
  ];

  /** The choices the wizard sends without any edit, under the keys of the preview. */
  async function suggestedChoices(file: ReturnType<typeof recipe>) {
    const { ingredients } = await previewImport(file);
    return Object.fromEntries(
      ingredients.map(({ ref, existingMatch }) => [
        ref.key,
        existingMatch
          ? { action: 'use_existing', existingId: (existingMatch as { id: number }).id }
          : { action: 'create', data: ref },
      ]),
    );
  }

  describe.each(ORDERS)('$order', ({ lines }) => {
    const names = lines.map((line) => line.sourceName);
    const quantities = Object.fromEntries(lines.map((line) => [line.sourceName, line.quantity]));

    it.each([
      { stock: 'an empty stock', existing: [], created: ['Lime', 'lime'] },
      { stock: 'both in stock', existing: ['Lime', 'lime'], created: [] },
      { stock: 'only Lime in stock', existing: ['Lime'], created: ['lime'] },
      { stock: 'only lime in stock', existing: ['lime'], created: ['Lime'] },
      { stock: 'another spelling in stock', existing: ['LIME'], created: ['Lime', 'lime'] },
    ])('should import both with $stock', async ({ existing, created }) => {
      for (const name of existing) await seedIngredient({ name });
      const file = recipe(lines);

      const { ingredients } = await previewImport(file);
      expect(ingredients.map(({ ref }) => ref)).toEqual(
        lines.map(({ sourceName, sourceDetail }) => ({
          key: sourceName,
          name: sourceName,
          ...sourceDetail,
        })),
      );
      expect(ingredients.map(({ status }) => status)).toEqual(
        names.map((name) => (created.includes(name) ? 'missing' : 'matched')),
      );

      const cocktail = await confirmImport(
        file,
        resolutions({ units, ingredients: await suggestedChoices(file) }),
      );

      expect(cocktail.ingredients.map((line) => line.ingredient?.name)).toEqual(names);
      for (const { quantity, ingredient } of cocktail.ingredients)
        expect(quantity).toBe(quantities[ingredient!.name]);
      expect(await prisma.ingredient.count()).toBe(existing.length + created.length);
      for (const { sourceName, sourceDetail } of lines) {
        const row = await prisma.ingredient.findUniqueOrThrow({ where: { name: sourceName } });
        if (created.includes(sourceName))
          expect(row).toMatchObject({
            icon: sourceDetail.icon,
            nameTranslations: JSON.stringify(sourceDetail.nameTranslations),
          });
      }
    });

    it.each(['lime', 'Lime', 'LIME'])(
      'should refuse a single choice sent as %s and write nothing',
      async (key) => {
        const lime = await seedIngredient({ name: 'Lime' });
        const before = await rowCounts();

        for (const choice of [
          { action: 'use_existing', existingId: lime.id },
          { action: 'create', data: { name: 'lime' } },
        ])
          await expect(
            confirmImport(recipe(lines), resolutions({ units, ingredients: { [key]: choice } })),
          ).rejects.toMatchObject({
            status: 400,
            i18nKey: 'errors.importIngredientSpellings',
            details: { names: names.join(', ') },
          });
        expect(await rowCounts()).toEqual(before);
      },
    );
  });

  it('should name the skipped one, never give its line the other ingredient', async () => {
    const before = await rowCounts();

    await expectUnresolved(
      confirmImport(
        recipe([limeLine, lowerLimeLine]),
        resolutions({
          units,
          ingredients: { Lime: { action: 'skip' }, lime: { action: 'create', data: {} } },
        }),
      ),
      [{ line: 0, kind: 'ingredient', name: 'Lime' }],
    );
    expect(await rowCounts()).toEqual(before);
  });

  it('should list every line when no choice is sent', async () => {
    await expectUnresolved(
      confirmImport(recipe([limeLine, lowerLimeLine]), resolutions({ units })),
      [
        { line: 0, kind: 'ingredient', name: 'Lime' },
        { line: 1, kind: 'ingredient', name: 'lime' },
      ],
    );
  });

  it('should keep the lowercased key of the other ingredients, and of a repeated name', async () => {
    const mint = { ...limeLine, sourceName: 'Mint' };
    const preview = await previewImport(recipe([limeLine, lowerLimeLine, mint, mint]));

    expect(preview.ingredients.map(({ ref }) => ref.key)).toEqual(['Lime', 'lime', undefined]);
    const { Lime, lime } = await suggestedChoices(recipe([limeLine, lowerLimeLine]));
    const cocktail = await confirmImport(
      recipe([mint, lowerLimeLine, mint, limeLine]),
      resolutions({
        units,
        ingredients: { MINT: { action: 'create', data: {} }, Lime, lime },
      }),
    );
    expect(cocktail.ingredients.map((line) => line.ingredient?.name)).toEqual([
      'Mint',
      'lime',
      'Mint',
      'Lime',
    ]);
  });
});

// No two units may differ only by case (C-07), but older stocks and files may hold some (C-88)
describe('units of a file that differ only by case', () => {
  const upper = { name: 'Centilitre', abbreviation: 'CL', conversionFactorToMl: 10 };
  const title = { name: 'Centilitre', abbreviation: 'Cl', conversionFactorToMl: 10 };
  const large = { ...title, conversionFactorToMl: 100 };
  const line = (sourceName: string, unit: object) => ({
    sourceType: 'INGREDIENT',
    sourceName,
    quantity: 1,
    unit,
  });
  const ingredients = {
    mint: { action: 'create', data: {} },
    sugar: { action: 'create', data: {} },
  };

  it.each([
    { label: 'other factors, empty stock', first: upper, second: large, existing: [] },
    { label: 'other factors, reversed', first: large, second: upper, existing: [] },
    { label: 'other factors, one in stock', first: upper, second: large, existing: [upper] },
    {
      label: 'other factors, both in stock',
      first: upper,
      second: large,
      existing: [upper, large],
    },
    {
      label: 'a factor on one line only',
      first: upper,
      second: { abbreviation: 'Cl' },
      existing: [],
    },
    {
      label: 'the same factor, both in stock',
      first: upper,
      second: title,
      existing: [upper, title],
    },
  ])('should refuse $label, naming the lines, and write nothing', async (test) => {
    for (const unit of test.existing) await seedUnit(unit);
    const file = recipe([
      line('Mint', test.first),
      line('Salt', { abbreviation: 'g' }),
      line('Sugar', test.second),
    ]);
    const before = await rowCounts();
    const refusal = {
      status: 400,
      i18nKey: 'errors.importUnitCollision',
      details: {
        names: `${test.first.abbreviation}, ${test.second.abbreviation}`,
        lines: '1, 3',
      },
    };

    await expect(previewImport(file)).rejects.toMatchObject(refusal);
    await expect(
      confirmImport(
        file,
        resolutions({ units: { cl: { action: 'create', data: upper } }, ingredients }),
      ),
    ).rejects.toMatchObject(refusal);
    expect(await rowCounts()).toEqual(before);
  });

  it('should keep reading one abbreviation given two factors, which is no case collision', async () => {
    const file = recipe([line('Mint', upper), line('Sugar', { ...large, abbreviation: 'CL' })]);

    const { units } = await previewImport(file);
    expect(units.map(({ ref }) => [ref.conversionFactorToMl, ref.merged])).toEqual([
      [100, undefined],
    ]);
  });

  it('should share one unit when nothing but the case differs, and say so', async () => {
    const file = recipe([line('Mint', upper), line('Sugar', title)]);

    const { units } = await previewImport(file);
    expect(units).toMatchObject([
      { status: 'missing', ref: { merged: { spellings: ['CL', 'Cl'], differingFields: [] } } },
    ]);
    const cocktail = await confirmImport(
      file,
      resolutions({ units: { cl: { action: 'create', data: units[0].ref } }, ingredients }),
    );
    expect(cocktail.ingredients.map(({ unit }) => unit.conversionFactorToMl)).toEqual([10, 10]);
    expect(await prisma.unit.count()).toBe(1);
  });

  it('should report another name or translation, and ask to choose when the stock is ambiguous', async () => {
    await seedUnit(upper);
    await seedUnit(title);
    const file = recipe([
      line('Mint', { ...CL, name: 'Centiliter', nameTranslations: { fr: 'Centilitre' } }),
      line('Sugar', { ...CL, abbreviation: 'cL', nameTranslations: {} }),
    ]);

    expect((await previewImport(file)).units).toMatchObject([
      {
        status: 'ambiguous',
        ref: { merged: { spellings: ['cl', 'cL'], differingFields: ['name', 'nameTranslations'] } },
      },
    ]);
  });

  // One unit is kept for both spellings: its conversion may not be the one of the file
  it.each([
    { inFile: 10, inStock: 10, differs: false },
    { inFile: 10, inStock: 100, differs: true },
    { inFile: 10, inStock: null, differs: true },
    { inFile: null, inStock: 10, differs: true },
    { inFile: undefined, inStock: 10, differs: true },
    { inFile: null, inStock: null, differs: false },
    { inFile: undefined, inStock: null, differs: false },
  ])('should compare the file ($inFile) with the unit in stock ($inStock)', async (test) => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: test.inStock });
    const spelled = (abbreviation: string) => ({
      name: 'Centilitre',
      abbreviation,
      ...(test.inFile !== undefined && { conversionFactorToMl: test.inFile }),
    });
    const file = recipe([line('Mint', spelled('CL')), line('Sugar', spelled('Cl'))]);

    const { units } = await previewImport(file);
    expect(units).toMatchObject([{ status: 'matched', existingMatch: { id: unit.id } }]);
    expect(units[0].ref.merged?.stockConversion).toEqual(
      test.differs ? { inFile: test.inFile ?? null, inStock: test.inStock } : undefined,
    );
    // The preview is the only one to say it: either choice then uses the unit in stock as it is
    for (const choice of [
      { action: 'use_existing', existingId: unit.id },
      { action: 'create', data: spelled('Cl') },
    ]) {
      const cocktail = await confirmImport(
        file,
        resolutions({ units: { cl: choice }, ingredients }),
      );
      expect(cocktail.ingredients.map((saved) => saved.unit)).toMatchObject([
        { id: unit.id, conversionFactorToMl: test.inStock },
        { id: unit.id, conversionFactorToMl: test.inStock },
      ]);
    }
    expect(await prisma.unit.findMany()).toEqual([unit]);
  });

  it('should not compare the conversions of a unit the file writes in one way', async () => {
    await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 100 });

    const { units } = await previewImport(recipe([line('Mint', CL), line('Sugar', CL)]));
    expect(units).toMatchObject([{ status: 'matched' }]);
    expect(units[0].ref).toEqual({ ...CL, nameTranslations: null });
  });
});

describe('categories of a file that differ only by case', () => {
  const line = (sourceName: string, sourceDetail: object) => ({
    sourceType: 'CATEGORY',
    sourceName,
    sourceDetail,
    quantity: 1,
    unit: CL,
  });
  const rum = line('Rum', { type: 'SPIRIT', nameTranslations: { fr: 'Rhum' } });
  const upperRum = line('RUM', { type: 'LIQUEUR', desiredStock: 3, nameTranslations: null });
  const LOST = ['type', 'nameTranslations'];

  it.each([
    { order: 'Rum then RUM', lines: [rum, upperRum], kept: 'RUM', type: 'LIQUEUR', lost: LOST },
    {
      order: 'RUM then Rum',
      lines: [upperRum, rum],
      kept: 'Rum',
      type: 'SPIRIT',
      lost: ['type', 'desiredStock', 'nameTranslations'],
    },
  ])('should create one category, saying what it leaves out: $order', async (test) => {
    const file = recipe(test.lines);

    const { categories } = await previewImport(file);
    expect(categories).toMatchObject([
      {
        status: 'missing',
        ref: {
          name: test.kept,
          type: test.type,
          merged: {
            spellings: test.lines.map(({ sourceName }) => sourceName),
            differingFields: test.lost,
          },
        },
      },
    ]);
    const cocktail = await confirmImport(
      file,
      resolutions({
        units: { cl: { action: 'create', data: CL } },
        categories: { rum: { action: 'create', data: categories[0].ref } },
      }),
    );
    const created = await prisma.category.findMany();
    expect(created).toMatchObject([{ name: test.kept, type: test.type }]);
    expect(cocktail.ingredients.map(({ categoryId }) => categoryId)).toEqual([
      created[0].id,
      created[0].id,
    ]);
  });

  it('should say that both spellings use the one in stock', async () => {
    const existing = await seedCategory({ name: 'Rum' });

    expect((await previewImport(recipe([upperRum, rum]))).categories).toMatchObject([
      {
        status: 'matched',
        existingMatch: { id: existing.id },
        ref: { merged: { spellings: ['RUM', 'Rum'] } },
      },
    ]);
  });

  it('should refuse both spellings when each is in stock, and write nothing', async () => {
    await seedCategory({ name: 'Rum' });
    await seedCategory({ name: 'RUM' });
    const before = await rowCounts();
    const refusal = { status: 400, i18nKey: 'errors.importCategoryCollision' };
    const file = recipe([rum, upperRum]);

    await expect(previewImport(file)).rejects.toMatchObject(refusal);
    await expect(
      confirmImport(
        file,
        resolutions({
          units: { cl: { action: 'create', data: CL } },
          categories: { rum: { action: 'create', data: {} } },
        }),
      ),
    ).rejects.toMatchObject(refusal);
    expect(await rowCounts()).toEqual(before);
  });

  it('should compare the category of a bottle, and only the details a line gives', async () => {
    const bottle = (categoryName: string, detail: object) => ({
      ...rumBottleLine,
      sourceDetail: { categoryName, ...detail },
    });
    const mergedOf = async (lines: object[]) =>
      (await previewImport(recipe(lines))).categories.map(({ ref }) => ref.merged);

    expect(await mergedOf([bottle('RUM', {}), rum])).toEqual([
      { spellings: ['RUM', 'Rum'], differingFields: [] },
    ]);
    const translated = { categoryNameTranslations: { fr: 'Rhum' } };
    expect(await mergedOf([bottle('Rum', translated), line('RUM', {})])).toEqual([
      { spellings: ['Rum', 'RUM'], differingFields: ['nameTranslations'] },
    ]);
    expect(await mergedOf([bottle('Rum', translated), line('Rum', { type: 'LIQUEUR' })])).toEqual([
      undefined,
    ]);
  });

  it('should not report the category of a preferred bottle in another Unicode form', async () => {
    const file = recipe([
      {
        ...line('Cr\u00E8me', {}),
        preferredBottles: [{ name: 'Maison', categoryName: 'Cre\u0300me' }],
      },
    ]);

    expect((await previewImport(file)).categories.map(({ ref }) => ref.merged)).toEqual([
      undefined,
    ]);
  });
});

// Two spellings share one choice. Requests keyed by spelling used to keep the last one sent (C-88)
describe('several choices for a unit or a category that differ only by case', () => {
  const file = recipe([
    { sourceType: 'CATEGORY', sourceName: 'Rum', quantity: 1, unit: { abbreviation: 'CL' } },
    { sourceType: 'CATEGORY', sourceName: 'RUM', quantity: 2, unit: { abbreviation: 'Cl' } },
  ]);
  const units = { cl: { action: 'create', data: {} } };
  const categories = { rum: { action: 'create', data: {} } };
  const use = (existingId: number) => ({ action: 'use_existing', existingId });
  const create = (data: object) => ({ action: 'create', data });

  /** Two units and two categories the admin may pick, whose names are not in the file. */
  async function seedTargets() {
    const [ounce, dash] = [
      await seedUnit({ abbreviation: 'oz' }),
      await seedUnit({ abbreviation: 'dash' }),
    ];
    const [white, dark] = [
      await seedCategory({ name: 'White' }),
      await seedCategory({ name: 'Dark' }),
    ];
    return { units: [ounce.id, dash.id], categories: [white.id, dark.id] };
  }

  describe.each([
    { list: 'units', keys: ['CL', 'Cl'] },
    { list: 'units', keys: ['Cl', 'CL'] },
    { list: 'categories', keys: ['Rum', 'RUM'] },
    { list: 'categories', keys: ['RUM', 'Rum'] },
  ] as const)('$list sent as $keys', ({ list, keys }) => {
    const send = (first: object, second: object) =>
      confirmImport(
        file,
        resolutions({ units, categories, [list]: { [keys[0]]: first, [keys[1]]: second } }),
      );
    const divergent =
      list === 'units'
        ? [{ conversionFactorToMl: 10 }, { conversionFactorToMl: 100 }]
        : [{ type: 'SPIRIT' }, { type: 'LIQUEUR' }];

    it('should refuse different ones and write nothing', async () => {
      const [first, second] = (await seedTargets())[list];
      const before = await rowCounts();

      for (const [a, b] of [
        [use(first), use(second)],
        [create(divergent[0]), create(divergent[1])],
        [use(first), create({})],
        [create({}), { action: 'skip' }],
      ])
        await expect(send(a, b)).rejects.toMatchObject({
          status: 400,
          i18nKey: 'errors.importConflictingChoices',
          details: { names: keys.join(', ') },
        });
      expect(await rowCounts()).toEqual(before);
    });

    it('should accept the same one twice, whatever data an existing row ignores', async () => {
      const [first] = (await seedTargets())[list];
      const field = list === 'units' ? 'unitId' : 'categoryId';

      const mapped = await send(use(first), { ...use(first), data: divergent[1] });
      expect(mapped.ingredients.map((saved) => saved[field])).toEqual([first, first]);

      const created = await send(create(divergent[1]), create(divergent[1]));
      const row = created.ingredients[0];
      expect(created.ingredients.map((saved) => saved[field])).toEqual([row[field], row[field]]);
      expect(list === 'units' ? row.unit : row.category).toMatchObject(divergent[1]);
    });
  });

  it('should still read any case of the key for a unit the file writes in one way', async () => {
    const [ounce, dash] = (await seedTargets()).units;
    const single = recipe([
      { sourceType: 'CATEGORY', sourceName: 'Rum', quantity: 1, unit: { abbreviation: 'CL' } },
    ]);

    const saved = await confirmImport(
      single,
      resolutions({ units: { CL: use(ounce), cl: use(dash) }, categories }),
    );
    expect(saved.ingredients[0].unitId).toBe(dash);
  });
});
