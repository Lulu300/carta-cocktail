import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  seedApiToken,
  prisma,
  seedCategory,
  seedUnit,
  seedBottle,
  seedIngredient,
  seedCocktailUsing,
  seedMenu,
  addCocktailToMenu,
  type RecipeLineSource,
} from '../test/helpers';
import type { IngredientAvailability } from '../services/availabilityService';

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

describe('POST /api/availability/evening', () => {
  const path = '/api/availability/evening';
  const simulate = (...recipes: { cocktailId: number; glasses: number }[]) =>
    request.post(path).set(authHeader()).send({ recipes });

  it('requires the admin session, including for a token with write access', async () => {
    expect((await request.post(path).send({})).status).toBe(401);
    for (const scope of ['READ_ONLY', 'READ_WRITE'] as const) {
      const token = await seedApiToken({ scope, name: scope });
      expect((await request.post(path).set(token.header).send({})).status).toBe(403);
    }
  });

  it.each([
    { recipes: [] },
    { recipes: [{ cocktailId: 0, glasses: 1 }] },
    { recipes: [{ cocktailId: '1', glasses: 1 }] },
    { recipes: [{ cocktailId: 2147483648, glasses: 1 }] },
    ...[0, -1, 1.5, '2', null, 1000].map((glasses) => ({ recipes: [{ cocktailId: 1, glasses }] })),
  ])('rejects invalid input %j', async (input) => {
    const res = await request.post(path).set(authHeader()).send(input);
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toMatch(/^body\.recipes/);
  });

  it.each([
    ['en', 'Select each cocktail only once', 'A selected cocktail no longer exists'],
    ['fr', 'Sélectionnez chaque cocktail une seule fois', 'Un cocktail sélectionné n’existe plus'],
  ])(
    'rejects repeated or missing recipes in %s without returning partial results',
    async (language, duplicate, missing) => {
      const recipe = await seedCocktailUsing('Sour', (await seedUnit()).id, []);
      const order = { cocktailId: recipe.id, glasses: 1 };
      const repeated = await simulate(order, order).set('Accept-Language', language);
      expect(repeated.status).toBe(400);
      expect(repeated.body.error).toContain(duplicate);
      const absent = await simulate(order, { cocktailId: recipe.id + 1, glasses: 1 }).set(
        'Accept-Language',
        language,
      );
      expect(absent.status).toBe(404);
      expect(absent.body.error).toContain(missing);
    },
  );

  it('rejects a plan over the JSON parser limit without simulating a partial selection', async () => {
    const recipes = Array.from({ length: 4000 }, (_, index) => ({
      cocktailId: index + 1,
      glasses: 1,
    }));
    const response = await simulate(...recipes).set('Accept-Language', 'fr');
    expect(response.status).toBe(413);
    expect(response.body.error).toContain('Le fichier ou la requête est trop volumineux');
    expect(response.body).not.toHaveProperty('volumes');
  });

  it('combines 200 and 120 ml on one bottle without changing the stock between simulations', async () => {
    const unit = await seedUnit();
    const bottle = await seedBottle({ capacityMl: 600, remainingPercent: 50 });
    const source = { sourceType: 'BOTTLE' as const, bottleId: bottle.id };
    const a = await seedCocktailUsing('A', unit.id, [
      { ...source, quantity: 2 },
      { ...source, quantity: 3 },
    ]);
    const b = await seedCocktailUsing('B', unit.id, [{ ...source, quantity: 4 }]);
    const first = { cocktailId: a.id, glasses: 4 };
    const second = { cocktailId: b.id, glasses: 3 };
    for (const order of [first, second]) {
      expect((await simulate(order)).body.feasible).toBe(true);
      expect(await prisma.bottle.findMany()).toEqual([bottle]);
    }
    const combined = await simulate(first, second);
    expect(combined.status).toBe(200);
    expect(combined.body).toMatchObject({
      feasible: false,
      volumes: [{ sourceId: bottle.id, requiredMl: 320, availableMl: 300, missingMl: 20 }],
      checks: [],
    });
    expect(await prisma.bottle.findMany()).toEqual([bottle]);
  });

  it.each([
    [50, 0, 0, 10],
    [60, 0, 0, 0],
    [30, 30, 0, 0],
    [20, 700, 10, 0],
  ])(
    'checks 30 ml named and 30 ml generic against %i + %i ml',
    async (named, other, directGap, totalGap) => {
      const unit = await seedUnit();
      const bottle = await seedBottle({ capacityMl: named });
      const categoryId = bottle.categoryId;
      if (other) await seedBottle({ categoryId, name: 'Other', capacityMl: other });
      const a = await seedCocktailUsing('A', unit.id, [
        { sourceType: 'BOTTLE', bottleId: bottle.id, quantity: 3 },
      ]);
      const generic = {
        sourceType: 'CATEGORY' as const,
        categoryId,
        preferredBottleIds: [bottle.id],
      };
      const b = await seedCocktailUsing('B', unit.id, [generic, { ...generic, quantity: 2 }]);
      const before = await prisma.bottle.findMany();
      const res = await simulate(
        { cocktailId: a.id, glasses: 1 },
        { cocktailId: b.id, glasses: 1 },
      );
      expect(res.body).toMatchObject({
        feasible: !directGap && !totalGap,
        volumes: [
          { sourceType: 'BOTTLE', requiredMl: 30, availableMl: named, missingMl: directGap },
          {
            sourceType: 'CATEGORY',
            requiredMl: 60,
            availableMl: named + other,
            missingMl: totalGap,
          },
        ],
        checks: [],
      });
      expect(await prisma.bottle.findMany()).toEqual(before);
    },
  );

  it('pools generic requests across recipes even when their preferred bottle is empty', async () => {
    const unit = await seedUnit();
    const preferred = await seedBottle({ remainingPercent: 0 });
    const categoryId = preferred.categoryId;
    await seedBottle({ categoryId, name: 'Other', capacityMl: 300 });
    const generic = {
      sourceType: 'CATEGORY' as const,
      categoryId,
      preferredBottleIds: [preferred.id],
    };
    const first = await seedCocktailUsing('A', unit.id, [{ ...generic, quantity: 5 }]);
    const second = await seedCocktailUsing('B', unit.id, [{ ...generic, quantity: 4 }]);
    const result = await simulate(
      { cocktailId: first.id, glasses: 4 },
      { cocktailId: second.id, glasses: 3 },
    );
    expect(result.body).toMatchObject({
      feasible: false,
      volumes: [{ sourceType: 'CATEGORY', requiredMl: 320, availableMl: 300, missingMl: 20 }],
      checks: [],
    });
  });

  it('returns unit translations and the exact bottle on unmeasured lines', async () => {
    const unit = await seedUnit({
      name: 'Feuille',
      abbreviation: 'feuille',
      abbreviationTranslations: '{"en":"leaf","fr":"feuille"}',
      conversionFactorToMl: null,
    });
    const mint = await seedIngredient({ name: 'Mint' });
    const bottle = await seedBottle();
    const recipe = await seedCocktailUsing('Sour', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
      { sourceType: 'BOTTLE', bottleId: bottle.id },
    ]);
    const result = await simulate({ cocktailId: recipe.id, glasses: 1 });
    expect(result.body.checks).toMatchObject([
      {
        unit: 'feuille',
        abbreviationTranslations: { en: 'leaf', fr: 'feuille' },
        reason: 'ingredient',
      },
      { unit: 'feuille', bottleId: bottle.id, reason: 'unmeasured' },
    ]);
  });

  it('lists unquantified, orphan and empty recipes even with enough measured stock', async () => {
    const cl = await seedUnit();
    const piece = await seedUnit({ name: 'Piece', abbreviation: 'pc', conversionFactorToMl: null });
    const bottle = await seedBottle();
    const lime = await seedIngredient({ name: 'Lime' });
    const a = await seedCocktailUsing('A', cl.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
    ]);
    const b = await seedCocktailUsing('B', piece.id, [
      { sourceType: 'CATEGORY', categoryId: bottle.categoryId, quantity: 0.5 },
      { sourceType: 'BOTTLE' },
    ]);
    const c = await seedCocktailUsing('C', cl.id, []);
    const res = await simulate(
      { cocktailId: a.id, glasses: 2 },
      { cocktailId: b.id, glasses: 3 },
      { cocktailId: c.id, glasses: 999 },
    );
    expect(res.body).toMatchObject({
      feasible: false,
      volumes: [{ requiredMl: 20, missingMl: 0 }],
      checks: [
        { cocktailId: a.id, reason: 'ingredient', quantity: 2, unit: 'cl', name: 'Lime' },
        { cocktailId: b.id, reason: 'unmeasured', quantity: 1.5, unit: 'pc' },
        { cocktailId: b.id, reason: 'unknownSource', quantity: 3, unit: 'pc' },
        { cocktailId: c.id, reason: 'emptyRecipe' },
      ],
    });
    expect(await prisma.ingredient.findMany()).toEqual([lime]);
    expect(await prisma.bottle.findMany()).toEqual([bottle]);
  });
});

