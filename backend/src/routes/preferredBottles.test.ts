import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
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
  seedMenu,
  seedUnit,
  recipeVersion,
} from '../test/helpers';

// Preferred bottles of a recipe line once their bottle has moved to another category (C-75).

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

const MENU_SLUG = 'evening';

/** Two categories, a bottle of rum, and the unit of the recipes: 4 cl make one serving. */
async function seedStock() {
  const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
  const rum = await seedCategory({ name: 'Rum' });
  const whisky = await seedCategory({ name: 'Whisky' });
  const havana = await seedBottle({ name: 'Havana', categoryId: rum.id });
  return { unit, rum, whisky, havana };
}

/** A cocktail of one line of rum preferring the given bottles, on a public menu. */
async function seedDaiquiri(unitId: number, categoryId: number, preferredBottleIds: number[]) {
  const cocktail = await seedCocktailUsing('Daiquiri', unitId, [
    { sourceType: 'CATEGORY', categoryId, preferredBottleIds, quantity: 4 },
  ]);
  const menu = await seedMenu({ slug: MENU_SLUG, isPublic: true });
  await prisma.menuCocktail.create({ data: { menuId: menu.id, cocktailId: cocktail.id } });
  return cocktail;
}

async function moveBottle(bottleId: number, categoryId: number) {
  const res = await request
    .put(`/api/bottles/${bottleId}`)
    .set(authHeader())
    .send({ categoryId })
    .expect(200);
  expect(res.body.categoryId).toBe(categoryId);
}

/** What the admin reads of the cocktail: the same from its detail and from the whole list. */
async function adminAvailability(cocktailId: number) {
  const detail = await request
    .get(`/api/availability/cocktails/${cocktailId}`)
    .set(authHeader())
    .expect(200);
  const list = await request.get('/api/availability/cocktails').set(authHeader()).expect(200);
  expect(list.body[cocktailId]).toEqual(detail.body);
  return detail.body;
}

/** What a guest reads: the same from the menu and from the cocktail page, preferences left out. */
async function guestAvailability(cocktailId: number): Promise<boolean> {
  const menu = await request.get(`/api/public/menus/${MENU_SLUG}`).expect(200);
  const page = await request.get(`/api/public/cocktails/${cocktailId}`).expect(200);
  for (const { body } of [menu, page]) {
    expect(JSON.stringify(body)).not.toMatch(/preferred|missingReason|Havana|Diplomatico/);
  }
  expect(menu.body.cocktails[0].cocktail.available).toBe(page.body.available);
  return page.body.available;
}

async function storedPreferences(cocktailId: number): Promise<number[]> {
  const rows = await prisma.cocktailPreferredBottle.findMany({
    where: { cocktailIngredient: { cocktailId } },
    orderBy: { bottleId: 'asc' },
  });
  return rows.map((row) => row.bottleId);
}

