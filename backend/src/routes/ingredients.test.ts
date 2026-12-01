import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedIngredient,
  seedUnit,
  seedCocktailUsing,
} from '../test/helpers';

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

describe('GET /api/ingredients', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/ingredients');
    expect(res.status).toBe(401);
  });

  it('should return all ingredients sorted by name', async () => {
    await seedIngredient({ name: 'Sugar' });
    await seedIngredient({ name: 'Lime' });

    const res = await request.get('/api/ingredients').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].name).toBe('Lime');
    expect(res.body[1].name).toBe('Sugar');
  });

  it('should list the cocktails that use each ingredient, each once and sorted by name', async () => {
    const unit = await seedUnit();
    const mint = await seedIngredient({ name: 'Mint' });
    const sugar = await seedIngredient({ name: 'Sugar' });
    const mojito = await seedCocktailUsing('Mojito', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);
    const julep = await seedCocktailUsing('Julep', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);

    const res = await request.get('/api/ingredients').set(authHeader());

    expect(res.status).toBe(200);
    const cocktailsOf = (id: number) =>
      res.body.find((ingredient: { id: number }) => ingredient.id === id).cocktails;
    expect(cocktailsOf(mint.id)).toEqual([
      { id: julep.id, name: 'Julep' },
      { id: mojito.id, name: 'Mojito' },
    ]);
    expect(cocktailsOf(sugar.id)).toEqual([]);
  });
});

describe('GET /api/ingredients/availability-impact', () => {
  async function seedBar() {
    const unit = await seedUnit();
    const lime = await seedIngredient({ name: 'Lime' });
    const mint = await seedIngredient({ name: 'Mint' });
    const cherry = await seedIngredient({ name: 'Cherry', isAvailable: false });
    const mojito = await seedCocktailUsing('Mojito', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);
    const gimlet = await seedCocktailUsing('Gimlet', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
    ]);
    const manhattan = await seedCocktailUsing('Manhattan', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: cherry.id },
    ]);
    return { lime, mint, cherry, mojito, gimlet, manhattan };
  }

  it('should count the ingredients to switch and the cocktails that become unavailable', async () => {
    const { lime, mint, mojito, gimlet } = await seedBar();

    const res = await request
      .get('/api/ingredients/availability-impact?available=false')
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ingredientIds: [lime.id, mint.id],
      cocktails: [
        { id: gimlet.id, name: 'Gimlet' },
        { id: mojito.id, name: 'Mojito' },
      ],
    });
    // Nothing is written
    expect(await prisma.ingredient.count({ where: { isAvailable: true } })).toBe(2);
  });

  it('should limit the preview to the given ingredients', async () => {
    const { mint, mojito } = await seedBar();

    const res = await request
      .get(`/api/ingredients/availability-impact?available=false&ids=${mint.id}`)
      .set(authHeader());

    expect(res.body).toEqual({
      ingredientIds: [mint.id],
      cocktails: [{ id: mojito.id, name: 'Mojito' }],
    });
  });

  it('should name the cocktails that become available again', async () => {
    const { cherry, manhattan } = await seedBar();

    const res = await request
      .get('/api/ingredients/availability-impact?available=true')
      .set(authHeader());

    expect(res.body).toEqual({
      ingredientIds: [cherry.id],
      cocktails: [{ id: manhattan.id, name: 'Manhattan' }],
    });
  });

  it('should leave out the cocktails whose own switch is off', async () => {
    const { gimlet, mojito } = await seedBar();
    await prisma.cocktail.update({ where: { id: gimlet.id }, data: { isAvailable: false } });

    const res = await request
      .get('/api/ingredients/availability-impact?available=false')
      .set(authHeader());

    expect(res.body.cocktails).toEqual([{ id: mojito.id, name: 'Mojito' }]);
  });

  it('should return 400 for a state or ids it cannot read', async () => {
    const noState = await request.get('/api/ingredients/availability-impact').set(authHeader());
    const badIds = await request
      .get('/api/ingredients/availability-impact?available=false&ids=1,x')
      .set(authHeader());

    expect(noState.status).toBe(400);
    expect(badIds.status).toBe(400);
  });
});