describe('GET /api/availability/cocktails/:id', () => {
  it('should return 404 for non-existent cocktail', async () => {
    const res = await request.get('/api/availability/cocktails/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('makes a cocktail with no ingredients unavailable (U18)', async () => {
    const cocktail = await prisma.cocktail.create({ data: { name: 'Empty' } });
    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      isAvailable: false,
      maxServings: 0,
      ingredients: [],
      availableToGuests: false,
    });
  });

  it('reports a cocktail switched off by the admin as not available to guests (U17)', async () => {
    const unit = await seedUnit();
    const lime = await seedIngredient({ name: 'Lime' });
    const cocktail = await seedCocktailUsing('Daiquiri', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
    ]);
    await prisma.cocktail.update({ where: { id: cocktail.id }, data: { isAvailable: false } });

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.body).toMatchObject({
      isAvailable: true,
      offered: false,
      availableToGuests: false,
    });
  });

  it('says why a line is missing and which source it names (U20)', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const soda = await seedCategory({ name: 'Soda water' });
    await seedBottle({ categoryId: soda.id, name: 'Perrier', remainingPercent: 0 });
    const maraschino = await seedCategory({ name: 'Maraschino' });
    const cocktail = await seedCocktailUsing('Last Word', unit.id, [
      { sourceType: 'CATEGORY', categoryId: soda.id },
      { sourceType: 'CATEGORY', categoryId: maraschino.id },
    ]);

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.body.ingredients).toMatchObject([
      { sourceId: soda.id, missingReason: 'emptyBottles', emptyBottleNames: ['Perrier'] },
      { sourceId: maraschino.id, missingReason: 'noBottle', emptyBottleNames: [] },
    ]);
  });

  it('should calculate availability for BOTTLE source', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id, capacityMl: 700, remainingPercent: 100 });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Bottle Test' } });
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

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.isAvailable).toBe(true);
    // 700ml / 40ml = 17 servings
    expect(res.body.maxServings).toBe(17);
  });

  it('should calculate availability for CATEGORY source', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory();
    await seedBottle({ name: 'B1', categoryId: cat.id, capacityMl: 700, remainingPercent: 100 });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Category Test' } });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'CATEGORY',
        categoryId: cat.id,
        unitId: unit.id,
        quantity: 4,
        position: 0,
      },
    });

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.isAvailable).toBe(true);
    expect(res.body.maxServings).toBe(17);
  });

  it('should calculate availability for INGREDIENT source', async () => {
    const unit = await seedUnit();
    const ing = await seedIngredient({ name: 'Lime', isAvailable: true });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Ingredient Test' } });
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

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.isAvailable).toBe(true);
    // Ingredient availability is unlimited when available
    expect(res.body.maxServings).toBe(999);
  });

  it('should report unavailable when ingredient is marked unavailable', async () => {
    const unit = await seedUnit();
    const ing = await seedIngredient({ name: 'Mint', isAvailable: false });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Unavailable Test' } });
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

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.isAvailable).toBe(false);
    expect(res.body.maxServings).toBe(0);
    expect(res.body.ingredients[0]).toMatchObject({
      name: 'Mint',
      isAvailable: false,
      orphan: false,
    });
  });

  it('should report low stock warnings for <= 3 servings', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory();
    // Only 90ml remaining = 2 servings of 4cl
    const bottle = await seedBottle({ categoryId: cat.id, capacityMl: 700, remainingPercent: 13 });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Low Stock' } });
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

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.isAvailable).toBe(true);
    expect(res.body.lowStock).toEqual([
      {
        sourceType: 'BOTTLE',
        sourceId: bottle.id,
        name: bottle.name,
        nameTranslations: null,
        servings: 2,
      },
    ]);
  });

  it('should convert a cup with the factor of its unit (250 ml)', async () => {
    const cup = await seedUnit({ name: 'Tasse', abbreviation: 'tasse', conversionFactorToMl: 250 });
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id, capacityMl: 700, remainingPercent: 100 });
    const cocktail = await seedCocktailUsing('Cup Test', cup.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
    ]);

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    // 700 ml / 250 ml = 2 servings
    expect(res.body.maxServings).toBe(2);
    expect(res.body.ingredients[0]).toMatchObject({ unit: 'tasse', availableCount: 2 });
  });

  it('should use min servings across multiple ingredients', async () => {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const cat = await seedCategory();
    // Bottle 1: 700ml / 40ml = 17 servings
    const bottle1 = await seedBottle({
      name: 'Full',
      categoryId: cat.id,
      capacityMl: 700,
      remainingPercent: 100,
    });
    // Bottle 2: 140ml / 40ml = 3 servings (limiting factor)
    const bottle2 = await seedBottle({
      name: 'Low',
      categoryId: cat.id,
      capacityMl: 700,
      remainingPercent: 20,
    });

    const cocktail = await prisma.cocktail.create({ data: { name: 'Multi Ing' } });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'BOTTLE',
        bottleId: bottle1.id,
        unitId: unit.id,
        quantity: 4,
        position: 0,
      },
    });
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'BOTTLE',
        bottleId: bottle2.id,
        unitId: unit.id,
        quantity: 4,
        position: 1,
      },
    });

    const res = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    // maxServings = min(17, 3) = 3
    expect(res.body.maxServings).toBe(3);
  });
});