describe('PUT /api/bottles/:id moving a preferred bottle to another category', () => {
  it('should no longer satisfy the preference, and satisfy it again once back', async () => {
    const { unit, rum, whisky, havana } = await seedStock();
    const cocktail = await seedDaiquiri(unit.id, rum.id, [havana.id]);
    expect(await adminAvailability(cocktail.id)).toMatchObject({
      isAvailable: true,
      ingredients: [{ missingReason: null, preferredAvailable: true }],
    });

    await moveBottle(havana.id, whisky.id);

    expect(await adminAvailability(cocktail.id)).toMatchObject({
      isAvailable: false,
      maxServings: 0,
      ingredients: [{ missingReason: 'noBottle', preferredAvailable: false }],
    });
    expect(await guestAvailability(cocktail.id)).toBe(false);
    expect(await storedPreferences(cocktail.id)).toEqual([havana.id]);

    await moveBottle(havana.id, rum.id);

    expect(await adminAvailability(cocktail.id)).toMatchObject({
      isAvailable: true,
      ingredients: [{ missingReason: null, preferredAvailable: true }],
    });
    expect(await guestAvailability(cocktail.id)).toBe(true);
  });

  it('should keep the warning when another bottle of the category makes the cocktail', async () => {
    const { unit, rum, whisky, havana } = await seedStock();
    await seedBottle({ name: 'Diplomatico', categoryId: rum.id, capacityMl: 400 });
    const cocktail = await seedDaiquiri(unit.id, rum.id, [havana.id]);

    await moveBottle(havana.id, whisky.id);

    expect(await adminAvailability(cocktail.id)).toMatchObject({
      isAvailable: true,
      maxServings: 10,
      ingredients: [{ isAvailable: true, missingReason: null, preferredAvailable: false }],
    });
    expect(await guestAvailability(cocktail.id)).toBe(true);
  });

  it('should satisfy the preference while another preferred bottle stays in the category', async () => {
    const { unit, rum, whisky, havana } = await seedStock();
    const diplomatico = await seedBottle({ name: 'Diplomatico', categoryId: rum.id });
    const cocktail = await seedDaiquiri(unit.id, rum.id, [havana.id, diplomatico.id]);

    await moveBottle(havana.id, whisky.id);
    expect((await adminAvailability(cocktail.id)).ingredients[0].preferredAvailable).toBe(true);

    await prisma.bottle.update({ where: { id: diplomatico.id }, data: { remainingPercent: 0 } });
    expect((await adminAvailability(cocktail.id)).ingredients[0]).toMatchObject({
      missingReason: 'emptyBottles',
      preferredAvailable: false,
    });
    expect(await storedPreferences(cocktail.id)).toEqual([havana.id, diplomatico.id]);
  });
});

