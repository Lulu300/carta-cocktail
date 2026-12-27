import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedCategory,
  seedBottle,
  seedUnit,
  seedCocktailUsing,
  seedMenu,
  addBottleToMenu,
} from '../test/helpers';
import { sendTogether } from '../test/gate';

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

describe('GET /api/categories', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/categories');
    expect(res.status).toBe(401);
  });

  it('should return empty array when no categories', async () => {
    const res = await request.get('/api/categories').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('should return categories sorted by name with bottle counts', async () => {
    const catB = await seedCategory({ name: 'Bourbon', type: 'SPIRIT' });
    await seedCategory({ name: 'Absinthe', type: 'SPIRIT' });
    await seedBottle({ categoryId: catB.id });

    const res = await request.get('/api/categories').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].name).toBe('Absinthe');
    expect(res.body[1].name).toBe('Bourbon');
    expect(res.body[1]._count.bottles).toBe(1);
  });

  it('counts the bottles not empty apart from all the bottles', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    await seedCategory({ name: 'Gin' });
    await seedBottle({ categoryId: rum.id, remainingPercent: 0 });
    await seedBottle({ categoryId: rum.id, remainingPercent: 15 });
    await seedBottle({ categoryId: rum.id });

    const res = await request.get('/api/categories').set(authHeader());

    expect(res.status).toBe(200);
    expect(
      res.body.map((category: { name: string; usableBottleCount: number; _count: unknown }) => [
        category.name,
        category.usableBottleCount,
        category._count,
      ]),
    ).toEqual([
      ['Gin', 0, { bottles: 0 }],
      ['Rum', 2, { bottles: 3 }],
    ]);
  });

  it('should include categoryType metadata', async () => {
    await seedCategory({ name: 'Vodka', type: 'SPIRIT' });
    const res = await request.get('/api/categories').set(authHeader());
    expect(res.body[0].categoryType).toBeDefined();
    expect(res.body[0].categoryType.name).toBe('SPIRIT');
    expect(res.body[0].categoryType.color).toBe('blue');
  });

  it('should refuse, in the database, a category whose type does not exist', async () => {
    await expect(seedCategory({ name: 'Vodka', type: 'MISSING' })).rejects.toMatchObject({
      code: 'P2003',
    });
    expect(await prisma.category.count()).toBe(0);
  });
});