describe('GET /api/availability/cocktails', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/availability/cocktails');
    expect(res.status).toBe(401);
  });

  it('should return availability for all cocktails', async () => {
    const c1 = await prisma.cocktail.create({ data: { name: 'C1' } });
    const c2 = await prisma.cocktail.create({ data: { name: 'C2' } });

    const res = await request.get('/api/availability/cocktails').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body[c1.id]).toBeDefined();
    expect(res.body[c2.id]).toBeDefined();
    expect(res.body[c1.id]).toMatchObject({ cocktailId: c1.id, isAvailable: false });
  });
});

const MENU_SLUG = 'stock-rules';

/** A cocktail on a published menu, with one recipe line per source. */
async function publish(unitId: number, sources: RecipeLineSource[]) {
  const cocktail = await seedCocktailUsing('Published', unitId, sources);
  const menu = await seedMenu({ slug: MENU_SLUG, isPublic: true });
  await addCocktailToMenu(menu.id, cocktail.id);
  return cocktail.id;
}

/** What the admin reads: the same from the cocktail and from the whole list. */
async function adminAvailability(cocktailId: number) {
  const one = await request.get(`/api/availability/cocktails/${cocktailId}`).set(authHeader());
  const all = await request.get('/api/availability/cocktails').set(authHeader());
  expect([one.status, all.status]).toEqual([200, 200]);
  expect(all.body[cocktailId]).toEqual(one.body);
  return one.body;
}