describe('A line whose category was deleted before v1.8.0', () => {
  it('should not satisfy its preference, and keep it when the recipe is saved', async () => {
    const { unit, havana } = await seedStock();
    const cocktail = await seedCocktailUsing('Daiquiri', unit.id, [
      { sourceType: 'CATEGORY', preferredBottleIds: [havana.id] },
    ]);
    const orphanLine = { orphan: true, missingReason: null, preferredAvailable: false };
    expect((await adminAvailability(cocktail.id)).ingredients).toMatchObject([orphanLine]);

    await request
      .put(`/api/cocktails/${cocktail.id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(cocktail.id),
        name: 'Hemingway',
        ingredients: [
          {
            sourceType: 'CATEGORY',
            categoryId: null,
            unitId: unit.id,
            quantity: 1,
            preferredBottleIds: [havana.id],
          },
        ],
      })
      .expect(200);

    expect(await storedPreferences(cocktail.id)).toEqual([havana.id]);
  });
});

describe('Saving a recipe whose preferred bottle is in another category', () => {
  const rumLine = (unitId: number, categoryId: number, preferredBottleIds: number[]) => ({
    sourceType: 'CATEGORY',
    categoryId,
    unitId,
    quantity: 4,
    preferredBottleIds,
  });
  const update = (cocktailId: number, body: object) =>
    request.put(`/api/cocktails/${cocktailId}`).set(authHeader()).send(body);

  it.each([
    [
      'en',
      'A preferred bottle does not belong to the category of its recipe line: remove this preference or choose a bottle from the category of the line',
    ],
    [
      'fr',
      'Une bouteille préférée n’appartient pas à la catégorie de sa ligne de recette : retirez cette préférence ou choisissez une bouteille de la catégorie de la ligne',
    ],
  ])('should refuse to create it and write nothing (%s)', async (language, message) => {
    const { unit, rum, whisky, havana } = await seedStock();
    const talisker = await seedBottle({ name: 'Talisker', categoryId: whisky.id });

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .set('Accept-Language', language)
      .send({
        name: 'Broken',
        ingredients: [
          rumLine(unit.id, rum.id, [havana.id]),
          rumLine(unit.id, rum.id, [havana.id, talisker.id]),
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe(message);
    expect(res.body.details).toEqual([{ line: 1, categoryId: rum.id, bottleId: talisker.id }]);
    expect(await prisma.cocktail.count()).toBe(0);
  });

  // The refusal shows over the open form: reloading the page would drop what was typed
  it.each(['en', 'fr'])('should not advise to reload the page (%s)', async (language) => {
    const { unit, rum, whisky } = await seedStock();
    const talisker = await seedBottle({ name: 'Talisker', categoryId: whisky.id });
    const cocktail = await seedDaiquiri(unit.id, rum.id, []);
    const recipe = { name: 'Broken', ingredients: [rumLine(unit.id, rum.id, [talisker.id])] };

    const created = await request
      .post('/api/cocktails')
      .set(authHeader())
      .set('Accept-Language', language)
      .send(recipe)
      .expect(400);
    const updated = await update(cocktail.id, {
      ...recipe,
      recipeVersion: await recipeVersion(cocktail.id),
    })
      .set('Accept-Language', language)
      .expect(400);

    for (const { body } of [created, updated]) {
      expect(body.error).not.toMatch(/reload|refresh|recharg|actualis/i);
      expect(body.details).toEqual([{ line: 0, categoryId: rum.id, bottleId: talisker.id }]);
    }
  });

  it('should refuse to add it to a recipe, and leave the recipe as it was', async () => {
    const { unit, rum, whisky, havana } = await seedStock();
    const talisker = await seedBottle({ name: 'Talisker', categoryId: whisky.id });
    const cocktail = await seedDaiquiri(unit.id, rum.id, [havana.id]);

    const res = await update(cocktail.id, {
      recipeVersion: await recipeVersion(cocktail.id),
      name: 'Renamed',
      ingredients: [rumLine(unit.id, rum.id, [havana.id, talisker.id])],
    });

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ line: 0, categoryId: rum.id, bottleId: talisker.id }]);
    expect(await prisma.cocktail.findUnique({ where: { id: cocktail.id } })).toMatchObject({
      name: 'Daiquiri',
    });
    expect(await storedPreferences(cocktail.id)).toEqual([havana.id]);
  });

  it('should keep a preference stored before the move through unrelated edits', async () => {
    const { unit, rum, whisky, havana } = await seedStock();
    const cocktail = await seedDaiquiri(unit.id, rum.id, [havana.id]);
    await moveBottle(havana.id, whisky.id);

    // The form sends the whole recipe back, whatever the admin edited
    await update(cocktail.id, {
      recipeVersion: await recipeVersion(cocktail.id),
      name: 'Hemingway',
      ingredients: [{ ...rumLine(unit.id, rum.id, [havana.id]), quantity: 5 }],
    }).expect(200);
    await update(cocktail.id, { notes: 'Shake hard' }).expect(200);

    expect(await storedPreferences(cocktail.id)).toEqual([havana.id]);
    expect((await adminAvailability(cocktail.id)).ingredients[0].preferredAvailable).toBe(false);
    await moveBottle(havana.id, rum.id);
    expect((await adminAvailability(cocktail.id)).ingredients[0].preferredAvailable).toBe(true);
  });

  it('should refuse to copy a stored preference to a second line', async () => {
    const { unit, rum, whisky, havana } = await seedStock();
    const cocktail = await seedDaiquiri(unit.id, rum.id, [havana.id]);
    await moveBottle(havana.id, whisky.id);

    const line = rumLine(unit.id, rum.id, [havana.id]);
    const res = await update(cocktail.id, {
      recipeVersion: await recipeVersion(cocktail.id),
      ingredients: [line, line],
    });

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ line: 1, categoryId: rum.id, bottleId: havana.id }]);
    expect(await storedPreferences(cocktail.id)).toEqual([havana.id]);
  });

  it('should let the admin drop the preference, but not take it back', async () => {
    const { unit, rum, whisky, havana } = await seedStock();
    const cocktail = await seedDaiquiri(unit.id, rum.id, [havana.id]);
    await moveBottle(havana.id, whisky.id);

    await update(cocktail.id, {
      recipeVersion: await recipeVersion(cocktail.id),
      ingredients: [rumLine(unit.id, rum.id, [])],
    }).expect(200);
    expect(await storedPreferences(cocktail.id)).toEqual([]);

    await update(cocktail.id, {
      recipeVersion: await recipeVersion(cocktail.id),
      ingredients: [rumLine(unit.id, rum.id, [havana.id])],
    }).expect(400);
  });
});