describe('GET /api/categories/:id', () => {
  it('should return 404 for non-existent category', async () => {
    const res = await request.get('/api/categories/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return category with bottles', async () => {
    const cat = await seedCategory({ name: 'Rum' });
    await seedBottle({ name: 'Havana Club', categoryId: cat.id });

    const res = await request.get(`/api/categories/${cat.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Rum');
    expect(res.body.bottles).toHaveLength(1);
    expect(res.body.bottles[0].name).toBe('Havana Club');
  });

  it('should include its type with parsed translations', async () => {
    await prisma.categoryType.update({
      where: { name: 'SPIRIT' },
      data: { nameTranslations: JSON.stringify({ fr: 'Alcool', en: 'Spirit' }) },
    });
    const cat = await seedCategory({ name: 'Rum', type: 'SPIRIT' });

    const res = await request.get(`/api/categories/${cat.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.categoryType).toEqual({
      name: 'SPIRIT',
      color: 'blue',
      nameTranslations: { fr: 'Alcool', en: 'Spirit' },
    });
  });
});

describe('POST /api/categories', () => {
  it('should return 400 if name is missing', async () => {
    const res = await request.post('/api/categories').set(authHeader()).send({ type: 'SPIRIT' });
    expect(res.status).toBe(400);
  });

  it('should return 400 if type is missing', async () => {
    const res = await request.post('/api/categories').set(authHeader()).send({ name: 'Test' });
    expect(res.status).toBe(400);
  });

  it('should create with default desiredStock=1 and minimumPercent=30', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Gin', type: 'SPIRIT' });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Gin');
    expect(res.body.desiredStock).toBe(1);
    expect(res.body.minimumPercent).toBe(30);
  });

  it('should keep a desiredStock of 0', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Occasional', type: 'SPIRIT', desiredStock: 0 });
    expect(res.status).toBe(201);
    const inDb = await prisma.category.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(inDb.desiredStock).toBe(0);
  });

  it.each([
    ['desiredStock', { desiredStock: -1 }],
    ['minimumPercent', { minimumPercent: 101 }],
    ['nameTranslations', { nameTranslations: { de: 'Rum' } }],
  ])('should return 400 for an invalid %s', async (field, invalid) => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: 'SPIRIT', ...invalid });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe(`body.${field}`);
    expect(await prisma.category.count()).toBe(0);
  });

  it('should create with custom minimumPercent', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: 'SPIRIT', minimumPercent: 50 });
    expect(res.status).toBe(201);
    expect(res.body.minimumPercent).toBe(50);
  });

  it('should auto-create CategoryType if it does not exist', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'OJ', type: 'JUICE' });
    expect(res.status).toBe(201);
    const ct = await prisma.categoryType.findUnique({ where: { name: 'JUICE' } });
    expect(ct).not.toBeNull();
  });

  it('should create an unknown CategoryType once, in gray', async () => {
    await request.post('/api/categories').set(authHeader()).send({ name: 'OJ', type: 'JUICE' });
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Apple juice', type: 'JUICE' });
    expect(res.status).toBe(201);
    expect(await prisma.categoryType.findMany({ where: { name: 'JUICE' } })).toEqual([
      { name: 'JUICE', nameTranslations: null, color: 'gray' },
    ]);
  });

  it('should store nameTranslations', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Whisky', type: 'SPIRIT', nameTranslations: { fr: 'Whisky' } });
    expect(res.status).toBe(201);
    expect(res.body.nameTranslations).toEqual({ fr: 'Whisky' });
  });

  // Data older than v1.9.0 can hold ' RUM ': picking it keeps it, as the edit does.
  it('should keep an existing type with surrounding spaces chosen as it is, and create no type', async () => {
    await prisma.categoryType.create({ data: { name: ' RUM ', color: 'gray' } });
    const typeCount = await prisma.categoryType.count();
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: ' RUM ' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe(' RUM ');
    expect(await prisma.category.findUniqueOrThrow({ where: { id: res.body.id } })).toMatchObject({
      type: ' RUM ',
    });
    expect(await prisma.categoryType.count()).toBe(typeCount);
  });

  it('should file the category under the type chosen when one has spaces around it and the other not', async () => {
    await prisma.categoryType.create({ data: { name: ' RUM ', color: 'gray' } });
    await prisma.categoryType.create({ data: { name: 'RUM', color: 'blue' } });
    const spaced = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Dark rum', type: ' RUM ' });
    const plain = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'White rum', type: 'RUM' });
    expect(spaced.body.type).toBe(' RUM ');
    expect(plain.body.type).toBe('RUM');
    expect(
      await prisma.categoryType.findMany({
        where: { name: { contains: 'RUM' } },
        orderBy: { name: 'asc' },
      }),
    ).toEqual([
      { name: ' RUM ', nameTranslations: null, color: 'gray' },
      { name: 'RUM', nameTranslations: null, color: 'blue' },
    ]);
  });

  it('should trim and collapse a new type', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: ' rum  x ' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('rum x');
    expect(await prisma.categoryType.findUnique({ where: { name: 'rum x' } })).toEqual({
      name: 'rum x',
      nameTranslations: null,
      color: 'gray',
    });
    expect(await prisma.categoryType.findUnique({ where: { name: ' rum  x ' } })).toBeNull();
  });

  it('should return 400 for a blank type that names no type, and create nothing', async () => {
    const typeCount = await prisma.categoryType.count();
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: '   ' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: 'Validation error',
      details: [{ path: 'body.type', code: 'too_small' }],
    });
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.categoryType.count()).toBe(typeCount);
  });

  it('should return 400 for an empty type', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: '' });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.type');
    expect(await prisma.category.count()).toBe(0);
  });

  it('should collapse the inner spaces of a new type', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'OJ', type: 'FRUIT   JUICE' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('FRUIT JUICE');
    expect(await prisma.categoryType.findUnique({ where: { name: 'FRUIT JUICE' } })).not.toBeNull();
    expect(await prisma.categoryType.findUnique({ where: { name: 'FRUIT   JUICE' } })).toBeNull();
  });

  it('should keep an existing type with inner spaces chosen as it is', async () => {
    await prisma.categoryType.create({ data: { name: 'X  Y', color: 'gray' } });
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: 'X  Y' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('X  Y');
    expect(await prisma.categoryType.findUnique({ where: { name: 'X Y' } })).toBeNull();
  });

  it('should remove the invisible characters of a new type', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'OJ', type: 'FRUIT\u200B JUICE\u00AD' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('FRUIT JUICE');
    expect(await prisma.categoryType.findUnique({ where: { name: 'FRUIT JUICE' } })).not.toBeNull();
  });

  it('should keep an existing type with an invisible character chosen as it is', async () => {
    await prisma.categoryType.create({ data: { name: 'X\u200BY', color: 'gray' } });
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Rum', type: 'X\u200BY' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('X\u200BY');
    expect(await prisma.categoryType.findUnique({ where: { name: 'XY' } })).toBeNull();
  });

  it('should compose a new decomposed type', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Cassis', type: 'CRE\u0300ME' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('CR\u00C8ME');
    expect(await prisma.categoryType.findUnique({ where: { name: 'CRE\u0300ME' } })).toBeNull();
  });

  it('should file the category under the type chosen when one is decomposed and the other composed', async () => {
    await prisma.categoryType.create({ data: { name: 'CRE\u0300ME', color: 'red' } });
    await prisma.categoryType.create({ data: { name: 'CR\u00C8ME', color: 'blue' } });
    const decomposed = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Cassis', type: 'CRE\u0300ME' });
    const composed = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Mûre', type: 'CR\u00C8ME' });
    expect(decomposed.body.type).toBe('CRE\u0300ME');
    expect(composed.body.type).toBe('CR\u00C8ME');
    expect(await prisma.categoryType.count()).toBe(5);
  });

  it('should return 409 when the name exists with another case', async () => {
    await seedCategory({ name: 'Rhum' });
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'rhum', type: 'SPIRIT' });
    expect(res.status).toBe(409);
    expect(await prisma.category.count()).toBe(1);
  });
});