/** Guests, and the admin's preview of the public pages, get `available` and no stock figure. */
async function expectPublicAvailability(cocktailId: number, available: boolean) {
  for (const headers of [{}, authHeader()]) {
    const menu = await request.get(`/api/public/menus/${MENU_SLUG}`).set(headers);
    const page = await request.get(`/api/public/cocktails/${cocktailId}`).set(headers);
    expect([menu.status, page.status]).toEqual([200, 200]);
    expect(menu.body.cocktails[0].cocktail.available).toBe(available);
    expect(page.body.available).toBe(available);
    for (const { body } of [menu, page]) {
      expect(JSON.stringify(body)).not.toMatch(/servings|availableCount|lowStock|remaining/i);
    }
  }
}

describe('very large servings and unmeasured stock (C-78)', () => {
  /** A published cocktail that takes one unit of a new bottle in each glass. */
  async function seedSmallDose(capacityMl: number, conversionFactorToMl: number | null) {
    const unit = await seedUnit({ abbreviation: 'dose', conversionFactorToMl });
    const category = await seedCategory({ name: 'Bitters' });
    const bottle = await seedBottle({ categoryId: category.id, capacityMl });
    return publish(unit.id, [{ sourceType: 'BOTTLE', bottleId: bottle.id }]);
  }

  it.each([
    [998, 998, 1],
    [999, 999, 1],
    [1166, 700, 0.6],
  ])('should answer %i measured servings as a number', async (servings, capacityMl, doseMl) => {
    const cocktailId = await seedSmallDose(capacityMl, doseMl);

    expect(await adminAvailability(cocktailId)).toMatchObject({
      isAvailable: true,
      maxServings: servings,
      unlimitedServings: false,
      ingredients: [{ availableCount: servings }],
    });
    await expectPublicAvailability(cocktailId, true);
  });

  it('should flag an unmeasured free ingredient, and keep 999 for the older clients', async () => {
    const unit = await seedUnit();
    const lime = await seedIngredient({ name: 'Lime' });
    const cocktailId = await publish(unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
    ]);

    expect(await adminAvailability(cocktailId)).toMatchObject({
      isAvailable: true,
      maxServings: 999,
      unlimitedServings: true,
      ingredients: [{ availableCount: null }],
    });
    await expectPublicAvailability(cocktailId, true);
  });

  it('should flag a bottle whose unit has no volume', async () => {
    const cocktailId = await seedSmallDose(700, null);

    expect(await adminAvailability(cocktailId)).toMatchObject({
      maxServings: 999,
      unlimitedServings: true,
    });
  });

  it('should keep an unavailable unmeasured cocktail at 0, not unlimited', async () => {
    const unit = await seedUnit();
    const mint = await seedIngredient({ name: 'Mint', isAvailable: false });
    const cocktailId = await publish(unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);

    expect(await adminAvailability(cocktailId)).toMatchObject({
      isAvailable: false,
      maxServings: 0,
      unlimitedServings: false,
    });
    await expectPublicAvailability(cocktailId, false);
  });
});

