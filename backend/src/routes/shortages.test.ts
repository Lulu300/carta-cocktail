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
  seedCocktailUsing,
  seedIngredient,
  seedUnit,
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

describe('GET /api/shortages', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/shortages');
    expect(res.status).toBe(401);
  });

  it('should return empty array when no shortages', async () => {
    // desiredStock=1, minimumPercent=30 → required=30%, bottle at 100% → 100% >= 30%
    const cat = await seedCategory({ name: 'Vodka', desiredStock: 1 });
    await seedBottle({ name: 'Vodka 1', categoryId: cat.id });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('should detect shortage when total percent < required', async () => {
    // desiredStock=3, minimumPercent=30 → required=230%, 1 bottle at 100% → 100% < 230%
    const cat = await seedCategory({ name: 'Rum', desiredStock: 3 });
    await seedBottle({ name: 'Rum 1', categoryId: cat.id });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].category.name).toBe('Rum');
    expect(res.body[0].totalPercent).toBe(100);
    expect(res.body[0].requiredPercent).toBe(230);
    expect(res.body[0].isShortage).toBe(true);
  });

  it('should not flag shortage when total percent meets threshold', async () => {
    // desiredStock=1, minimumPercent=30 → required=30%, bottle at 50% → 50% >= 30%
    const cat = await seedCategory({ name: 'Gin', desiredStock: 1, minimumPercent: 30 });
    await prisma.bottle.create({
      data: { name: 'Gin Half', categoryId: cat.id, capacityMl: 700, remainingPercent: 50 },
    });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('should detect shortage when single bottle drops below minimumPercent', async () => {
    // desiredStock=1, minimumPercent=30 → required=30%, bottle at 20% → 20% < 30%
    const cat = await seedCategory({ name: 'Whisky', desiredStock: 1, minimumPercent: 30 });
    await prisma.bottle.create({
      data: { name: 'Whisky Low', categoryId: cat.id, capacityMl: 700, remainingPercent: 20 },
    });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].totalPercent).toBe(20);
    expect(res.body[0].requiredPercent).toBe(30);
  });

  it('should sum percentages across multiple bottles', async () => {
    // desiredStock=1, minimumPercent=30 → required=30%
    // 4 bottles at 5% each → total=20% < 30% → shortage
    const cat = await seedCategory({ name: 'Tequila', desiredStock: 1, minimumPercent: 30 });
    for (let i = 0; i < 4; i++) {
      await prisma.bottle.create({
        data: { name: `T${i}`, categoryId: cat.id, capacityMl: 700, remainingPercent: 5 },
      });
    }

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].totalPercent).toBe(20);
    expect(res.body[0].requiredPercent).toBe(30);
    expect(res.body[0].totalUsable).toBe(4);
  });

  it('should handle desiredStock=3 with mixed bottles correctly', async () => {
    // desiredStock=3, minimumPercent=30 → required=230%
    // 2 full (200%) + 1 at 40% = 240% >= 230% → no shortage
    const cat = await seedCategory({ name: 'Bourbon', desiredStock: 3, minimumPercent: 30 });
    await seedBottle({ name: 'B1', categoryId: cat.id });
    await seedBottle({ name: 'B2', categoryId: cat.id });
    await prisma.bottle.create({
      data: { name: 'B3', categoryId: cat.id, capacityMl: 700, remainingPercent: 40 },
    });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('should detect shortage with desiredStock=3 when last bottle is below threshold', async () => {
    // desiredStock=3, minimumPercent=30 → required=230%
    // 2 full (200%) + 1 at 29% = 229% < 230% → shortage
    const cat = await seedCategory({ name: 'Mezcal', desiredStock: 3, minimumPercent: 30 });
    await seedBottle({ name: 'M1', categoryId: cat.id });
    await seedBottle({ name: 'M2', categoryId: cat.id });
    await prisma.bottle.create({
      data: { name: 'M3', categoryId: cat.id, capacityMl: 700, remainingPercent: 29 },
    });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].totalPercent).toBe(229);
    expect(res.body[0].requiredPercent).toBe(230);
  });

  it('should not count empty bottles in total percent', async () => {
    // Empty bottle (0%) should contribute 0 to the sum
    const cat = await seedCategory({ name: 'Absinthe', desiredStock: 1 });
    await seedBottle({ name: 'Empty', categoryId: cat.id, remainingPercent: 0 });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].totalPercent).toBe(0);
    expect(res.body[0].totalUsable).toBe(0);
  });

  it('should include categoryType metadata', async () => {
    await seedCategory({ name: 'Whiskey', desiredStock: 2 });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].category.categoryType).toBeDefined();
    expect(res.body[0].category.categoryType.name).toBe('SPIRIT');
  });

  it('should keep the fields of a shortage, translations as objects', async () => {
    await prisma.categoryType.update({
      where: { name: 'SPIRIT' },
      data: { nameTranslations: JSON.stringify({ fr: 'Alcool' }) },
    });
    const cat = await seedCategory({
      name: 'Rum',
      desiredStock: 2,
      nameTranslations: JSON.stringify({ fr: 'Rhum' }),
    });
    const bottle = await seedBottle({ name: 'Rum 1', categoryId: cat.id, remainingPercent: 60 });

    const res = await request.get('/api/shortages').set(authHeader());
    expect(res.body).toEqual([
      {
        category: {
          id: cat.id,
          name: 'Rum',
          nameTranslations: { fr: 'Rhum' },
          type: 'SPIRIT',
          categoryType: { name: 'SPIRIT', nameTranslations: { fr: 'Alcool' }, color: 'blue' },
          desiredStock: 2,
          minimumPercent: 30,
        },
        totalPercent: 60,
        requiredPercent: 130,
        totalUsable: 1,
        isShortage: true,
        bottles: [
          {
            id: bottle.id,
            name: 'Rum 1',
            capacityMl: 700,
            remainingPercent: 60,
            openedAt: null,
            location: null,
          },
        ],
        cocktails: [],
      },
    ]);
  });

  it('lists the bottles of the category, the empty ones first, then by level', async () => {
    const cat = await seedCategory({ name: 'Gin', desiredStock: 3 });
    const otherCategory = await seedCategory({ name: 'Vodka', desiredStock: 0 });
    await seedBottle({ name: 'Vodka 1', categoryId: otherCategory.id });
    await seedBottle({
      name: 'Opened',
      categoryId: cat.id,
      remainingPercent: 40,
      capacityMl: 500,
      openedAt: new Date('2026-11-02T00:00:00.000Z'),
      location: 'Bar',
    });
    await seedBottle({ name: 'Sealed', categoryId: cat.id });
    await seedBottle({ name: 'Empty B', categoryId: cat.id, remainingPercent: 0 });
    await seedBottle({ name: 'Empty A', categoryId: cat.id, remainingPercent: 0 });

    const res = await request.get('/api/shortages').set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const bottles = res.body[0].bottles;
    expect(bottles.map((bottle: { name: string }) => bottle.name)).toEqual([
      'Empty A',
      'Empty B',
      'Opened',
      'Sealed',
    ]);
    expect(bottles[2]).toMatchObject({
      capacityMl: 500,
      remainingPercent: 40,
      openedAt: '2026-11-02T00:00:00.000Z',
      location: 'Bar',
    });
    expect(bottles[3]).toMatchObject({ remainingPercent: 100, openedAt: null });
  });

  it('answers an empty list of bottles for a category that has none', async () => {
    await seedCategory({ name: 'Cognac', desiredStock: 1 });

    const res = await request.get('/api/shortages').set(authHeader());

    expect(res.body).toHaveLength(1);
    expect(res.body[0].bottles).toEqual([]);
    expect(res.body[0].totalUsable).toBe(0);
  });

  it('names the cocktails that use the category or one of its bottles, unavailable ones first', async () => {
    const unit = await seedUnit();
    const gin = await seedCategory({ name: 'Gin', desiredStock: 2 });
    const vodka = await seedCategory({ name: 'Vodka', desiredStock: 0 });
    const ginBottle = await seedBottle({ name: 'Gin 1', categoryId: gin.id, remainingPercent: 40 });
    const emptyGin = await seedBottle({ name: 'Gin 2', categoryId: gin.id, remainingPercent: 0 });
    const vodkaBottle = await seedBottle({ name: 'Vodka 1', categoryId: vodka.id });
    const lime = await seedIngredient({ name: 'Lime' });
    const negroni = await seedCocktailUsing('Negroni', unit.id, [
      { sourceType: 'CATEGORY', categoryId: gin.id },
      { sourceType: 'BOTTLE', bottleId: ginBottle.id },
    ]);
    const martinez = await seedCocktailUsing('Martinez', unit.id, [
      { sourceType: 'BOTTLE', bottleId: ginBottle.id },
    ]);
    const gimlet = await seedCocktailUsing('Gimlet', unit.id, [
      { sourceType: 'BOTTLE', bottleId: emptyGin.id },
    ]);
    await seedCocktailUsing('Moscow Mule', unit.id, [
      { sourceType: 'BOTTLE', bottleId: vodkaBottle.id },
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
    ]);

    const res = await request.get('/api/shortages').set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].cocktails).toEqual([
      { id: gimlet.id, name: 'Gimlet', isAvailable: false },
      { id: martinez.id, name: 'Martinez', isAvailable: true },
      { id: negroni.id, name: 'Negroni', isAvailable: true },
    ]);
  });

  it('answers an empty list of cocktails when no recipe uses the category', async () => {
    await seedCategory({ name: 'Cognac', desiredStock: 1 });

    const res = await request.get('/api/shortages').set(authHeader());

    expect(res.body[0].cocktails).toEqual([]);
  });
});