describe('PUT /api/categories/:id', () => {
  it('should auto-create the CategoryType of a new type', async () => {
    const cat = await seedCategory({ name: 'OJ' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ type: 'JUICE' });
    expect(res.status).toBe(200);
    expect(res.body.type).toBe('JUICE');
    expect(await prisma.categoryType.findUnique({ where: { name: 'JUICE' } })).toEqual({
      name: 'JUICE',
      nameTranslations: null,
      color: 'gray',
    });
  });

  it('should update category name', async () => {
    const cat = await seedCategory({ name: 'Old Name' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: 'New Name' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('New Name');
  });

  it('should return 409 when renaming to the name of another category, ignoring case', async () => {
    await seedCategory({ name: 'Gin' });
    const cat = await seedCategory({ name: 'Vodka' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: 'GIN' });
    expect(res.status).toBe(409);
  });

  it('should allow changing only the case of its own name', async () => {
    const cat = await seedCategory({ name: 'gin' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: 'Gin' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Gin');
  });

  it('should update desiredStock', async () => {
    const cat = await seedCategory();
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ desiredStock: 5 });
    expect(res.status).toBe(200);
    expect(res.body.desiredStock).toBe(5);
  });

  it('should return 400 for a blank name instead of ignoring it', async () => {
    const cat = await seedCategory({ name: 'Rum' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.name');
  });

  // Data older than v1.9.0 can hold ' SPIRIT ' next to 'SPIRIT': an edit keeps the type as sent.
  it('should keep a type with surrounding spaces when the category is saved', async () => {
    await prisma.categoryType.create({ data: { name: ' SPIRIT ', color: 'gray' } });
    const cat = await seedCategory({ name: 'Rum', type: ' SPIRIT ' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: 'Rum', type: ' SPIRIT ', desiredStock: 3 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ type: ' SPIRIT ', desiredStock: 3 });
    expect(await prisma.category.findUniqueOrThrow({ where: { id: cat.id } })).toMatchObject({
      type: ' SPIRIT ',
    });
    expect(await prisma.categoryType.count()).toBe(4);
  });

  it('should keep an existing type with inner spaces when the category is saved', async () => {
    await prisma.categoryType.create({ data: { name: 'X  Y', color: 'gray' } });
    await prisma.categoryType.create({ data: { name: 'X Y', color: 'gray' } });
    const cat = await seedCategory({ name: 'Rum', type: 'X  Y' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: 'Rum', type: 'X  Y' });
    expect(res.status).toBe(200);
    expect(await prisma.category.findUniqueOrThrow({ where: { id: cat.id } })).toMatchObject({
      type: 'X  Y',
    });
  });

  // The edit does not trim, so the new type is tidied when it is created
  it('should trim and collapse a new type given on edit', async () => {
    const cat = await seedCategory({ name: 'OJ' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ type: ' FRUIT   JUICE ' });
    expect(res.status).toBe(200);
    expect(res.body.type).toBe('FRUIT JUICE');
    expect(await prisma.categoryType.findUnique({ where: { name: ' FRUIT   JUICE ' } })).toBeNull();
  });

  it('should compose a new decomposed type given on edit', async () => {
    const cat = await seedCategory({ name: 'Cassis' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ type: 'CRE\u0300ME' });
    expect(res.status).toBe(200);
    expect(res.body.type).toBe('CR\u00C8ME');
  });

  it('should keep an existing decomposed type when the category is saved', async () => {
    await prisma.categoryType.create({ data: { name: 'CRE\u0300ME', color: 'red' } });
    const cat = await seedCategory({ name: 'Cassis', type: 'CRE\u0300ME' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: 'Cassis', type: 'CRE\u0300ME' });
    expect(res.status).toBe(200);
    expect(await prisma.category.findUniqueOrThrow({ where: { id: cat.id } })).toMatchObject({
      type: 'CRE\u0300ME',
    });
    expect(await prisma.categoryType.findUnique({ where: { name: 'CR\u00C8ME' } })).toBeNull();
  });

  it('should return 400 for a blank type that names no type, and change nothing', async () => {
    const cat = await seedCategory({ name: 'Rum' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ type: '   ' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: 'Validation error',
      details: [{ path: 'body.type', code: 'too_small' }],
    });
    expect(await prisma.category.findUniqueOrThrow({ where: { id: cat.id } })).toMatchObject({
      type: 'SPIRIT',
    });
    expect(await prisma.categoryType.count()).toBe(3);
  });

  it('should return 400 for an empty type', async () => {
    const cat = await seedCategory({ name: 'Rum' });
    const res = await request.put(`/api/categories/${cat.id}`).set(authHeader()).send({ type: '' });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.type');
  });

  it('should update minimumPercent', async () => {
    const cat = await seedCategory();
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ minimumPercent: 50 });
    expect(res.status).toBe(200);
    expect(res.body.minimumPercent).toBe(50);
  });
});

describe('DELETE /api/categories/:id', () => {
  it('should delete a category', async () => {
    const cat = await seedCategory();
    const res = await request.delete(`/api/categories/${cat.id}`).set(authHeader());
    expect(res.status).toBe(200);
  });

  it('should return 400 when force is repeated in the query', async () => {
    const cat = await seedCategory();
    const res = await request
      .delete(`/api/categories/${cat.id}?force=true&force=true`)
      .set(authHeader());
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('query.force');
    expect(await prisma.category.count({ where: { id: cat.id } })).toBe(1);
  });

  it('should refuse with 409 to delete a category that holds bottles', async () => {
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id, name: 'Kept' });
    const res = await request.delete(`/api/categories/${cat.id}`).set(authHeader());
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Cannot delete: this category still contains bottles');
    expect(res.body.details).toEqual({
      cocktails: [],
      bottles: [{ id: bottle.id, name: 'Kept' }],
      menus: [],
    });
    expect(await prisma.bottle.count({ where: { categoryId: cat.id } })).toBe(1);
  });

  it('should refuse with 409 to delete a category used by a recipe', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory();
    await seedCocktailUsing('Mojito', unit.id, [{ sourceType: 'CATEGORY', categoryId: cat.id }]);
    const res = await request.delete(`/api/categories/${cat.id}`).set(authHeader());
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Cannot delete: this item is used by cocktail recipes');
    expect(res.body.details.cocktails[0].name).toBe('Mojito');
    expect(await prisma.category.findUnique({ where: { id: cat.id } })).not.toBeNull();
  });

  it('should force the deletion of a used category with its bottles and recipe lines', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory({ name: 'Rum' });
    const other = await seedCategory({ name: 'Lime' });
    const bottle = await seedBottle({ categoryId: cat.id, name: 'Dark rum' });
    const mojito = await seedCocktailUsing('Mojito', unit.id, [
      { sourceType: 'CATEGORY', categoryId: cat.id, preferredBottleIds: [bottle.id] },
      { sourceType: 'CATEGORY', categoryId: other.id },
    ]);
    const punch = await seedCocktailUsing('Punch', unit.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
    ]);
    const menu = await seedMenu({ name: 'Rum night', type: 'APEROS', isPublic: true });
    await addBottleToMenu(menu.id, bottle.id);

    const res = await request.delete(`/api/categories/${cat.id}?force=true`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.impact).toEqual({
      cocktails: [
        { id: mojito.id, name: 'Mojito', removedLines: 1 },
        { id: punch.id, name: 'Punch', removedLines: 1 },
      ],
      bottles: [{ id: bottle.id, name: 'Dark rum' }],
      menus: [{ id: menu.id, name: 'Rum night', isPublic: true }],
    });
    expect(await prisma.category.findUnique({ where: { id: cat.id } })).toBeNull();
    expect(await prisma.bottle.count()).toBe(0);
    expect(await prisma.cocktailIngredient.findMany({ select: { categoryId: true } })).toEqual([
      { categoryId: other.id },
    ]);
  });

  it('should delete nothing when the forced deletion fails midway', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory();
    await seedBottle({ categoryId: cat.id });
    await seedCocktailUsing('Mojito', unit.id, [{ sourceType: 'CATEGORY', categoryId: cat.id }]);
    // Fails the last statement of the transaction, after bottles and lines are deleted
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_category_delete BEFORE DELETE ON Category BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`,
    );
    try {
      const res = await request.delete(`/api/categories/${cat.id}?force=true`).set(authHeader());
      // SQLite reports the trigger abort as a constraint failure: any error status will do
      expect(res.status).toBeGreaterThanOrEqual(400);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_category_delete');
    }
    expect(await prisma.category.count()).toBe(1);
    expect(await prisma.bottle.count()).toBe(1);
    expect(await prisma.cocktailIngredient.count()).toBe(1);
  });
});

// 'Cr\u00E8me' and its decomposed form look the same: a new name is stored composed (C-65)
const COMPOSED = 'Cr\u00E8me';
const DECOMPOSED = 'Cre\u0300me';

describe('Category names in another Unicode form', () => {
  it('should return 409 for a decomposed name next to the composed one, or the composed name in upper case', async () => {
    await seedCategory({ name: COMPOSED });
    const decomposed = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: DECOMPOSED, type: 'SPIRIT' });
    const upperCase = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'CR\u00C8ME', type: 'SPIRIT' });
    expect(decomposed.status).toBe(409);
    expect(upperCase.status).toBe(409);
    expect(await prisma.category.count()).toBe(1);
  });

  it('should store a new name and its translations composed', async () => {
    const res = await request
      .post('/api/categories')
      .set(authHeader())
      .send({
        name: DECOMPOSED,
        type: 'SPIRIT',
        nameTranslations: { fr: DECOMPOSED, en: 'Cream' },
      });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe(COMPOSED);
    expect(res.body.nameTranslations).toEqual({ fr: COMPOSED, en: 'Cream' });
  });

  it('should compose a name and a translation the admin changes', async () => {
    const cat = await seedCategory({
      name: 'Cassis',
      nameTranslations: JSON.stringify({ fr: 'Cassis' }),
    });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: DECOMPOSED, nameTranslations: { fr: DECOMPOSED } });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe(COMPOSED);
    expect(res.body.nameTranslations).toEqual({ fr: COMPOSED });
  });

  it('should keep a stored decomposed name and translation sent back as they are', async () => {
    const cat = await seedCategory({
      name: DECOMPOSED,
      nameTranslations: JSON.stringify({ fr: DECOMPOSED }),
    });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({
        name: DECOMPOSED,
        desiredStock: 3,
        nameTranslations: { fr: DECOMPOSED, en: 'Cre\u0300am' },
      });
    expect(res.status).toBe(200);
    expect(await prisma.category.findUniqueOrThrow({ where: { id: cat.id } })).toMatchObject({
      name: DECOMPOSED,
      desiredStock: 3,
      // The new English translation is composed, the French one sent back as it is stays as it is
      nameTranslations: JSON.stringify({ fr: DECOMPOSED, en: 'Cr\u00E8am' }),
    });
  });

  it('should return 409 when renaming to the decomposed name of another category', async () => {
    await seedCategory({ name: COMPOSED });
    const cat = await seedCategory({ name: 'Cassis' });
    const res = await request
      .put(`/api/categories/${cat.id}`)
      .set(authHeader())
      .send({ name: DECOMPOSED });
    expect(res.status).toBe(409);
  });

  it('should return 404 for a category that does not exist', async () => {
    const res = await request
      .put('/api/categories/9999')
      .set(authHeader())
      .send({ name: COMPOSED });
    expect(res.status).toBe(404);
  });
});

describe('Category writes that arrive together', () => {
  const create = (name: string, type = 'SPIRIT') =>
    request.post('/api/categories').set(authHeader()).send({ name, type });
  const rename = (id: number, name: string, type?: string) =>
    request.put(`/api/categories/${id}`).set(authHeader()).send({ name, type });
  const storedNames = async () =>
    (await prisma.category.findMany({ orderBy: { id: 'asc' } })).map(({ name }) => name);
  const newTypes = async () =>
    (
      await prisma.categoryType.findMany({
        where: { name: { startsWith: 'NEW' } },
        orderBy: { name: 'asc' },
      })
    ).map(({ name }) => name);

  const SAME_NAMES = [
    ['another case', COMPOSED, 'CR\u00C8ME'],
    ['a decomposed accent', COMPOSED, DECOMPOSED],
    ['a decomposed accent and another case', DECOMPOSED, 'CR\u00C8ME'],
  ] as const;

  it.each(SAME_NAMES)(
    'should create only one of two categories whose names differ by %s, with its type only',
    async (_label, first, second) => {
      const responses = await sendTogether(prisma, [
        create(first, 'NEW 1'),
        create(second, 'NEW 2'),
      ]);

      expect(responses.map(({ status }) => status)).toEqual([201, 409]);
      expect(await storedNames()).toEqual([COMPOSED]);
      expect(await newTypes()).toEqual(['NEW 1']);
    },
  );

  it.each(SAME_NAMES)(
    'should let only the first of a creation and a renaming take names that differ by %s',
    async (_label, first, second) => {
      const { id } = await seedCategory({ name: 'Cassis' });

      const creationFirst = await sendTogether(prisma, [
        create(first, 'NEW 1'),
        rename(id, second, 'NEW 2'),
      ]);
      expect(creationFirst.map(({ status }) => status)).toEqual([201, 409]);
      expect(await storedNames()).toEqual(['Cassis', COMPOSED]);
      expect(await newTypes()).toEqual(['NEW 1']);

      await prisma.category.delete({ where: { id: creationFirst[0].body.id } });
      const renamingFirst = await sendTogether(prisma, [
        rename(id, first, 'NEW 3'),
        create(second, 'NEW 4'),
      ]);
      expect(renamingFirst.map(({ status }) => status)).toEqual([200, 409]);
      expect(await storedNames()).toEqual([COMPOSED]);
      expect(await newTypes()).toEqual(['NEW 1', 'NEW 3']);
    },
  );

  it.each(SAME_NAMES)(
    'should rename only one of two categories to names that differ by %s',
    async (_label, first, second) => {
      const cassis = await seedCategory({ name: 'Cassis' });
      const mint = await seedCategory({ name: 'Mint' });

      const responses = await sendTogether(prisma, [
        rename(cassis.id, first, 'NEW 1'),
        rename(mint.id, second, 'NEW 2'),
      ]);

      expect(responses.map(({ status }) => status)).toEqual([200, 409]);
      expect(await storedNames()).toEqual([COMPOSED, 'Mint']);
      expect(await newTypes()).toEqual(['NEW 1']);
    },
  );

  it('should create two categories with different names under the same new type', async () => {
    const responses = await sendTogether(prisma, [create('Cassis', 'NEW'), create('Mint', 'NEW')]);

    expect(responses.map(({ status }) => status)).toEqual([201, 201]);
    expect(await storedNames()).toEqual(['Cassis', 'Mint']);
    expect(await newTypes()).toEqual(['NEW']);
  });

  it.each([
    ['INSERT', () => create('Mint', 'NEW'), 201, ['Cassis', 'Mint']],
    ['UPDATE', (id: number) => rename(id, 'Mint', 'NEW'), 200, ['Mint']],
  ])(
    'should leave no new type behind when the %s fails after it, and accept the same request later',
    async (statement, send, success, names) => {
      const cassis = await seedCategory({ name: 'Cassis' });
      // Fails only once the new type is there: the statement comes after its creation
      await prisma.$executeRawUnsafe(
        `CREATE TRIGGER fail_category_write BEFORE ${statement} ON Category
         WHEN EXISTS (SELECT 1 FROM CategoryType WHERE name = 'NEW')
         BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`,
      );
      try {
        const refused = await send(cassis.id);
        // SQLite reports the trigger abort as a constraint failure: any error status will do
        expect(refused.status).toBeGreaterThanOrEqual(400);
      } finally {
        await prisma.$executeRawUnsafe('DROP TRIGGER fail_category_write');
      }
      expect(await newTypes()).toEqual([]);
      expect(await prisma.category.findMany()).toEqual([cassis]);

      // The trigger alone refused it: the request itself is valid
      const accepted = await send(cassis.id);
      expect(accepted.status).toBe(success);
      expect(accepted.body).toMatchObject({ name: 'Mint', type: 'NEW' });
      expect(await storedNames()).toEqual(names);
      expect(await newTypes()).toEqual(['NEW']);
    },
  );
});