describe('a bottle named next to its category (C-77)', () => {
  /** 30 ml of the named rum and 30 ml of any rum, with `otherMl` at 0 when there is no other. */
  async function seedRumPunch(namedMl: number, otherMl: number) {
    const unit = await seedUnit({ abbreviation: 'ml', conversionFactorToMl: 1 });
    const rums = await seedCategory({ name: 'Rum' });
    const named = await seedBottle({ name: 'Named', categoryId: rums.id, capacityMl: namedMl });
    if (otherMl > 0) {
      await seedBottle({ name: 'Other', categoryId: rums.id, capacityMl: otherMl });
    }
    return publish(unit.id, [
      { sourceType: 'BOTTLE', bottleId: named.id, quantity: 30 },
      { sourceType: 'CATEGORY', categoryId: rums.id, quantity: 30 },
    ]);
  }

  it.each([
    { namedMl: 50, otherMl: 0, servings: 0, missing: ['Rum'] },
    { namedMl: 60, otherMl: 0, servings: 1, missing: [] },
    { namedMl: 120, otherMl: 0, servings: 2, missing: [] },
    { namedMl: 30, otherMl: 30, servings: 1, missing: [] },
    { namedMl: 20, otherMl: 700, servings: 0, missing: ['Named'] },
    { namedMl: 20, otherMl: 35, servings: 0, missing: ['Named', 'Rum'] },
  ])(
    'should allow $servings servings to the admin and guests with $namedMl ml named and $otherMl ml in another',
    async ({ namedMl, otherMl, servings, missing }) => {
      const cocktailId = await seedRumPunch(namedMl, otherMl);

      const availability = await adminAvailability(cocktailId);
      expect(availability).toMatchObject({
        isAvailable: servings > 0,
        availableToGuests: servings > 0,
        maxServings: servings,
        unlimitedServings: false,
      });
      const missingLines = (availability.ingredients as IngredientAvailability[]).filter(
        (line) => !line.isAvailable,
      );
      expect(missingLines.map(({ name, missingReason }) => [name, missingReason])).toEqual(
        missing.map((name) => [name, 'notEnough']),
      );
      await expectPublicAvailability(cocktailId, servings > 0);
    },
  );
});