describe('GET /api/ingredients/:id', () => {
  it('should return 404 for non-existent ingredient', async () => {
    const res = await request.get('/api/ingredients/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return ingredient', async () => {
    const ing = await seedIngredient({ name: 'Mint' });
    const res = await request.get(`/api/ingredients/${ing.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Mint');
  });
});

describe('POST /api/ingredients', () => {
  it('should return 400 if name is missing', async () => {
    const res = await request.post('/api/ingredients').set(authHeader()).send({});
    expect(res.status).toBe(400);
  });

  it('should create ingredient', async () => {
    const res = await request
      .post('/api/ingredients')
      .set(authHeader())
      .send({ name: 'Basil', icon: '🌿' });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Basil');
    expect(res.body.icon).toBe('🌿');
    expect(res.body.isAvailable).toBe(true);
  });

  it('should return 409 for duplicate name', async () => {
    await seedIngredient({ name: 'Lime' });
    const res = await request.post('/api/ingredients').set(authHeader()).send({ name: 'Lime' });
    expect(res.status).toBe(409);
  });
});

describe('PUT /api/ingredients/:id', () => {
  it('should return 404 for non-existent ingredient', async () => {
    const res = await request.put('/api/ingredients/9999').set(authHeader()).send({ name: 'New' });
    expect(res.status).toBe(404);
  });

  it('should update ingredient name', async () => {
    const ing = await seedIngredient({ name: 'Old' });
    const res = await request
      .put(`/api/ingredients/${ing.id}`)
      .set(authHeader())
      .send({ name: 'New' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('New');
  });

  it('should update isAvailable', async () => {
    const ing = await seedIngredient({ isAvailable: true });
    const res = await request
      .put(`/api/ingredients/${ing.id}`)
      .set(authHeader())
      .send({ isAvailable: false });
    expect(res.status).toBe(200);
    expect(res.body.isAvailable).toBe(false);
  });

  it('should return 409 for duplicate name on update', async () => {
    await seedIngredient({ name: 'Lime' });
    const ing = await seedIngredient({ name: 'Lemon' });
    const res = await request
      .put(`/api/ingredients/${ing.id}`)
      .set(authHeader())
      .send({ name: 'Lime' });
    expect(res.status).toBe(409);
  });
});

describe('POST /api/ingredients/bulk-availability', () => {
  it('should return 400 if available is not boolean', async () => {
    const res = await request
      .post('/api/ingredients/bulk-availability')
      .set(authHeader())
      .send({ available: 'yes' });
    expect(res.status).toBe(400);
  });

  it('should set all ingredients to available', async () => {
    await seedIngredient({ name: 'A', isAvailable: false });
    await seedIngredient({ name: 'B', isAvailable: false });

    const res = await request
      .post('/api/ingredients/bulk-availability')
      .set(authHeader())
      .send({ available: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Availability of every ingredient updated',
      updated: 2,
      ids: [expect.any(Number), expect.any(Number)],
    });

    const ings = await prisma.ingredient.findMany();
    expect(ings.every((i) => i.isAvailable)).toBe(true);
  });

  it('should set all ingredients to unavailable', async () => {
    await seedIngredient({ name: 'A', isAvailable: true });
    const res = await request
      .post('/api/ingredients/bulk-availability')
      .set(authHeader())
      .send({ available: false });
    expect(res.status).toBe(200);

    const ings = await prisma.ingredient.findMany();
    expect(ings.every((i) => !i.isAvailable)).toBe(true);
  });

  it('should return only the ingredients it changed, so that switching them back undoes it', async () => {
    const lime = await seedIngredient({ name: 'Lime' });
    const mint = await seedIngredient({ name: 'Mint' });
    const cherry = await seedIngredient({ name: 'Cherry', isAvailable: false });

    const res = await request
      .post('/api/ingredients/bulk-availability')
      .set(authHeader())
      .send({ available: false });
    expect(res.body.ids).toEqual([lime.id, mint.id]);

    const undo = await request
      .post('/api/ingredients/bulk-availability')
      .set(authHeader())
      .send({ available: true, ids: res.body.ids });

    expect(undo.body.updated).toBe(2);
    const stored = await prisma.ingredient.findMany({ orderBy: { id: 'asc' } });
    expect(stored.map(({ id, isAvailable }) => ({ id, isAvailable }))).toEqual([
      { id: lime.id, isAvailable: true },
      { id: mint.id, isAvailable: true },
      { id: cherry.id, isAvailable: false },
    ]);
  });
});

describe('DELETE /api/ingredients/:id', () => {
  it('should return 404 for non-existent ingredient', async () => {
    const res = await request.delete('/api/ingredients/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should delete an ingredient', async () => {
    const ing = await seedIngredient({ name: 'Basil' });
    const res = await request.delete(`/api/ingredients/${ing.id}`).set(authHeader());
    expect(res.status).toBe(200);
  });

  it('should refuse with 409 and the cocktails while a recipe uses the ingredient', async () => {
    const unit = await seedUnit();
    const mint = await seedIngredient({ name: 'Mint' });
    const cocktail = await seedCocktailUsing('Mojito', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);

    const res = await request.delete(`/api/ingredients/${mint.id}`).set(authHeader());

    expect(res.status).toBe(409);
    expect(res.body.details).toEqual({
      cocktails: [{ id: cocktail.id, name: 'Mojito', removedLines: 1 }],
      bottles: [],
      menus: [],
    });
    expect(await prisma.ingredient.findUnique({ where: { id: mint.id } })).not.toBeNull();
  });

  it('should force the deletion with the recipe lines that use the ingredient', async () => {
    const unit = await seedUnit();
    const mint = await seedIngredient({ name: 'Mint' });
    const sugar = await seedIngredient({ name: 'Sugar' });
    await seedCocktailUsing('Mojito', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
      { sourceType: 'INGREDIENT', ingredientId: sugar.id },
    ]);

    const res = await request.delete(`/api/ingredients/${mint.id}?force=true`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.impact.cocktails).toHaveLength(1);
    expect(await prisma.ingredient.findUnique({ where: { id: mint.id } })).toBeNull();
    expect(await prisma.cocktailIngredient.findMany({ select: { ingredientId: true } })).toEqual([
      { ingredientId: sugar.id },
    ]);
  });

  it('should delete nothing when the forced deletion fails midway', async () => {
    const unit = await seedUnit();
    const mint = await seedIngredient({ name: 'Mint' });
    await seedCocktailUsing('Mojito', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);
    // Fails the last statement of the transaction, after the recipe lines are deleted
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_ingredient_delete BEFORE DELETE ON Ingredient BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`,
    );
    try {
      const res = await request.delete(`/api/ingredients/${mint.id}?force=true`).set(authHeader());
      expect(res.status).toBeGreaterThanOrEqual(400);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_ingredient_delete');
    }
    expect(await prisma.ingredient.count()).toBe(1);
    expect(await prisma.cocktailIngredient.count()).toBe(1);
  });
});

// 'Cr\u00E8me' and its decomposed form look the same: a new name is stored composed (C-65)
const COMPOSED = 'Cr\u00E8me';
const DECOMPOSED = 'Cre\u0300me';

describe('Ingredient names in another Unicode form', () => {
  it('should store a new name and its translations composed', async () => {
    const res = await request
      .post('/api/ingredients')
      .set(authHeader())
      .send({ name: DECOMPOSED, nameTranslations: { fr: DECOMPOSED, en: 'Cream' } });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe(COMPOSED);
    expect(res.body.nameTranslations).toEqual({ fr: COMPOSED, en: 'Cream' });
  });

  it('should return 409 for a decomposed name next to the composed one', async () => {
    await seedIngredient({ name: COMPOSED });
    const res = await request.post('/api/ingredients').set(authHeader()).send({ name: DECOMPOSED });
    expect(res.status).toBe(409);
    expect(await prisma.ingredient.count()).toBe(1);
  });

  it('should compose a name the admin changes', async () => {
    const ing = await seedIngredient({ name: 'Cream' });
    const res = await request
      .put(`/api/ingredients/${ing.id}`)
      .set(authHeader())
      .send({ name: DECOMPOSED });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe(COMPOSED);
  });

  it('should keep a stored decomposed name and translation sent back as they are', async () => {
    const ing = await seedIngredient({
      name: DECOMPOSED,
      nameTranslations: JSON.stringify({ fr: DECOMPOSED }),
    });
    const res = await request
      .put(`/api/ingredients/${ing.id}`)
      .set(authHeader())
      .send({ name: DECOMPOSED, isAvailable: false, nameTranslations: { fr: DECOMPOSED } });
    expect(res.status).toBe(200);
    expect(await prisma.ingredient.findUniqueOrThrow({ where: { id: ing.id } })).toMatchObject({
      name: DECOMPOSED,
      isAvailable: false,
      nameTranslations: JSON.stringify({ fr: DECOMPOSED }),
    });
  });
});
