import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import AdmZip from 'adm-zip';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  responseBytes,
  authHeader,
  prisma,
  seedCategory,
  seedBottle,
  seedUnit,
  seedCocktailUsing,
  seedMenu,
  seedMenuSection,
  addBottleToMenu,
  excludeBottleFromMenu,
  findSystemMenu,
} from '../test/helpers';
import type { BottlesExportPayload } from '../utils/bottlesExport';
import { MAX_BOTTLE_IMPORT_BYTES, type ImportCategoryRecord } from '../utils/bottlesImport';
import { BottleImportPreviewResponse, MAX_IMPORT_ROWS } from '../validation/bottleImport';
import { windows1252Bytes } from '../test/windows1252';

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

const UTF8_BOM_BYTES = Buffer.from([0xef, 0xbb, 0xbf]);

function exportCsvBytes(): Promise<Buffer> {
  return responseBytes(request.get('/api/bottles/export?format=csv').set(authHeader()));
}

/** The bottles and the fields an export carries, in a stable order. */
async function bottleSnapshot() {
  return prisma.bottle.findMany({
    select: {
      name: true,
      capacityMl: true,
      remainingPercent: true,
      alcoholPercentage: true,
      purchasePrice: true,
      location: true,
      openedAt: true,
      isApero: true,
      isDigestif: true,
      category: { select: { name: true } },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
}

/** A complete import row, as /import/preview returns it. */
function importRow(fields: Record<string, unknown> = {}) {
  return {
    name: 'Havana',
    categoryName: 'Rhum',
    capacityMl: 700,
    remainingPercent: 100,
    alcoholPercentage: 40,
    purchasePrice: 25,
    location: 'Bar, top shelf',
    openedAt: null,
    isApero: false,
    isDigestif: false,
    quantity: 1,
    ...fields,
  };
}

async function previewFile(file: Buffer, filename = 'bottles.json') {
  const res = await request
    .post('/api/bottles/import/preview')
    .set(authHeader())
    .attach('file', file, filename);
  expect(res.status).toBe(200);
  return BottleImportPreviewResponse.parse(res.body);
}

describe('GET /api/bottles', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/bottles');
    expect(res.status).toBe(401);
  });

  it('should return all bottles with category', async () => {
    const cat = await seedCategory({ name: 'Vodka' });
    await seedBottle({ name: 'Absolut', categoryId: cat.id });

    const res = await request.get('/api/bottles').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].name).toBe('Absolut');
    expect(res.body[0].category.name).toBe('Vodka');
  });

  it('should filter by categoryId', async () => {
    const cat1 = await seedCategory({ name: 'Rum' });
    const cat2 = await seedCategory({ name: 'Gin' });
    await seedBottle({ name: 'Havana', categoryId: cat1.id });
    await seedBottle({ name: 'Bombay', categoryId: cat2.id });

    const res = await request.get(`/api/bottles?categoryId=${cat1.id}`).set(authHeader());
    expect(res.body).toHaveLength(1);
    expect(res.body[0].name).toBe('Havana');
  });

  it('should filter by type', async () => {
    const catSpirit = await seedCategory({ name: 'Rum', type: 'SPIRIT' });
    const catSyrup = await seedCategory({ name: 'Grenadine', type: 'SYRUP' });
    await seedBottle({ name: 'Havana', categoryId: catSpirit.id });
    await seedBottle({ name: 'Monin', categoryId: catSyrup.id });

    const res = await request.get('/api/bottles?type=SYRUP').set(authHeader());
    expect(res.body).toHaveLength(1);
    expect(res.body[0].name).toBe('Monin');
  });

  it('should return 400 for a non-numeric categoryId', async () => {
    const res = await request.get('/api/bottles?categoryId=x').set(authHeader());
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('query.categoryId');
  });
});

describe('GET /api/bottles/:id', () => {
  it('should return 404 for non-existent bottle', async () => {
    const res = await request.get('/api/bottles/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return 400 for a non-numeric id', async () => {
    const res = await request.get('/api/bottles/abc').set(authHeader());
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('params.id');
  });

  it('should return bottle with category', async () => {
    const cat = await seedCategory({ name: 'Rum' });
    const bottle = await seedBottle({ name: 'Havana', categoryId: cat.id });

    const res = await request.get(`/api/bottles/${bottle.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Havana');
    expect(res.body.category.name).toBe('Rum');
  });
});

describe('POST /api/bottles', () => {
  it('should return 400 if name is missing', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ categoryId: cat.id, capacityMl: 700 });
    expect(res.status).toBe(400);
  });

  it('should return 400 if capacityMl is missing', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Test', categoryId: cat.id });
    expect(res.status).toBe(400);
  });

  it('should create with defaults', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Absolut', categoryId: cat.id, capacityMl: 700 });
    expect(res.status).toBe(201);
    expect(res.body.remainingPercent).toBe(100);
    expect(res.body.isApero).toBe(false);
    expect(res.body.isDigestif).toBe(false);
  });

  it('should keep a purchase price and an alcohol percentage of 0', async () => {
    const cat = await seedCategory();
    const res = await request.post('/api/bottles').set(authHeader()).send({
      name: 'Gift',
      categoryId: cat.id,
      capacityMl: 700,
      purchasePrice: 0,
      alcoholPercentage: 0,
    });
    expect(res.status).toBe(201);
    const inDb = await prisma.bottle.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(inDb.purchasePrice).toBe(0);
    expect(inDb.alcoholPercentage).toBe(0);
  });

  it('should store the opening date sent by the date input', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Opened', categoryId: cat.id, capacityMl: 700, openedAt: '2026-10-01' });
    expect(res.status).toBe(201);
    expect(res.body.openedAt).toBe('2026-10-01T00:00:00.000Z');
  });

  it.each([
    ['remainingPercent', { remainingPercent: 150 }],
    ['alcoholPercentage', { alcoholPercentage: 101 }],
    ['purchasePrice', { purchasePrice: -1 }],
    ['capacityMl', { capacityMl: 0 }],
    ['openedAt', { openedAt: 'not a date' }],
    ['categoryId', { categoryId: '1' }],
  ])('should return 400 for an invalid %s', async (field, invalid) => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Bad', categoryId: cat.id, capacityMl: 700, ...invalid });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { path: string }) => d.path)).toContain(`body.${field}`);
    expect(await prisma.bottle.count()).toBe(0);
  });

  it('should auto-add to aperitifs menu when isApero=true', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Campari', categoryId: cat.id, capacityMl: 700, isApero: true });
    expect(res.status).toBe(201);

    const aperoMenu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const menuBottle = await prisma.menuBottle.findFirst({
      where: { menuId: aperoMenu!.id, bottleId: res.body.id },
    });
    expect(menuBottle).not.toBeNull();
  });

  it('should auto-add to digestifs menu when isDigestif=true', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Cognac', categoryId: cat.id, capacityMl: 700, isDigestif: true });
    expect(res.status).toBe(201);

    const digestifMenu = await prisma.menu.findUnique({ where: { slug: 'digestifs' } });
    const menuBottle = await prisma.menuBottle.findFirst({
      where: { menuId: digestifMenu!.id, bottleId: res.body.id },
    });
    expect(menuBottle).not.toBeNull();
  });
});

describe('POST /api/bottles (batch)', () => {
  it('should create multiple bottles when quantity > 1', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Beer', categoryId: cat.id, capacityMl: 330, quantity: 3 });
    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(3);
    expect(res.body[0].name).toBe('Beer');
    expect(res.body[1].name).toBe('Beer');
    expect(res.body[2].name).toBe('Beer');
  });

  it('should return single bottle (not array) when quantity is 1', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Wine', categoryId: cat.id, capacityMl: 750, quantity: 1 });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Wine');
    expect(Array.isArray(res.body)).toBe(false);
  });

  it('should create up to 50 bottles at once', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Shot', categoryId: cat.id, capacityMl: 50, quantity: 50 });
    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(50);
  });

  it('should reject a quantity above 50 instead of capping it', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Shot', categoryId: cat.id, capacityMl: 50, quantity: 100 });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.quantity');
    expect(await prisma.bottle.count()).toBe(0);
  });

  it('should create nothing when the batch fails', async () => {
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Ghost', categoryId: 999_999, capacityMl: 700, quantity: 3 });
    expect(res.status).toBe(400);
    expect(await prisma.bottle.count()).toBe(0);
  });

  it('should auto-sync menus for all batch-created bottles', async () => {
    const cat = await seedCategory();
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Aperol', categoryId: cat.id, capacityMl: 700, isApero: true, quantity: 3 });
    expect(res.status).toBe(201);

    const aperoMenu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const menuBottles = await prisma.menuBottle.findMany({
      where: { menuId: aperoMenu!.id },
    });
    expect(menuBottles).toHaveLength(3);
  });
});

describe('PUT /api/bottles/:id', () => {
  it('should return 400 for remainingPercent above 100 and leave the bottle unchanged', async () => {
    const bottle = await seedBottle({ remainingPercent: 80 });
    const res = await request
      .put(`/api/bottles/${bottle.id}`)
      .set(authHeader())
      .send({ remainingPercent: 150 });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({ path: 'body.remainingPercent', code: 'too_big' });
    const inDb = await prisma.bottle.findUniqueOrThrow({ where: { id: bottle.id } });
    expect(inDb.remainingPercent).toBe(80);
  });

  it('should set a purchase price of 0 and clear the opening date', async () => {
    const bottle = await seedBottle({ purchasePrice: 25 });
    await prisma.bottle.update({
      where: { id: bottle.id },
      data: { openedAt: new Date('2026-01-01') },
    });
    const res = await request
      .put(`/api/bottles/${bottle.id}`)
      .set(authHeader())
      .send({ purchasePrice: 0, openedAt: null, location: '' });
    expect(res.status).toBe(200);
    expect(res.body.purchasePrice).toBe(0);
    expect(res.body.openedAt).toBeNull();
    expect(res.body.location).toBeNull();
  });

  it('should update bottle fields', async () => {
    const bottle = await seedBottle({ name: 'Old Name' });
    const res = await request
      .put(`/api/bottles/${bottle.id}`)
      .set(authHeader())
      .send({ name: 'New Name', remainingPercent: 50 });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('New Name');
    expect(res.body.remainingPercent).toBe(50);
  });

  it('should sync to aperitifs menu when isApero changes to true', async () => {
    const bottle = await seedBottle({ isApero: false });
    await request.put(`/api/bottles/${bottle.id}`).set(authHeader()).send({ isApero: true });

    const aperoMenu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const mb = await prisma.menuBottle.findFirst({
      where: { menuId: aperoMenu!.id, bottleId: bottle.id },
    });
    expect(mb).not.toBeNull();
  });

  it('should remove from aperitifs menu when isApero changes to false', async () => {
    const cat = await seedCategory();
    // Create bottle with isApero=true
    const createRes = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name: 'Campari', categoryId: cat.id, capacityMl: 700, isApero: true });
    const bottleId = createRes.body.id;

    // Now set isApero=false
    await request.put(`/api/bottles/${bottleId}`).set(authHeader()).send({ isApero: false });

    const aperoMenu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const mb = await prisma.menuBottle.findFirst({
      where: { menuId: aperoMenu!.id, bottleId },
    });
    expect(mb).toBeNull();
  });
});

describe('DELETE /api/bottles/:id', () => {
  it('should delete a bottle', async () => {
    const bottle = await seedBottle();
    const res = await request.delete(`/api/bottles/${bottle.id}`).set(authHeader());
    expect(res.status).toBe(200);
    const check = await prisma.bottle.findUnique({ where: { id: bottle.id } });
    expect(check).toBeNull();
  });

  it('should return 404 for an unknown bottle, even when forced', async () => {
    const res = await request.delete('/api/bottles/99999?force=true').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should refuse with 409 and the cocktails when a recipe uses the bottle', async () => {
    const unit = await seedUnit();
    const bottle = await seedBottle();
    const cocktail = await seedCocktailUsing('Daiquiri', unit.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
    ]);

    const res = await request.delete(`/api/bottles/${bottle.id}`).set(authHeader());

    expect(res.status).toBe(409);
    expect(res.body.details).toEqual({
      cocktails: [{ id: cocktail.id, name: 'Daiquiri', removedLines: 1 }],
      bottles: [],
      menus: [],
    });
    expect(await prisma.bottle.findUnique({ where: { id: bottle.id } })).not.toBeNull();
    expect(await prisma.cocktailIngredient.count()).toBe(1);
  });

  it('should delete a bottle that is only a preferred bottle, with its preference', async () => {
    const unit = await seedUnit();
    const category = await seedCategory();
    const bottle = await seedBottle({ categoryId: category.id });
    await seedCocktailUsing('Prefers it', unit.id, [
      { sourceType: 'CATEGORY', categoryId: category.id, preferredBottleIds: [bottle.id] },
    ]);

    const res = await request.delete(`/api/bottles/${bottle.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.impact).toEqual({ cocktails: [], bottles: [], menus: [] });
    expect(await prisma.cocktailPreferredBottle.count()).toBe(0);
    expect(await prisma.cocktailIngredient.count()).toBe(1);
  });

  it('should force the deletion of a bottle used by two cocktails', async () => {
    const unit = await seedUnit();
    const category = await seedCategory();
    const bottle = await seedBottle({ categoryId: category.id, isApero: true });
    await prisma.menuBottle.create({
      data: {
        menuId: (await prisma.menu.findUniqueOrThrow({ where: { slug: 'aperitifs' } })).id,
        bottleId: bottle.id,
      },
    });
    const first = await seedCocktailUsing('First', unit.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
      { sourceType: 'BOTTLE', bottleId: bottle.id },
    ]);
    const second = await seedCocktailUsing('Second', unit.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
      { sourceType: 'CATEGORY', categoryId: category.id, preferredBottleIds: [bottle.id] },
    ]);

    const res = await request.delete(`/api/bottles/${bottle.id}?force=true`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(true);
    expect(res.body.impact.cocktails).toEqual([
      { id: first.id, name: 'First', removedLines: 2 },
      { id: second.id, name: 'Second', removedLines: 1 },
    ]);
    expect(await prisma.bottle.findUnique({ where: { id: bottle.id } })).toBeNull();
    expect(await prisma.cocktailIngredient.findMany({ select: { sourceType: true } })).toEqual([
      { sourceType: 'CATEGORY' },
    ]);
    expect(await prisma.cocktailPreferredBottle.count()).toBe(0);
    expect(await prisma.menuBottle.count()).toBe(0);
  });

  it('should name the menus it removes the bottle from, published ones included', async () => {
    const bottle = await seedBottle();
    const winter = await seedMenu({ name: 'Winter menu', type: 'APEROS', isPublic: true });
    const terrace = await seedMenu({ name: 'Terrace', type: 'APEROS' });
    await addBottleToMenu(winter.id, bottle.id);
    await addBottleToMenu(terrace.id, bottle.id);

    const res = await request.delete(`/api/bottles/${bottle.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.impact.menus).toEqual([
      { id: terrace.id, name: 'Terrace', isPublic: false },
      { id: winter.id, name: 'Winter menu', isPublic: true },
    ]);
    expect(await prisma.menuBottle.count()).toBe(0);
  });

  it('should list the menus of a bottle in use with the recipes that block it', async () => {
    const unit = await seedUnit();
    const bottle = await seedBottle();
    const aperitifs = await findSystemMenu('aperitifs');
    await addBottleToMenu(aperitifs.id, bottle.id);
    await seedCocktailUsing('Daiquiri', unit.id, [{ sourceType: 'BOTTLE', bottleId: bottle.id }]);

    const res = await request.delete(`/api/bottles/${bottle.id}`).set(authHeader());

    expect(res.status).toBe(409);
    expect(res.body.details.menus).toEqual([
      { id: aperitifs.id, name: 'Apéritifs', isPublic: false },
    ]);
  });

  it('should delete nothing when the forced deletion fails midway', async () => {
    const unit = await seedUnit();
    const category = await seedCategory();
    const bottle = await seedBottle({ categoryId: category.id });
    const aperitifs = await prisma.menu.findUniqueOrThrow({ where: { slug: 'aperitifs' } });
    await prisma.menuBottle.create({ data: { menuId: aperitifs.id, bottleId: bottle.id } });
    await seedCocktailUsing('Daiquiri', unit.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
      { sourceType: 'CATEGORY', categoryId: category.id, preferredBottleIds: [bottle.id] },
    ]);
    // Fails the last statement of the transaction, after lines, preferences and menu entries are deleted
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_bottle_delete BEFORE DELETE ON Bottle BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`,
    );
    try {
      const res = await request.delete(`/api/bottles/${bottle.id}?force=true`).set(authHeader());
      expect(res.status).toBeGreaterThanOrEqual(400);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_bottle_delete');
    }
    expect(await prisma.bottle.count()).toBe(1);
    expect(await prisma.cocktailIngredient.count()).toBe(2);
    expect(await prisma.cocktailPreferredBottle.count()).toBe(1);
    expect(await prisma.menuBottle.count()).toBe(1);
  });
});

describe('GET /api/bottles/:id/deletion-impact', () => {
  it('should tell what deleting the bottle would change, and delete nothing', async () => {
    const unit = await seedUnit();
    const bottle = await seedBottle();
    const menu = await seedMenu({ name: 'Winter menu', type: 'APEROS', isPublic: true });
    await addBottleToMenu(menu.id, bottle.id);
    const cocktail = await seedCocktailUsing('Daiquiri', unit.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
    ]);

    const res = await request.get(`/api/bottles/${bottle.id}/deletion-impact`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      cocktails: [{ id: cocktail.id, name: 'Daiquiri', removedLines: 1 }],
      bottles: [],
      menus: [{ id: menu.id, name: 'Winter menu', isPublic: true }],
    });
    expect(await prisma.bottle.count()).toBe(1);
    expect(await prisma.menuBottle.count()).toBe(1);
  });

  it('should return 404 for an unknown bottle', async () => {
    const res = await request.get('/api/bottles/99999/deletion-impact').set(authHeader());
    expect(res.status).toBe(404);
  });
});

describe('GET /api/bottles/export', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/bottles/export');
    expect(res.status).toBe(401);
  });

  it('should return 400 for unsupported format', async () => {
    const res = await request.get('/api/bottles/export?format=xml').set(authHeader());
    expect(res.status).toBe(400);
  });

  it('should default to JSON when no format is given', async () => {
    const res = await request.get('/api/bottles/export').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ version: 1, bottles: [], categories: [] });
    expect(res.body.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(res.headers['content-disposition']).toMatch(/bottles-\d{4}-\d{2}-\d{2}\.json/);
  });

  it('should export a single bottle as JSON with its category', async () => {
    const cat = await seedCategory({
      name: 'Rhum',
      type: 'SPIRIT',
      desiredStock: 2,
      minimumPercent: 25,
    });
    await seedBottle({
      name: 'Havana Club 7',
      categoryId: cat.id,
      capacityMl: 700,
      remainingPercent: 80,
    });

    const res = await request.get('/api/bottles/export?format=json').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(1);
    expect(res.body.categories).toHaveLength(1);
    expect(res.body.categories[0]).toMatchObject({
      name: 'Rhum',
      type: 'SPIRIT',
      desiredStock: 2,
      minimumPercent: 25,
    });
    expect(res.body.bottles).toHaveLength(1);
    expect(res.body.bottles[0]).toMatchObject({
      name: 'Havana Club 7',
      categoryName: 'Rhum',
      capacityMl: 700,
      remainingPercent: 80,
      quantity: 1,
    });
  });

  it('should aggregate identical bottles into a single row with quantity', async () => {
    const cat = await seedCategory({ name: 'Beer' });
    await seedBottle({
      name: 'Heineken',
      categoryId: cat.id,
      capacityMl: 330,
      remainingPercent: 100,
    });
    await seedBottle({
      name: 'Heineken',
      categoryId: cat.id,
      capacityMl: 330,
      remainingPercent: 100,
    });
    await seedBottle({
      name: 'Heineken',
      categoryId: cat.id,
      capacityMl: 330,
      remainingPercent: 100,
    });

    const res = await request.get('/api/bottles/export').set(authHeader());
    expect(res.body.bottles).toHaveLength(1);
    expect(res.body.bottles[0].quantity).toBe(3);
    expect(res.body.bottles[0].name).toBe('Heineken');
  });

  it('should not aggregate bottles with different remainingPercent', async () => {
    const cat = await seedCategory({ name: 'Whisky' });
    await seedBottle({ name: 'Jack', categoryId: cat.id, capacityMl: 700, remainingPercent: 100 });
    await seedBottle({ name: 'Jack', categoryId: cat.id, capacityMl: 700, remainingPercent: 50 });

    const res = await request.get('/api/bottles/export').set(authHeader());
    expect(res.body.bottles).toHaveLength(2);
    const { bottles }: BottlesExportPayload = res.body;
    const sorted = [...bottles].sort((a, b) => b.remainingPercent - a.remainingPercent);
    expect(sorted[0].remainingPercent).toBe(100);
    expect(sorted[0].quantity).toBe(1);
    expect(sorted[1].remainingPercent).toBe(50);
    expect(sorted[1].quantity).toBe(1);
  });

  it('should include parsed nameTranslations on categories', async () => {
    const cat = await seedCategory({
      name: 'Rhum',
      nameTranslations: JSON.stringify({ fr: 'Rhum', en: 'Rum' }),
    });
    await seedBottle({ categoryId: cat.id });

    const res = await request.get('/api/bottles/export').set(authHeader());
    expect(res.body.categories[0].nameTranslations).toEqual({ fr: 'Rhum', en: 'Rum' });
  });

  it('should filter by categoryId', async () => {
    const cat1 = await seedCategory({ name: 'Gin' });
    const cat2 = await seedCategory({ name: 'Vodka' });
    await seedBottle({ name: 'Bombay', categoryId: cat1.id });
    await seedBottle({ name: 'Absolut', categoryId: cat2.id });

    const res = await request.get(`/api/bottles/export?categoryId=${cat1.id}`).set(authHeader());
    expect(res.body.bottles).toHaveLength(1);
    expect(res.body.bottles[0].name).toBe('Bombay');
    expect(res.body.categories).toHaveLength(1);
  });

  it('should filter by category type', async () => {
    const spirit = await seedCategory({ name: 'Rum', type: 'SPIRIT' });
    const syrup = await seedCategory({ name: 'Grenadine', type: 'SYRUP' });
    await seedBottle({ name: 'Havana', categoryId: spirit.id });
    await seedBottle({ name: 'Monin', categoryId: syrup.id });

    const res = await request.get('/api/bottles/export?type=SYRUP').set(authHeader());
    expect(res.body.bottles).toHaveLength(1);
    expect(res.body.bottles[0].name).toBe('Monin');
  });

  it('should filter by search on bottle name', async () => {
    const cat = await seedCategory();
    await seedBottle({ name: 'Bombay Sapphire', categoryId: cat.id });
    await seedBottle({ name: 'Hendricks', categoryId: cat.id });

    const res = await request.get('/api/bottles/export?search=bombay').set(authHeader());
    expect(res.body.bottles).toHaveLength(1);
    expect(res.body.bottles[0].name).toBe('Bombay Sapphire');
  });

  it('should export as CSV with correct headers and content', async () => {
    const cat = await seedCategory({ name: 'Rhum', type: 'SPIRIT' });
    await seedBottle({
      name: 'Havana',
      categoryId: cat.id,
      capacityMl: 700,
      remainingPercent: 90,
      isApero: true,
    });

    const res = await request.get('/api/bottles/export?format=csv').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/bottles-\d{4}-\d{2}-\d{2}\.csv/);

    const csv = await exportCsvBytes();
    expect(csv.subarray(0, 3)).toEqual(UTF8_BOM_BYTES);
    const lines = csv.subarray(3).toString('utf8').trim().split('\n');
    expect(lines[0]).toBe(
      'name,categoryName,categoryType,capacityMl,quantity,remainingPercent,alcoholPercentage,purchasePrice,location,openedAt,isApero,isDigestif',
    );
    expect(lines[1]).toContain('Havana,Rhum,SPIRIT,700,1,90');
    expect(lines[1]).toContain('true');
  });

  it('should escape CSV fields containing commas or quotes', async () => {
    const cat = await seedCategory({ name: 'Wine' });
    await seedBottle({
      name: 'Château "Margaux", 2015',
      categoryId: cat.id,
      capacityMl: 750,
      location: 'Cave, étagère 3',
    });

    const res = await request.get('/api/bottles/export?format=csv').set(authHeader());
    const lines = res.text.trim().split('\n');
    expect(lines[1]).toContain('"Château ""Margaux"", 2015"');
    expect(lines[1]).toContain('"Cave, étagère 3"');
  });

  it('should aggregate identical bottles in CSV output', async () => {
    const cat = await seedCategory({ name: 'Beer' });
    await seedBottle({ name: 'Heineken', categoryId: cat.id, capacityMl: 330 });
    await seedBottle({ name: 'Heineken', categoryId: cat.id, capacityMl: 330 });

    const res = await request.get('/api/bottles/export?format=csv').set(authHeader());
    const lines = res.text.trim().split('\n');
    expect(lines).toHaveLength(2); // header + 1 row
    expect(lines[1]).toContain('Heineken,Beer,SPIRIT,330,2,');
  });

  it('should export a bottle named =1+1 as text, not as a formula', async () => {
    await seedBottle({ name: '=1+1' });
    const lines = (await exportCsvBytes()).toString('utf8').trim().split('\n');
    expect(lines[1].startsWith("'=1+1,")).toBe(true);
  });

  // The export writes ISO 8601: the dates come back the same whatever the importer's language
  it.each(['fr', 'en'])(
    'should import back the bottles of a CSV export, BOM and dates included, in %s',
    async (language) => {
      const rhum = await seedCategory({ name: 'Rhum' });
      const gin = await seedCategory({ name: 'Gin' });
      await seedBottle({
        name: '=1+1',
        categoryId: rhum.id,
        location: 'Cave, étagère 3',
        purchasePrice: 0,
      });
      await seedBottle({
        name: 'Diplomatico',
        categoryId: rhum.id,
        openedAt: new Date('2024-03-12T00:00:00.000Z'),
      });
      await seedBottle({
        name: 'Château "Margaux"',
        categoryId: gin.id,
        alcoholPercentage: 40.5,
        isApero: true,
      });
      await seedBottle({
        name: 'Château "Margaux"',
        categoryId: gin.id,
        alcoholPercentage: 40.5,
        isApero: true,
      });
      const exported = await bottleSnapshot();
      const csv = await exportCsvBytes();

      const preview = await request
        .post('/api/bottles/import/preview')
        .set(authHeader())
        .set('Accept-Language', language)
        .attach('file', csv, 'bottles.csv');
      await prisma.bottle.deleteMany();
      const confirm = await request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .send({ payload: preview.body.payload, resolutions: {} });

      expect(preview.body.errors).toEqual([]);
      expect(confirm.status).toBe(201);
      expect(await bottleSnapshot()).toEqual(exported);
    },
  );

  // The forms are single-line, but the API and the imports accept line breaks (C-63)
  describe('values on several lines', () => {
    async function seedMultiLineValues() {
      const gin = await seedCategory({ name: 'Gin' });
      const rhum = await seedCategory({ name: 'Rhum\nagricole' });
      await seedBottle({ name: 'Gin\nOld Tom', categoryId: gin.id, location: 'Shelf\r\nleft' });
      await seedBottle({ name: 'Havana', categoryId: rhum.id });
    }

    async function exportedFile(format: 'csv' | 'json'): Promise<[Buffer, string]> {
      if (format === 'csv') return [await exportCsvBytes(), 'bottles.csv'];
      const res = await request.get('/api/bottles/export').set(authHeader());
      return [Buffer.from(JSON.stringify(res.body)), 'bottles.json'];
    }

    const lineBreak = (source: string, line: number, field: string) => ({
      source,
      line,
      field,
      code: 'lineBreak',
    });

    it.each([
      // The CSV names the line each record starts on: the first one spans lines 2 to 4
      [
        'csv',
        [
          lineBreak('bottles', 2, 'name'),
          lineBreak('bottles', 2, 'location'),
          lineBreak('bottles', 5, 'categoryName'),
        ],
      ],
      [
        'json',
        [
          lineBreak('categories', 2, 'name'),
          lineBreak('bottles', 1, 'name'),
          lineBreak('bottles', 1, 'location'),
          lineBreak('bottles', 2, 'categoryName'),
        ],
      ],
    ] as const)(
      'should import back a %s export with warnings and no error',
      async (format, warnings) => {
        await seedMultiLineValues();
        const exported = await bottleSnapshot();
        const [file, filename] = await exportedFile(format);

        const preview = await request
          .post('/api/bottles/import/preview')
          .set(authHeader())
          .attach('file', file, filename);
        await prisma.bottle.deleteMany();
        const confirm = await request
          .post('/api/bottles/import/confirm')
          .set(authHeader())
          .send({ payload: preview.body.payload, resolutions: {} });

        expect(preview.body.errors).toEqual([]);
        expect(preview.body.warnings).toEqual(warnings);
        expect(preview.body.payload).not.toHaveProperty('warnings');
        expect(confirm.status).toBe(201);
        expect(await bottleSnapshot()).toEqual(exported);
      },
    );
  });
});

describe('POST /api/bottles/import/preview', () => {
  it('should return 401 without auth', async () => {
    const res = await request.post('/api/bottles/import/preview');
    expect(res.status).toBe(401);
  });

  it('should return 400 when no file is uploaded', async () => {
    const res = await request.post('/api/bottles/import/preview').set(authHeader());
    expect(res.status).toBe(400);
  });

  it('should return 400 for unsupported file format', async () => {
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from('whatever'), 'bottles.txt');
    expect(res.status).toBe(400);
  });

  it('should parse a JSON file and detect missing categories', async () => {
    const payload = {
      version: 1,
      categories: [
        {
          name: 'Rhum',
          type: 'SPIRIT',
          desiredStock: 2,
          minimumPercent: 30,
          nameTranslations: null,
        },
      ],
      bottles: [
        {
          name: 'Havana 7',
          categoryName: 'Rhum',
          capacityMl: 700,
          remainingPercent: 80,
          alcoholPercentage: 40,
          purchasePrice: 28,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 2,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(payload)), 'bottles.json');

    expect(res.status).toBe(200);
    expect(res.body.payload.bottles).toHaveLength(1);
    expect(res.body.categories[0].status).toBe('missing');
    expect(res.body.bottles[0].needsCategory).toBe(false);
    expect(res.body.bottles[0].potentialDuplicates).toHaveLength(0);
  });

  it('should detect matched categories', async () => {
    await seedCategory({ name: 'Rhum', type: 'SPIRIT' });
    const payload = {
      version: 1,
      categories: [
        {
          name: 'Rhum',
          type: 'SPIRIT',
          desiredStock: 1,
          minimumPercent: 30,
          nameTranslations: null,
        },
      ],
      bottles: [{ name: 'Havana', categoryName: 'Rhum', capacityMl: 700, quantity: 1 }],
    };
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(payload)), 'bottles.json');

    expect(res.status).toBe(200);
    expect(res.body.categories[0].status).toBe('matched');
    expect(res.body.categories[0].existingMatch.name).toBe('Rhum');
  });

  it('should detect potential duplicates of existing bottles', async () => {
    const cat = await seedCategory({ name: 'Vodka' });
    await seedBottle({ name: 'Absolut', categoryId: cat.id, capacityMl: 700 });

    const payload = {
      version: 1,
      categories: [
        {
          name: 'Vodka',
          type: 'SPIRIT',
          desiredStock: 1,
          minimumPercent: 30,
          nameTranslations: null,
        },
      ],
      bottles: [{ name: 'Absolut', categoryName: 'Vodka', capacityMl: 700, quantity: 1 }],
    };
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(payload)), 'bottles.json');

    expect(res.body.bottles[0].potentialDuplicates).toHaveLength(1);
    expect(res.body.bottles[0].potentialDuplicates[0].name).toBe('Absolut');
  });

  it('should flag bottles missing a category as needsCategory', async () => {
    const payload = {
      version: 1,
      bottles: [{ name: 'Mystery bottle', categoryName: '', capacityMl: 700, quantity: 1 }],
    };
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(payload)), 'bottles.json');

    expect(res.status).toBe(200);
    expect(res.body.bottles[0].needsCategory).toBe(true);
  });

  it('should parse a CSV file', async () => {
    const csv = [
      'name,categoryName,categoryType,capacityMl,quantity,remainingPercent,alcoholPercentage,purchasePrice,location,openedAt,isApero,isDigestif',
      'Havana 7,Rhum,SPIRIT,700,2,90,40,25,,,false,false',
      'Bombay,Gin,SPIRIT,750,1,100,47,30,Étagère 1,,true,false',
    ].join('\n');
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(csv), 'bottles.csv');

    expect(res.status).toBe(200);
    expect(res.body.payload.bottles).toHaveLength(2);
    expect(res.body.payload.bottles[0].quantity).toBe(2);
    expect(res.body.payload.bottles[1].isApero).toBe(true);
    expect(res.body.payload.bottles[1].location).toBe('Étagère 1');
    // Two distinct categories derived from rows
    expect(res.body.payload.categories).toHaveLength(2);
  });

  it('reads the accents of a CSV saved by Excel in Windows-1252', async () => {
    const csv = windows1252Bytes(
      "name;categoryName;capacityMl;location\r\nCrème;Liqueur à l'œuf;700;Cellier é 20 €\r\n",
    );
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', csv, 'bottles.csv');

    expect(res.status).toBe(200);
    expect(res.body.payload.bottles).toMatchObject([
      { name: 'Crème', categoryName: "Liqueur à l'œuf", location: 'Cellier é 20 €' },
    ]);
  });

  it('should reject a CSV missing required columns', async () => {
    const csv = 'name,foo\nHavana,bar';
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(csv), 'bottles.csv');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The CSV file must have a name column and a capacityMl column');
    expect(res.body.details).toEqual({ code: 'missingColumn', column: 'capacityMl' });
  });

  // JSON ignores the trailing spaces that bring the file to the size under test
  function importFileOf(size: number): Buffer {
    const payload = {
      version: 1,
      bottles: [{ name: 'Havana', categoryName: 'Rhum', capacityMl: 700, quantity: 1 }],
    };
    return Buffer.from(JSON.stringify(payload).padEnd(size, ' '));
  }

  it.each([
    ['one byte under the limit', MAX_BOTTLE_IMPORT_BYTES - 1],
    ['exactly the limit', MAX_BOTTLE_IMPORT_BYTES],
  ])('should read a file of %s', async (_case, size) => {
    const file = importFileOf(size);
    expect(file.length).toBe(size);

    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', file, 'bottles.json');

    expect(res.status).toBe(200);
    expect(res.body.payload.bottles).toHaveLength(1);
  });

  it('should answer 413 JSON for a file one byte over the limit', async () => {
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', importFileOf(MAX_BOTTLE_IMPORT_BYTES + 1), 'bottles.json');
    expect(res.status).toBe(413);
    expect(res.body.error).toBe('The file or request is too large');
  });

  it('should parse a ZIP containing bottles.csv and categories.csv', async () => {
    const bottlesCsv =
      'name,categoryName,categoryType,capacityMl,quantity\nHavana,Rhum,SPIRIT,700,1';
    const categoriesCsv =
      'name,type,desiredStock,minimumPercent\nRhum,SPIRIT,3,25\nGin,SPIRIT,2,30';
    const zip = new AdmZip();
    zip.addFile('bottles.csv', Buffer.from(bottlesCsv));
    zip.addFile('categories.csv', Buffer.from(categoriesCsv));

    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', zip.toBuffer(), 'bottles.zip');

    expect(res.status).toBe(200);
    expect(res.body.payload.bottles).toHaveLength(1);
    // categories.csv overrides — Rhum's desiredStock from the explicit file (3), plus Gin
    expect(res.body.payload.categories).toHaveLength(2);
    const categories: ImportCategoryRecord[] = res.body.payload.categories;
    const rhum = categories.find((c) => c.name === 'Rhum');
    expect(rhum?.desiredStock).toBe(3);
  });

  it('should reject a ZIP without bottles.csv or bottles.json', async () => {
    const zip = new AdmZip();
    zip.addFile('something_else.txt', Buffer.from('nope'));
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', zip.toBuffer(), 'bottles.zip');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'The ZIP archive must contain bottles.csv or bottles.json',
      details: { code: 'zipMissingBottles' },
    });
  });

  it('should refuse a ZIP whose categories.csv header has a misplaced quote, naming that file', async () => {
    const zip = new AdmZip();
    zip.addFile('bottles.csv', Buffer.from('name,capacityMl\nHavana,700'));
    zip.addFile('categories.csv', Buffer.from('"name,type\nRhum,SPIRIT'));
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .set('Accept-Language', 'fr')
      .attach('file', zip.toBuffer(), 'bottles.zip');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error:
        'Les noms de colonnes de categories.csv (sa première ligne) contiennent un guillemet mal placé',
      details: { code: 'malformedHeader', file: 'categories.csv' },
    });
  });

  it('should parse a CSV saved by Excel: BOM and semicolons', async () => {
    const csv = '\uFEFFname;categoryName;capacityMl;purchasePrice\r\nHavana 7;Rhum;700;25,90\r\n';
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(csv), 'bottles.csv');

    expect(res.status).toBe(200);
    expect(res.body.payload.bottles).toEqual([
      importRow({
        name: 'Havana 7',
        alcoholPercentage: null,
        purchasePrice: 25.9,
        location: null,
      }),
    ]);
    expect(res.body.errors).toEqual([]);
  });

  it('should leave out an invalid row, list it in errors and keep the others', async () => {
    const csv = 'name,categoryName,capacityMl\nNo capacity,Rhum,\nHavana,Rhum,700';
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(csv), 'bottles.csv');

    expect(res.status).toBe(200);
    expect(res.body.errors).toEqual([
      { source: 'bottles', line: 2, field: 'capacityMl', code: 'required', rowName: 'No capacity' },
    ]);
    expect(res.body.payload.bottles.map((b: { name: string }) => b.name)).toEqual(['Havana']);
    // The errors are not part of the payload sent back to /import/confirm
    expect(res.body.payload.errors).toBeUndefined();
  });

  it('should refuse a file of 2,001 rows with a translated 400', async () => {
    const rows = Array.from({ length: 2001 }, (_, i) => `Bottle ${i},Rhum,700`);
    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .set('Accept-Language', 'fr')
      .attach(
        'file',
        Buffer.from(['name,categoryName,capacityMl', ...rows].join('\n')),
        'bottles.csv',
      );

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      // The limit comes from the details, formatted for French (narrow no-break space)
      error: 'Le fichier a plus de 2 000 lignes : répartissez-le en plusieurs imports',
      details: { code: 'tooManyRows', max: 2000 },
    });
  });

  describe('opening dates typed in a spreadsheet', () => {
    const csvDated = (openedAt: string) =>
      Buffer.from(`name;categoryName;capacityMl;openedAt\nHavana;Rhum;700;${openedAt}`);

    it.each([
      ['fr', '2024-03-12'],
      ['fr-FR,fr;q=0.9', '2024-03-12'],
      ['en', '2024-12-03'],
      ['en-US', '2024-12-03'],
      ['en-GB', '2024-03-12'],
      ['en-gb', '2024-03-12'],
      // The language of the messages: the first one the app has
      ['de-DE, fr;q=0.5', '2024-03-12'],
    ])('should read 12/03/2024 with Accept-Language %s as %s', async (language, expected) => {
      const res = await request
        .post('/api/bottles/import/preview')
        .set(authHeader())
        .set('Accept-Language', language)
        .attach('file', csvDated('12/03/2024'), 'bottles.csv');

      expect(res.status).toBe(200);
      expect(res.body.errors).toEqual([]);
      expect(res.body.payload.bottles[0].openedAt).toBe(expected);
    });

    it('should read the date as US English without Accept-Language', async () => {
      const res = await request
        .post('/api/bottles/import/preview')
        .set(authHeader())
        .attach('file', csvDated('12/03/2024'), 'bottles.csv');
      expect(res.body.payload.bottles[0].openedAt).toBe('2024-12-03');
    });

    it('should list a date that does not exist in errors', async () => {
      const res = await request
        .post('/api/bottles/import/preview')
        .set(authHeader())
        .set('Accept-Language', 'fr')
        .attach('file', csvDated('31/02/2024'), 'bottles.csv');

      expect(res.body.payload.bottles).toEqual([]);
      expect(res.body.errors).toEqual([
        {
          source: 'bottles',
          line: 2,
          field: 'openedAt',
          code: 'invalidDate',
          rowName: 'Havana',
          value: '31/02/2024',
        },
      ]);
    });

    it('should save the date read in French once confirmed', async () => {
      await seedCategory({ name: 'Rhum' });
      const preview = await request
        .post('/api/bottles/import/preview')
        .set(authHeader())
        .set('Accept-Language', 'fr')
        .attach('file', csvDated('25/03/2024'), 'bottles.csv');
      const confirm = await request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .send({ payload: preview.body.payload, resolutions: {} });

      expect(confirm.status).toBe(201);
      const [bottle] = await prisma.bottle.findMany();
      expect(bottle.openedAt?.toISOString()).toBe('2024-03-25T00:00:00.000Z');
    });
  });

  it('should list the existing duplicates of each row, whatever the case', async () => {
    const rhum = await seedCategory({ name: 'Rhum' });
    await seedBottle({ name: 'HAVANA', categoryId: rhum.id, capacityMl: 700 });
    await seedBottle({ name: 'havana', categoryId: rhum.id, capacityMl: 700 });
    await seedBottle({ name: 'Havana', categoryId: rhum.id, capacityMl: 1000 });
    const payload = {
      version: 1,
      bottles: [importRow({ categoryName: 'rhum' }), importRow({ name: 'Diplomatico' })],
    };

    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(payload)), 'bottles.json');

    expect(res.body.bottles[0].potentialDuplicates.map((d: { name: string }) => d.name)).toEqual([
      'HAVANA',
      'havana',
    ]);
    expect(res.body.bottles[1].potentialDuplicates).toEqual([]);
  });

  // Category names are compared ignoring case and Unicode form (C-65)
  it.each([
    ['decomposed, the existing one composed', 'CRE\u0300ME', 'Cr\u00E8me'],
    ['composed, the existing one decomposed', 'CR\u00C8ME', 'Cre\u0300me'],
  ])(
    'should list a duplicate whose category is written %s',
    async (_case, fileCategory, existingCategory) => {
      const cream = await seedCategory({ name: existingCategory });
      await seedBottle({ name: 'Lejay', categoryId: cream.id, capacityMl: 700 });
      const payload = {
        version: 1,
        bottles: [importRow({ name: 'Lejay', categoryName: fileCategory })],
      };

      const res = await request
        .post('/api/bottles/import/preview')
        .set(authHeader())
        .attach('file', Buffer.from(JSON.stringify(payload)), 'bottles.json');

      expect(res.body.bottles[0].potentialDuplicates.map((d: { name: string }) => d.name)).toEqual([
        'Lejay',
      ]);
    },
  );
});

describe('bottle import duplicate warnings', () => {
  it.each([false, true])(
    'keeps pipes inside bottle and category names distinct (real duplicate in stock: %s)',
    async (hasDuplicate) => {
      const source = await seedCategory({ name: 'Y' });
      const target = await seedCategory({ name: 'X|500|Y' });
      await seedBottle({ name: 'Crème|700|X', capacityMl: 500, categoryId: source.id });
      const duplicate = hasDuplicate
        ? await seedBottle({ name: 'Crème', capacityMl: 700, categoryId: target.id })
        : null;
      const name = 'CRE\u0300ME';
      const bottles = [importRow({ name, capacityMl: 700, categoryName: target.name })];
      const preview = await previewFile(Buffer.from(JSON.stringify({ version: 1, bottles })));
      const res = await request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .send({ payload: preview.payload });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        created: { bottles: 1 },
        duplicatesCreated: hasDuplicate ? 1 : 0,
        skippedNoCategory: 0,
      });
      expect(await prisma.bottle.count({ where: { name, categoryId: target.id } })).toBe(1);
      expect(preview.bottles[0].potentialDuplicates).toEqual(
        duplicate ? [expect.objectContaining({ id: duplicate.id, name: duplicate.name })] : [],
      );
    },
  );

  it.each(['json', 'zip'])('counts copies of stock, not repeats in the %s file', async (format) => {
    const rum = await seedCategory({ name: 'Rhum' });
    const stock = await seedBottle({ name: 'HAVANA', categoryId: rum.id });
    const bottles = [
      importRow({ quantity: 2 }),
      importRow({ name: 'New' }),
      importRow({ name: 'NEW' }),
      importRow({ quantity: 4 }),
      importRow({ categoryName: '', quantity: 3 }),
      importRow({ categoryName: 'Unknown' }),
    ];
    const json = Buffer.from(JSON.stringify({ version: 1, bottles }));
    const archive = new AdmZip();
    archive.addFile('bottles.json', json);
    const preview = await previewFile(
      format === 'zip' ? archive.toBuffer() : json,
      `bottles.${format}`,
    );
    expect(preview.bottles.map((row) => row.potentialDuplicates.map((b) => b.id))).toEqual([
      [stock.id],
      [],
      [],
      [stock.id],
      [],
      [],
    ]);

    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({
        payload: preview.payload,
        resolutions: {
          bottles: { 3: { action: 'skip' }, 5: { action: 'import', categoryId: rum.id } },
        },
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      created: { bottles: 5 },
      duplicatesCreated: 3,
      skippedNoCategory: 1,
    });
    expect((await prisma.bottle.findMany({ orderBy: { id: 'asc' } })).map((b) => b.name)).toEqual([
      'HAVANA',
      'Havana',
      'Havana',
      'New',
      'NEW',
      'Havana',
    ]);
  });

  it.each([
    ['Crème', 'CRE\u0300ME'],
    ['Cre\u0300me', 'CRÈME'],
  ])(
    'warns about %s in stock without merging or rewriting the imported bottles',
    async (stored, name) => {
      const rum = await seedCategory({ name: 'Rhum' });
      const stock = await seedBottle({ name: stored, categoryId: rum.id });
      const bottles = [importRow({ name, quantity: 2 }), importRow({ name: 'Creme' })];
      const preview = await previewFile(Buffer.from(JSON.stringify({ version: 1, bottles })));
      const res = await request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .send({ payload: preview.payload });

      expect(res.status).toBe(201);
      expect
        .soft(preview.bottles.map((row) => row.potentialDuplicates.map((b) => b.id)))
        .toEqual([[stock.id], []]);
      expect
        .soft(res.body)
        .toEqual({ created: { bottles: 3 }, duplicatesCreated: 2, skippedNoCategory: 0 });
      expect((await prisma.bottle.findMany({ orderBy: { id: 'asc' } })).map((b) => b.name)).toEqual(
        [stored, name, name, 'Creme'],
      );
    },
  );
});

describe('POST /api/bottles/import/confirm', () => {
  it('should return 401 without auth', async () => {
    const res = await request.post('/api/bottles/import/confirm').send({});
    expect(res.status).toBe(401);
  });

  it('should return 400 for invalid payload version', async () => {
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload: { version: 99, bottles: [] } });
    expect(res.status).toBe(400);
  });

  it('should return 400 for an invalid openedAt and create nothing', async () => {
    await seedCategory({ name: 'Rhum' });
    const payload = { version: 1, bottles: [importRow(), importRow({ openedAt: 'abc' })] };

    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload });

    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.payload.bottles.1.openedAt');
    expect(await prisma.bottle.count()).toBe(0);
  });

  describe('validation details', () => {
    async function stock() {
      return {
        bottles: await prisma.bottle.findMany({ orderBy: { id: 'asc' } }),
        categories: await prisma.category.findMany({ orderBy: { id: 'asc' } }),
      };
    }

    async function expectRefusal(body: object, paths: string[], language: string) {
      const rum = await seedCategory({ name: 'Rhum' });
      await seedBottle({ categoryId: rum.id });
      const before = await stock();

      const res = await request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .set('Accept-Language', language)
        .send(body);

      expect(res.status).toBe(400);
      expect(await stock()).toEqual(before);
      expect(res.body.error).toBe(language === 'fr' ? 'Erreur de validation' : 'Validation error');
      expect(res.body.details).toHaveLength(paths.length);
      expect(res.body.details).toEqual(
        paths.map((path) => ({ path, code: 'too_small', message: expect.any(String) })),
      );
    }

    describe.each([
      { kind: 'bottles', choice: { action: 'import', categoryId: 0 }, field: 'categoryId' },
      {
        kind: 'categories',
        choice: { action: 'use_existing', existingId: 0 },
        field: 'existingId',
      },
    ])('resolutions.$kind', ({ kind, choice, field }) => {
      it.each([
        [19, 19, 'en'],
        [20, 20, 'fr'],
        [21, 20, 'en'],
        [21, 20, 'fr'],
      ] as const)(
        'for %i invalid choices, reports %i issues in %s',
        async (count, reported, language) => {
          const keys = Array.from({ length: count }, (_, i) =>
            kind === 'bottles' ? String(i) : `category${i}`,
          );
          const resolutions = { [kind]: Object.fromEntries(keys.map((key) => [key, choice])) };
          const payload = { version: 1, bottles: keys.map(() => importRow()) };
          const paths = keys
            .slice(0, reported)
            .map((key) => `body.resolutions.${kind}.${key}.${field}`);

          await expectRefusal({ payload, resolutions }, paths, language);
        },
      );
    });

    it('still rejects an invalid choice after 20 valid ones', async () => {
      const bottles = Array.from({ length: 21 }, () => importRow());
      const choices = bottles.map((_, i) => [i, { action: 'import' }]);
      const resolutions = {
        bottles: { ...Object.fromEntries(choices), 20: { action: 'import', categoryId: 0 } },
      };
      await expectRefusal(
        { payload: { version: 1, bottles }, resolutions },
        ['body.resolutions.bottles.20.categoryId'],
        'en',
      );
    });

    it('shares the limit between rows and both kinds of resolution in validation order', async () => {
      const rows = Array.from({ length: 19 }, () => importRow());
      const payload = {
        version: 1,
        bottles: [...rows, importRow({ quantity: 0 }), importRow({ categoryName: 'Gin' })],
      };
      const resolutions = {
        bottles: Object.fromEntries(rows.map((_, i) => [i, { action: 'import', categoryId: 0 }])),
        categories: {
          gin: { action: 'create', data: { name: 'Gin' } },
          rhum: { action: 'use_existing', existingId: 0 },
        },
      };

      await expectRefusal(
        { payload, resolutions },
        [
          'body.payload.bottles.19.quantity',
          'body.resolutions.categories.rhum.existingId',
          ...rows.slice(0, 18).map((_, i) => `body.resolutions.bottles.${i}.categoryId`),
        ],
        'en',
      );
    });
  });

  it('applies a category choice for every row at the import limit', async () => {
    const rum = await seedCategory({ name: 'Rhum' });
    // Without its choice a row has no category and would be skipped.
    const bottles = Array.from({ length: MAX_IMPORT_ROWS }, () => importRow({ categoryName: '' }));
    const choices = bottles.map((_, i) => [i, { action: 'import', categoryId: rum.id }]);
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({
        payload: { version: 1, bottles },
        resolutions: { bottles: Object.fromEntries(choices) },
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      created: { bottles: MAX_IMPORT_ROWS },
      duplicatesCreated: 0,
      skippedNoCategory: 0,
    });
    expect(await prisma.bottle.count({ where: { categoryId: rum.id } })).toBe(MAX_IMPORT_ROWS);
  });

  it('should refuse rows that would create more than 2,000 bottles', async () => {
    await seedCategory({ name: 'Rhum' });
    const payload = {
      version: 1,
      bottles: Array.from({ length: 41 }, () => importRow({ quantity: 50 })),
    };

    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload });

    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.payload.bottles');
    expect(await prisma.bottle.count()).toBe(0);
  });

  it.each([1000, 2000])(
    'should import %i bottles sent in a body over 100 kB, in under 5 s',
    async (count) => {
      await seedCategory({ name: 'Rhum' });
      const payload = {
        version: 1,
        bottles: Array.from({ length: count }, (_, i) =>
          importRow({ name: `Bottle ${i}`, isApero: i % 2 === 0 }),
        ),
      };
      const body = JSON.stringify({ payload, resolutions: {} });
      // Over the 100 kB of the global JSON parser: this request needs the route's own limit
      expect(body.length).toBeGreaterThan(200 * 1024);

      const start = Date.now();
      const res = await request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .set('Content-Type', 'application/json')
        .send(body);
      const elapsedMs = Date.now() - start;

      expect(res.status).toBe(201);
      expect(res.body.created.bottles).toBe(count);
      expect(elapsedMs).toBeLessThan(5000);
      expect(await prisma.bottle.count()).toBe(count);
      const aperitifs = await findSystemMenu('aperitifs');
      expect(await prisma.menuBottle.count({ where: { menuId: aperitifs.id } })).toBe(count / 2);
    },
  );

  it('should return 400 for remainingPercent above 100 and create nothing', async () => {
    await seedCategory({ name: 'Rhum' });
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Havana',
          categoryName: 'Rhum',
          capacityMl: 700,
          remainingPercent: 150,
          alcoholPercentage: 40,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: {} });

    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.payload.bottles.0.remainingPercent');
    expect(await prisma.bottle.count()).toBe(0);
  });

  it('should name a created category after its key when the admin clears the name', async () => {
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Havana',
          categoryName: 'Rhum',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: null,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({
        payload,
        resolutions: { categories: { rhum: { action: 'create', data: { name: '' } } } },
      });

    expect(res.status).toBe(201);
    expect(res.body.created.bottles).toBe(1);
    const category = await prisma.category.findUniqueOrThrow({ where: { name: 'rhum' } });
    expect(await prisma.bottle.count({ where: { categoryId: category.id } })).toBe(1);
  });

  it('should create bottles using an existing category', async () => {
    const cat = await seedCategory({ name: 'Rhum', type: 'SPIRIT' });
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Havana',
          categoryName: 'Rhum',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: 40,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: {} });

    expect(res.status).toBe(201);
    expect(res.body.created.bottles).toBe(1);
    const inDb = await prisma.bottle.findMany();
    expect(inDb).toHaveLength(1);
    expect(inDb[0].categoryId).toBe(cat.id);
  });

  it('should create a new category and then the bottle', async () => {
    const payload = {
      version: 1,
      categories: [
        {
          name: 'NewCat',
          type: 'SPIRIT',
          desiredStock: 2,
          minimumPercent: 20,
          nameTranslations: null,
        },
      ],
      bottles: [
        {
          name: 'NewBottle',
          categoryName: 'NewCat',
          capacityMl: 500,
          remainingPercent: 100,
          alcoholPercentage: null,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const resolutions = {
      categories: {
        newcat: {
          action: 'create',
          data: { name: 'NewCat', type: 'SPIRIT', desiredStock: 2, minimumPercent: 20 },
        },
      },
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions });

    expect(res.status).toBe(201);
    const cats = await prisma.category.findMany({ where: { name: 'NewCat' } });
    expect(cats).toHaveLength(1);
    expect(cats[0].desiredStock).toBe(2);
    const bottles = await prisma.bottle.findMany();
    expect(bottles).toHaveLength(1);
    expect(bottles[0].categoryId).toBe(cats[0].id);
  });

  it('should multiply bottle creation by quantity field', async () => {
    await seedCategory({ name: 'Beer' });
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Heineken',
          categoryName: 'Beer',
          capacityMl: 330,
          remainingPercent: 100,
          alcoholPercentage: 5,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 6,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: {} });

    expect(res.body.created.bottles).toBe(6);
    const bottles = await prisma.bottle.findMany();
    expect(bottles).toHaveLength(6);
  });

  it('should reject a quantity above 50, which the preview never produces', async () => {
    await seedCategory({ name: 'Beer' });
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Stout',
          categoryName: 'Beer',
          capacityMl: 330,
          remainingPercent: 100,
          alcoholPercentage: null,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 999,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: {} });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.payload.bottles.0.quantity');
    expect(await prisma.bottle.count()).toBe(0);
  });

  it('should honor skip action on a bottle resolution', async () => {
    await seedCategory({ name: 'Rhum' });
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Keep',
          categoryName: 'Rhum',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: null,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
        {
          name: 'Drop',
          categoryName: 'Rhum',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: null,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const resolutions = { bottles: { '1': { action: 'skip' } } };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions });

    expect(res.body.created.bottles).toBe(1);
    const bottles = await prisma.bottle.findMany();
    expect(bottles.map((b) => b.name)).toEqual(['Keep']);
  });

  it('should let resolution override missing categoryName', async () => {
    const cat = await seedCategory({ name: 'Rhum' });
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Orphan',
          categoryName: '',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: null,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const resolutions = { bottles: { '0': { action: 'import', categoryName: 'Rhum' } } };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions });

    expect(res.body.created.bottles).toBe(1);
    const bottles = await prisma.bottle.findMany();
    expect(bottles[0].categoryId).toBe(cat.id);
    expect(res.body.skippedNoCategory).toBe(0);
  });

  it('should skip a bottle when no category can be resolved', async () => {
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Orphan',
          categoryName: '',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: null,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: {} });

    expect(res.body.created.bottles).toBe(0);
    expect(res.body.skippedNoCategory).toBe(1);
  });

  it('should count duplicates created when bottles match existing ones', async () => {
    const cat = await seedCategory({ name: 'Vodka' });
    await seedBottle({ name: 'Absolut', categoryId: cat.id, capacityMl: 700 });

    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Absolut',
          categoryName: 'Vodka',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: 40,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 2,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: {} });

    expect(res.body.created.bottles).toBe(2);
    expect(res.body.duplicatesCreated).toBe(2);
  });

  it('should add imported isApero bottles to the aperitifs menu', async () => {
    await seedCategory({ name: 'Apero' });
    const payload = {
      version: 1,
      categories: [],
      bottles: [
        {
          name: 'Campari',
          categoryName: 'Apero',
          capacityMl: 700,
          remainingPercent: 100,
          alcoholPercentage: 25,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: true,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: {} });
    expect(res.status).toBe(201);

    const aperoMenu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const mb = await prisma.menuBottle.findFirst({ where: { menuId: aperoMenu!.id } });
    expect(mb).not.toBeNull();
  });

  it('should auto-create a missing CategoryType when creating a category', async () => {
    const payload = {
      version: 1,
      categories: [
        {
          name: 'CustomCat',
          type: 'BITTER',
          desiredStock: 1,
          minimumPercent: 30,
          nameTranslations: null,
        },
      ],
      bottles: [
        {
          name: 'Angostura',
          categoryName: 'CustomCat',
          capacityMl: 200,
          remainingPercent: 100,
          alcoholPercentage: 44,
          purchasePrice: null,
          location: null,
          openedAt: null,
          isApero: false,
          isDigestif: false,
          quantity: 1,
        },
      ],
    };
    const resolutions = {
      categories: {
        customcat: {
          action: 'create',
          data: { name: 'CustomCat', type: 'BITTER', desiredStock: 1, minimumPercent: 30 },
        },
      },
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions });

    expect(res.status).toBe(201);
    const types = await prisma.categoryType.findMany({ where: { name: 'BITTER' } });
    expect(types).toHaveLength(1);
  });

  it('should collapse the inner spaces of a type it creates', async () => {
    const payload = {
      version: 1,
      categories: [],
      bottles: [{ name: 'Angostura', categoryName: 'CustomCat', capacityMl: 200 }],
    };
    const resolutions = {
      categories: {
        customcat: { action: 'create', data: { name: 'CustomCat', type: 'AROMATIC   BITTER' } },
      },
    };
    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions });

    expect(res.status).toBe(201);
    const category = await prisma.category.findUniqueOrThrow({ where: { name: 'CustomCat' } });
    expect(category.type).toBe('AROMATIC BITTER');
    expect(
      await prisma.categoryType.findUnique({ where: { name: 'AROMATIC   BITTER' } }),
    ).toBeNull();
  });

  // Data older than v1.9.0 can hold ' SPIRIT ' next to 'SPIRIT': the wizard lists both, and the
  // category goes under the one picked, as when it is created by hand (C-57)
  describe('type picked for a category to create', () => {
    /** Imports one bottle per category, each category created under the type given. */
    function importUnderTypes(typesByCategory: Record<string, string>) {
      const names = Object.keys(typesByCategory);
      const payload = {
        version: 1,
        bottles: names.map((categoryName) =>
          importRow({ name: `${categoryName} bottle`, categoryName }),
        ),
      };
      const categories = Object.fromEntries(
        names.map((name) => [
          name.toLowerCase(),
          { action: 'create', data: { name, type: typesByCategory[name] } },
        ]),
      );
      return request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .send({ payload, resolutions: { categories } });
    }

    async function typeOf(categoryName: string) {
      return (await prisma.category.findUniqueOrThrow({ where: { name: categoryName } })).type;
    }

    it('should keep an existing type with surrounding spaces, and create no type', async () => {
      await prisma.categoryType.create({ data: { name: ' RUM ', color: 'red' } });
      const typeCount = await prisma.categoryType.count();

      const res = await importUnderTypes({ Rhum: ' RUM ' });

      expect(res.status).toBe(201);
      expect(await typeOf('Rhum')).toBe(' RUM ');
      expect(await prisma.categoryType.count()).toBe(typeCount);
    });

    it("should file each category under the type picked when ' SPIRIT ' and 'SPIRIT' both exist", async () => {
      await prisma.categoryType.create({ data: { name: ' SPIRIT ', color: 'red' } });
      const typesBefore = await prisma.categoryType.findMany({ orderBy: { name: 'asc' } });

      const res = await importUnderTypes({ Rhum: ' SPIRIT ', Gin: 'SPIRIT' });

      expect(res.status).toBe(201);
      expect(await typeOf('Rhum')).toBe(' SPIRIT ');
      expect(await typeOf('Gin')).toBe('SPIRIT');
      expect(await prisma.categoryType.findMany({ orderBy: { name: 'asc' } })).toEqual(typesBefore);
    });

    it('should trim and collapse a new type, created in gray', async () => {
      const res = await importUnderTypes({ Rhum: ' rum  x ' });

      expect(res.status).toBe(201);
      expect(await typeOf('Rhum')).toBe('rum x');
      expect(await prisma.categoryType.findUnique({ where: { name: 'rum x' } })).toEqual({
        name: 'rum x',
        nameTranslations: null,
        color: 'gray',
      });
    });

    it.each([
      ['a blank new type', '   '],
      ['a new type of invisible characters', '\u200B\u00AD'],
      ['a new type of blank characters', '\u2800 \u3164'],
      // A category needs a type, even when a type has the empty name: the category form refuses it too
      ['the empty name, even when a type has it', ''],
    ])(
      'should return 400 for %s, pointing at its resolution, and import nothing',
      async (_case, type) => {
        // A blank new type is refused, and the empty name even when a type has it
        await prisma.categoryType.create({ data: { name: '', color: 'red' } });
        const typeCount = await prisma.categoryType.count();

        const res = await importUnderTypes({ Rhum: type });

        expect(res.status).toBe(400);
        expect(res.body.details).toMatchObject([
          { path: 'body.resolutions.categories.rhum.data.type', code: 'too_small' },
        ]);
        expect(await prisma.category.count()).toBe(0);
        expect(await prisma.bottle.count()).toBe(0);
        expect(await prisma.categoryType.count()).toBe(typeCount);
      },
    );
  });
});

describe('bottle menus', () => {
  async function bottleIdsOf(menuId: number): Promise<number[]> {
    const entries = await prisma.menuBottle.findMany({
      where: { menuId },
      orderBy: { position: 'asc' },
    });
    return entries.map((entry) => entry.bottleId);
  }

  /**
   * Sends a valid request while every insertion into a menu fails, as a failing sync would,
   * and checks that the request failed in the sync.
   */
  async function sendWithFailingMenuSync(
    send: () => Promise<{ status: number; body: { details?: unknown } }>,
  ) {
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_menu_sync BEFORE INSERT ON MenuBottle BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`,
    );
    try {
      const res = await send();
      // Prisma reports a trigger abort as a foreign key violation (P2003), answered 400
      // without details; a validation error would list its details[]
      expect(res.status).toBe(400);
      expect(res.body.details).toBeUndefined();
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_menu_sync');
    }
  }

  function importPayload(bottles: { name: string; isApero: boolean; quantity?: number }[]) {
    return {
      version: 1,
      categories: [],
      bottles: bottles.map(({ name, isApero, quantity = 1 }) => ({
        name,
        categoryName: 'Apero',
        capacityMl: 700,
        remainingPercent: 100,
        alcoholPercentage: null,
        purchasePrice: null,
        location: null,
        openedAt: null,
        isApero,
        isDigestif: false,
        quantity,
      })),
    };
  }

  it('should keep a bottle emptied without its flags in its menus', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const personal = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    await addBottleToMenu(aperitifs.id, bottle.id);
    await addBottleToMenu(personal.id, bottle.id);

    const res = await request
      .put(`/api/bottles/${bottle.id}`)
      .set(authHeader())
      .send({ remainingPercent: 0 });

    expect(res.status).toBe(200);
    expect(await bottleIdsOf(aperitifs.id)).toEqual([bottle.id]);
    expect(await bottleIdsOf(personal.id)).toEqual([bottle.id]);
  });

  it('should keep the place, section and hidden state of a bottle emptied then refilled', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const personal = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    for (const menu of [aperitifs, personal]) {
      const section = await seedMenuSection(menu.id, { name: 'Bitters' });
      await addBottleToMenu(menu.id, bottle.id, {
        position: 2,
        isHidden: true,
        menuSectionId: section.id,
      });
    }
    const before = await prisma.menuBottle.findMany({
      where: { bottleId: bottle.id },
      orderBy: { menuId: 'asc' },
    });

    for (const remainingPercent of [0, 100]) {
      await request
        .put(`/api/bottles/${bottle.id}`)
        .set(authHeader())
        .send({ remainingPercent, isApero: true, isDigestif: false });
    }

    const after = await prisma.menuBottle.findMany({
      where: { bottleId: bottle.id },
      orderBy: { menuId: 'asc' },
    });
    expect(after).toEqual(before);
  });

  it('should remove an unchecked bottle from every APEROS menu, not from the digestifs', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const digestifs = await findSystemMenu('digestifs');
    const personal = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true, isDigestif: true });
    await addBottleToMenu(aperitifs.id, bottle.id);
    await addBottleToMenu(digestifs.id, bottle.id);
    await addBottleToMenu(personal.id, bottle.id);

    await request.put(`/api/bottles/${bottle.id}`).set(authHeader()).send({ isApero: false });

    expect(await bottleIdsOf(aperitifs.id)).toEqual([]);
    expect(await bottleIdsOf(personal.id)).toEqual([]);
    expect(await bottleIdsOf(digestifs.id)).toEqual([bottle.id]);
  });

  it('should delete the exclusions of a deleted bottle', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, bottle.id);

    const res = await request.delete(`/api/bottles/${bottle.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(await prisma.menuBottleExclusion.count()).toBe(0);
  });

  it('should delete the exclusions of a deleted menu', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, bottle.id);

    // The API refuses to delete a system menu: this checks the database cascade
    await prisma.menu.delete({ where: { id: aperitifs.id } });

    expect(await prisma.menuBottleExclusion.count()).toBe(0);
  });

  it('should add imported bottles to the aperitifs menu only, not to a personal one', async () => {
    await seedCategory({ name: 'Apero' });
    const aperitifs = await findSystemMenu('aperitifs');
    const personal = await seedMenu({ type: 'APEROS' });

    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({
        payload: importPayload([
          { name: 'Aperol', isApero: true, quantity: 2 },
          { name: 'Lillet', isApero: true },
        ]),
        resolutions: {},
      });

    expect(res.status).toBe(201);
    expect(await bottleIdsOf(aperitifs.id)).toHaveLength(3);
    expect(await bottleIdsOf(personal.id)).toEqual([]);
  });

  it('should keep the bottles already in the menus on import, unchecked or excluded ones included', async () => {
    await seedCategory({ name: 'Apero' });
    const aperitifs = await findSystemMenu('aperitifs');
    const digestifs = await findSystemMenu('digestifs');
    const personal = await seedMenu({ type: 'APEROS' });
    const section = await seedMenuSection(aperitifs.id, { name: 'Bitters' });
    // Put in the menus by hand in v1.11, without the box checked
    const handAdded = await seedBottle({ name: 'Hand added' });
    await addBottleToMenu(aperitifs.id, handAdded.id, {
      position: 0,
      isHidden: true,
      menuSectionId: section.id,
    });
    await addBottleToMenu(digestifs.id, handAdded.id);
    await addBottleToMenu(personal.id, handAdded.id);
    const excluded = await seedBottle({ name: 'Excluded', isApero: true });
    await excludeBottleFromMenu(aperitifs.id, excluded.id);
    const before = await prisma.menuBottle.findMany({ orderBy: { id: 'asc' } });

    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload: importPayload([{ name: 'Aperol', isApero: true }]), resolutions: {} });

    expect(res.status).toBe(201);
    const after = await prisma.menuBottle.findMany({ orderBy: { id: 'asc' } });
    expect(after.slice(0, before.length)).toEqual(before);
    const imported = await prisma.bottle.findFirstOrThrow({ where: { name: 'Aperol' } });
    expect(after.slice(before.length)).toEqual([
      expect.objectContaining({
        menuId: aperitifs.id,
        bottleId: imported.id,
        position: 1,
        menuSectionId: null,
        isHidden: false,
      }),
    ]);
    expect(await prisma.menuBottleExclusion.findMany()).toEqual([
      expect.objectContaining({ bottleId: excluded.id }),
    ]);
  });

  it('should give the same menus whatever the route: POST, PUT, import or sync', async () => {
    const category = await seedCategory({ name: 'Apero' });
    const aperitifs = await findSystemMenu('aperitifs');
    const excluded = await seedBottle({ name: 'Excluded', categoryId: category.id, isApero: true });
    await excludeBottleFromMenu(aperitifs.id, excluded.id);

    const posted = await request.post('/api/bottles').set(authHeader()).send({
      name: 'Posted',
      categoryId: category.id,
      capacityMl: 700,
      remainingPercent: 0,
      isApero: true,
    });
    const edited = await seedBottle({ name: 'Edited', categoryId: category.id });
    await request
      .put(`/api/bottles/${edited.id}`)
      .set(authHeader())
      .send({ isApero: true, remainingPercent: 0 });
    await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload: importPayload([{ name: 'Imported', isApero: true }]), resolutions: {} });
    await request.put(`/api/bottles/${excluded.id}`).set(authHeader()).send({ isApero: true });
    const viaRoutes = await bottleIdsOf(aperitifs.id);

    const sync = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/sync`)
      .set(authHeader());

    expect(sync.body).toMatchObject({ added: 0, removed: 0 });
    expect(viaRoutes).toHaveLength(3);
    expect(viaRoutes).toContain(posted.body.id);
    expect(viaRoutes).toContain(edited.id);
    expect(viaRoutes).not.toContain(excluded.id);
  });

  it('should not create the bottle when the menu sync fails', async () => {
    const category = await seedCategory();
    await sendWithFailingMenuSync(() =>
      request.post('/api/bottles').set(authHeader()).send({
        name: 'Aperol',
        categoryId: category.id,
        capacityMl: 700,
        isApero: true,
        quantity: 2,
      }),
    );
    expect(await prisma.bottle.count()).toBe(0);
  });

  it('should not update the bottle when the menu sync fails', async () => {
    const bottle = await seedBottle({ name: 'Old name' });
    await sendWithFailingMenuSync(() =>
      request
        .put(`/api/bottles/${bottle.id}`)
        .set(authHeader())
        .send({ name: 'New name', isApero: true }),
    );
    expect(await prisma.bottle.findUniqueOrThrow({ where: { id: bottle.id } })).toMatchObject({
      name: 'Old name',
      isApero: false,
    });
  });

  it('should roll back the new type, category and bottles when the menu sync fails', async () => {
    await sendWithFailingMenuSync(() =>
      request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .send({
          payload: importPayload([{ name: 'Aperol', isApero: true }]),
          resolutions: { categories: { apero: { action: 'create', data: { type: 'BITTER' } } } },
        }),
    );
    expect(await prisma.categoryType.findUnique({ where: { name: 'BITTER' } })).toBeNull();
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.bottle.count()).toBe(0);
  });
});

// The routes refuse a second category that differs only by case (C-07): the import uses the
// existing one instead of creating it (C-19). Older data may still hold 'Rhum' next to 'RHUM'.
describe('POST /api/bottles/import - categories that exist ignoring case', () => {
  function previewOf(categoryName: string) {
    const file = {
      version: 1,
      categories: [
        {
          name: categoryName,
          type: 'SPIRIT',
          desiredStock: 1,
          minimumPercent: 30,
          nameTranslations: null,
        },
      ],
      bottles: [{ name: 'Havana', categoryName, capacityMl: 700, quantity: 1 }],
    };
    return request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(file)), 'bottles.json');
  }

  function confirm(
    bottles: Record<string, unknown>[],
    categories: Record<string, unknown> = {},
    rows: Record<string, unknown> = {},
  ) {
    const payload = { version: 1, categories: [], bottles: bottles.map(importRow) };
    return request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: { categories, bottles: rows } });
  }

  async function bottleCategoryIds() {
    return (await prisma.bottle.findMany({ orderBy: { id: 'asc' } })).map(
      (bottle) => bottle.categoryId,
    );
  }

  it('should match the exact category before the others equal ignoring case', async () => {
    await seedCategory({ name: 'Rhum' });
    const lowerRhum = await seedCategory({ name: 'rhum' });

    const res = await previewOf('rhum');

    expect(res.body.categories[0]).toMatchObject({
      status: 'matched',
      existingMatch: { id: lowerRhum.id, name: 'rhum' },
    });
  });

  it('should list the categories a name could mean when several are equal ignoring case and none exactly', async () => {
    const rhum = await seedCategory({ name: 'Rhum', desiredStock: 3 });
    const upperRhum = await seedCategory({ name: 'RHUM' });

    const res = await previewOf('rhum');

    expect(res.body.categories[0]).toEqual({
      ref: expect.objectContaining({ name: 'rhum' }),
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [
        { id: rhum.id, name: 'Rhum', type: 'SPIRIT', desiredStock: 3 },
        { id: upperRhum.id, name: 'RHUM', type: 'SPIRIT', desiredStock: 1 },
      ],
    });
  });

  it('should flag a category several hold ignoring case that only the rows of a JSON file name', async () => {
    await seedCategory({ name: 'Rhum' });
    await seedCategory({ name: 'RHUM' });
    const file = {
      version: 1,
      bottles: [{ name: 'Havana', categoryName: 'rhum', capacityMl: 700 }],
    };

    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(file)), 'bottles.json');

    expect(res.body.categories).toEqual([
      expect.objectContaining({
        ref: expect.objectContaining({ name: 'rhum' }),
        status: 'ambiguous',
      }),
    ]);
  });

  it.each([
    ['in another case', 'rhum'],
    ['exactly', 'Rhum'],
  ])(
    'should put the bottles in a category to create that exists %s, with its own type',
    async (_case, name) => {
      const rhum = await seedCategory({ name: 'Rhum', type: 'SPIRIT' });
      const typeCount = await prisma.categoryType.count();

      const res = await confirm([{ categoryName: name }], {
        [name.toLowerCase()]: { action: 'create', data: { name, type: 'NEW TYPE' } },
      });

      expect(res.status).toBe(201);
      expect(await bottleCategoryIds()).toEqual([rhum.id]);
      expect(await prisma.category.findMany({ select: { name: true, type: true } })).toEqual([
        { name: 'Rhum', type: 'SPIRIT' },
      ]);
      expect(await prisma.categoryType.count()).toBe(typeCount);
    },
  );

  // A name pasted from a macOS file name can hold decomposed accents (C-65)
  it('should match a category whose name is stored in the other Unicode form', async () => {
    const cream = await seedCategory({ name: 'Cr\u00E8me' });

    const res = await previewOf('Cre\u0300me');

    expect(res.body.categories[0]).toMatchObject({
      status: 'matched',
      existingMatch: { id: cream.id },
    });
  });

  it('should put the bottles of a decomposed category to create in the composed one', async () => {
    const cream = await seedCategory({ name: 'Cr\u00E8me' });

    const res = await confirm([{ categoryName: 'Cre\u0300me' }], {
      'cre\u0300me': { action: 'create', data: { name: 'Cre\u0300me' } },
    });

    expect(res.status).toBe(201);
    expect(await bottleCategoryIds()).toEqual([cream.id]);
    expect(await prisma.category.count()).toBe(1);
  });

  // The resolutions are keyed by the file's name in lower case only: a row naming the other form
  // misses that key and finds the category through the index, created rows included
  it('should put a row naming the decomposed form in the category created for the composed one', async () => {
    const res = await confirm([{ categoryName: 'Cr\u00E8me' }, { categoryName: 'Cre\u0300me' }], {
      'cr\u00E8me': { action: 'create', data: { name: 'Cr\u00E8me' } },
    });

    expect(res.status).toBe(201);
    const cream = await prisma.category.findFirstOrThrow();
    expect(await bottleCategoryIds()).toEqual([cream.id, cream.id]);
    expect(await prisma.category.count()).toBe(1);
  });

  it('should store a category it creates composed, translations included', async () => {
    const res = await confirm([{ categoryName: 'Cre\u0300me' }], {
      'cre\u0300me': {
        action: 'create',
        data: { name: 'Cre\u0300me', nameTranslations: { fr: 'Cre\u0300me' } },
      },
    });

    expect(res.status).toBe(201);
    const cream = await prisma.category.findFirstOrThrow();
    expect(cream).toMatchObject({
      name: 'Cr\u00E8me',
      nameTranslations: JSON.stringify({ fr: 'Cr\u00E8me' }),
    });
    expect(await bottleCategoryIds()).toEqual([cream.id]);
  });

  it('should create a category once when two file categories create it under names equal ignoring case', async () => {
    const res = await confirm([{ categoryName: 'Mezcal' }, { categoryName: 'MEZCAL' }], {
      mezcal: { action: 'create', data: { name: 'Mezcal' } },
      // The admin typed 'MEZCAL' for the file's 'Mescal'
      mescal: { action: 'create', data: { name: 'MEZCAL' } },
    });

    expect(res.status).toBe(201);
    const mezcal = await prisma.category.findUniqueOrThrow({ where: { name: 'Mezcal' } });
    expect(await bottleCategoryIds()).toEqual([mezcal.id, mezcal.id]);
    expect(await prisma.category.count()).toBe(1);
  });

  it.each([
    ['a blank', '   '],
    ['an invisible', '\u200B'],
  ])(
    'should refuse %s new type even when the category exists ignoring case, and write nothing',
    async (_case, type) => {
      await seedCategory({ name: 'Rhum' });
      const typeCount = await prisma.categoryType.count();

      const res = await confirm([{ categoryName: 'rhum' }], {
        rhum: { action: 'create', data: { name: 'rhum', type } },
      });

      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([
        expect.objectContaining({ path: 'body.resolutions.categories.rhum.data.type' }),
      ]);
      expect(await prisma.bottle.count()).toBe(0);
      expect(await prisma.category.count()).toBe(1);
      expect(await prisma.categoryType.count()).toBe(typeCount);
    },
  );

  // The wizard keeps each row on the file's category name: the category created for it holds them (C-64)
  it('should put the rows of a category created under another name in it', async () => {
    const res = await confirm([{ categoryName: 'Rhum' }], {
      rhum: { action: 'create', data: { name: 'Rhum agricole' } },
    });

    expect(res.status).toBe(201);
    expect(res.body.skippedNoCategory).toBe(0);
    const created = await prisma.category.findUniqueOrThrow({ where: { name: 'Rhum agricole' } });
    expect(await bottleCategoryIds()).toEqual([created.id]);
  });

  it('should find a category created under another name for a row moved to that name', async () => {
    const res = await confirm([{ categoryName: 'Rhum agricole' }], {
      rhum: { action: 'create', data: { name: 'Rhum agricole' } },
    });

    expect(res.status).toBe(201);
    const created = await prisma.category.findUniqueOrThrow({ where: { name: 'Rhum agricole' } });
    expect(await bottleCategoryIds()).toEqual([created.id]);
  });

  it.each([
    ['one of them', 'RHUM', null],
    [
      'a category created under another name',
      'Rhum blanc',
      { action: 'create', data: { name: 'Rhum blanc' } },
    ],
  ])(
    'should put the rows of a category several hold ignoring case in %s',
    async (_case, expected, resolution) => {
      await seedCategory({ name: 'Rhum' });
      const upperRhum = await seedCategory({ name: 'RHUM' });

      const res = await confirm([{ categoryName: 'rhum' }], {
        rhum: resolution ?? { action: 'use_existing', existingId: upperRhum.id },
      });

      expect(res.status).toBe(201);
      const target = await prisma.category.findUniqueOrThrow({ where: { name: expected } });
      expect(await bottleCategoryIds()).toEqual([target.id]);
    },
  );

  // Duplicates are counted in the category a row goes in, not by the file's category name
  it('should count no duplicate for a row put in a category created under another name', async () => {
    const rhum = await seedCategory({ name: 'Rhum' });
    await seedBottle({ name: 'Havana', categoryId: rhum.id, capacityMl: 700 });

    const res = await confirm([{ categoryName: 'Rhum' }], {
      rhum: { action: 'create', data: { name: 'Rhum agricole' } },
    });

    expect(res.status).toBe(201);
    expect(res.body.duplicatesCreated).toBe(0);
  });

  it.each([
    ['the one that holds the same bottle', 'Rhum', 1],
    ['the other one', 'RHUM', 0],
  ])(
    'should count the duplicates of a row put in %s of two categories equal ignoring case',
    async (_case, picked, duplicates) => {
      const rhum = await seedCategory({ name: 'Rhum' });
      const upperRhum = await seedCategory({ name: 'RHUM' });
      await seedBottle({ name: 'Havana', categoryId: rhum.id, capacityMl: 700 });
      const existingId = picked === 'Rhum' ? rhum.id : upperRhum.id;

      const res = await confirm([{ categoryName: 'rhum' }], {
        rhum: { action: 'use_existing', existingId },
      });

      expect(res.status).toBe(201);
      expect(res.body.duplicatesCreated).toBe(duplicates);
    },
  );

  // A row's name meets the resolution of the file's category of that name first: only an id can
  // put it in the existing category that resolution leads away from (C-68)
  it('should put a row picked by id in a category another one of that name ignoring case is resolved away from', async () => {
    const rhum = await seedCategory({ name: 'Rhum' });
    const upperRhum = await seedCategory({ name: 'RHUM' });

    const res = await confirm(
      [{ categoryName: 'rhum' }, { categoryName: 'rhum' }],
      { rhum: { action: 'use_existing', existingId: upperRhum.id } },
      {
        0: { action: 'import', categoryId: rhum.id },
        1: { action: 'import', categoryName: 'rhum' },
      },
    );

    expect(res.status).toBe(201);
    expect(await bottleCategoryIds()).toEqual([rhum.id, upperRhum.id]);
  });

  it('should put a row picked by id in the existing category of the name the file creates under another one', async () => {
    const rhum = await seedCategory({ name: 'Rhum' });

    const res = await confirm(
      [{ categoryName: 'Rhum' }, { categoryName: 'Rhum' }],
      { rhum: { action: 'create', data: { name: 'Rhum agricole' } } },
      // The id wins over the name the row also sends
      { 0: { action: 'import', categoryId: rhum.id, categoryName: 'Rhum' } },
    );

    expect(res.status).toBe(201);
    const created = await prisma.category.findUniqueOrThrow({ where: { name: 'Rhum agricole' } });
    expect(await bottleCategoryIds()).toEqual([rhum.id, created.id]);
  });

  it('should leave out a row picked by the id of no category', async () => {
    const rhum = await seedCategory({ name: 'Rhum' });

    const res = await confirm(
      [{ categoryName: 'Rhum' }],
      {},
      { 0: { action: 'import', categoryId: rhum.id + 1 } },
    );

    expect(res.status).toBe(201);
    expect(res.body.skippedNoCategory).toBe(1);
    expect(await prisma.bottle.count()).toBe(0);
  });

  it('should put a row in the exact category when others are equal to it ignoring case', async () => {
    await seedCategory({ name: 'Rhum' });
    const upperRhum = await seedCategory({ name: 'RHUM' });

    const res = await confirm([{ categoryName: 'RHUM' }]);

    expect(res.status).toBe(201);
    expect(await bottleCategoryIds()).toEqual([upperRhum.id]);
  });

  it.each([
    [
      'a category to create',
      [{ categoryName: 'rhum' }],
      { rhum: { action: 'create', data: { name: 'rhum' } } },
    ],
    ['the category of a row', [{ categoryName: 'Gin' }, { categoryName: 'rhum' }], {}],
  ])(
    'should refuse %s that several categories hold ignoring case, naming them, and write nothing',
    async (_case, bottles, categories) => {
      await seedCategory({ name: 'Gin' });
      await seedCategory({ name: 'Rhum' });
      await seedCategory({ name: 'RHUM' });

      const res = await confirm(bottles, categories).set('Accept-Language', 'fr');

      expect(res.status).toBe(409);
      expect(res.body.details).toEqual({ name: 'rhum', matches: 'Rhum, RHUM' });
      expect(res.body.error).toContain('« rhum »');
      expect(res.body.error).toContain('Rhum, RHUM');
      expect(await prisma.category.count()).toBe(3);
      expect(await prisma.bottle.count()).toBe(0);
    },
  );
});

// Categories stored before the current checks (C-04), or created by a recipe import (C-84)
describe('bottle import of category names in other languages (C-89)', () => {
  const RUM = { fr: 'Rhum', en: 'Rum', de: 'Rum (de)' };
  const CANE = { es: 'Ca\u00F1a' };

  interface FileCategory {
    name: string;
    nameTranslations?: unknown;
  }

  const jsonFile = (categories: FileCategory[]) =>
    Buffer.from(
      JSON.stringify({
        version: 1,
        categories,
        bottles: categories.map(({ name }) => ({
          name: `Bottle of ${name}`,
          categoryName: name,
          capacityMl: 700,
        })),
      }),
    );

  function zipFile(categories: FileCategory[]): Buffer {
    const cell = (value: unknown) => `"${JSON.stringify(value).replace(/"/g, '""')}"`;
    const zip = new AdmZip();
    zip.addFile(
      'bottles.csv',
      Buffer.from(
        [
          'name,categoryName,capacityMl',
          ...categories.map(({ name }) => `Bottle of ${name},${name},700`),
        ].join('\n'),
      ),
    );
    zip.addFile(
      'categories.csv',
      Buffer.from(
        [
          'name,nameTranslations',
          ...categories.map((category) => `${category.name},${cell(category.nameTranslations)}`),
        ].join('\n'),
      ),
    );
    return zip.toBuffer();
  }

  type Preview = Awaited<ReturnType<typeof previewFile>>;

  const confirm = (payload: Preview['payload'], categories: object) =>
    request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload, resolutions: { categories } });

  /** Creates every category with the data the preview proposed, as the wizard does. */
  const createAll = (preview: Preview) =>
    Object.fromEntries(
      preview.categories.map(({ ref }) => [
        ref.name.toLowerCase(),
        { action: 'create', data: ref },
      ]),
    );

  /** The categories and their translations, as `[name, translations]`. */
  async function storedCategories() {
    const categories = await prisma.category.findMany({ orderBy: { id: 'asc' } });
    return categories.map(({ name, nameTranslations }) => [
      name,
      nameTranslations && JSON.parse(nameTranslations),
    ]);
  }

  const rowCounts = async () => ({
    bottles: await prisma.bottle.count(),
    categories: await prisma.category.count(),
    categoryTypes: await prisma.categoryType.count(),
  });

  it('should create an exported category again with all its languages', async () => {
    const rum = await seedCategory({ name: 'Rum', nameTranslations: JSON.stringify(RUM) });
    const cane = await seedCategory({ name: 'Cane', nameTranslations: JSON.stringify(CANE) });
    await seedBottle({ name: 'Havana', categoryId: rum.id });
    await seedBottle({ name: 'Clairin', categoryId: cane.id });
    const exportFile = () => request.get('/api/bottles/export').set(authHeader());
    const exported = await exportFile();
    await cleanDatabase();
    await seedRequiredData();

    const preview = await previewFile(Buffer.from(JSON.stringify(exported.body)));
    const imported = await confirm(preview.payload, createAll(preview));

    expect(preview.categories.map(({ ref }) => ref.nameTranslations)).toEqual([CANE, RUM]);
    expect(preview.warnings).toEqual([]);
    expect(imported.status).toBe(201);
    const { categories, bottles } = (await exportFile()).body;
    expect({ categories, bottles }).toEqual({
      categories: exported.body.categories,
      bottles: exported.body.bottles,
    });
  });

  it.each([
    ['a JSON file', jsonFile, 'bottles.json', 2],
    ['the categories.csv of an archive', zipFile, 'bottles.zip', 3],
  ])(
    'should name the line of a translation it cannot read in %s, and import the category',
    async (_case, fileOf, filename, line) => {
      const file = fileOf([
        { name: 'Cane', nameTranslations: CANE },
        { name: 'Rum', nameTranslations: { ...RUM, fr: 42 } },
      ]);

      const preview = await previewFile(file, filename);
      const imported = await confirm(preview.payload, createAll(preview));

      expect(preview.errors).toEqual([]);
      expect(preview.warnings).toEqual([
        {
          source: 'categories',
          line,
          field: 'nameTranslations',
          code: 'unreadableTranslations',
          rowName: 'Rum',
          languages: ['fr'],
        },
      ]);
      expect(imported.status).toBe(201);
      expect(await storedCategories()).toEqual([
        ['Cane', CANE],
        ['Rum', { en: RUM.en, de: RUM.de }],
      ]);
      expect(await prisma.bottle.count()).toBe(2);
    },
  );

  it('should trim and compose the names it creates, and leave blank ones out', async () => {
    const preview = await previewFile(
      jsonFile([{ name: 'Cane', nameTranslations: { es: ' Can\u0303a ', de: '  ' } }]),
    );

    expect((await confirm(preview.payload, createAll(preview))).status).toBe(201);
    expect(await storedCategories()).toEqual([['Cane', CANE]]);
  });

  it.each([
    ['chosen by the admin', (id: number) => ({ action: 'use_existing', existingId: id })],
    [
      'found under the name to create',
      () => ({ action: 'create', data: { name: 'RUM', nameTranslations: RUM } }),
    ],
  ])('should leave the translations of a category %s alone', async (_case, choiceOf) => {
    const local = { fr: 'Rhum local', nl: 'Rum (nl)' };
    const rum = await seedCategory({ name: 'Rum', nameTranslations: JSON.stringify(local) });
    const preview = await previewFile(jsonFile([{ name: 'Rum', nameTranslations: RUM }]));

    const imported = await confirm(preview.payload, { rum: choiceOf(rum.id) });

    expect(imported.status).toBe(201);
    expect(await storedCategories()).toEqual([['Rum', local]]);
    expect((await prisma.bottle.findFirstOrThrow()).categoryId).toBe(rum.id);
  });

  it('should keep the languages of a category the admin renames', async () => {
    const preview = await previewFile(jsonFile([{ name: 'Rum', nameTranslations: RUM }]));

    const imported = await confirm(preview.payload, {
      rum: { action: 'create', data: { name: 'Aged rum', nameTranslations: RUM } },
    });

    expect(imported.status).toBe(201);
    expect(await storedCategories()).toEqual([['Aged rum', RUM]]);
  });

  it('should keep the languages of a category created under another name because several match', async () => {
    const local = { fr: 'Rhum local', nl: 'Rum (nl)' };
    await seedCategory({ name: 'Rhum', nameTranslations: JSON.stringify(local) });
    await seedCategory({ name: 'RHUM' });
    const preview = await previewFile(jsonFile([{ name: 'rhum', nameTranslations: RUM }]));

    const imported = await confirm(preview.payload, {
      rhum: { action: 'create', data: { name: 'Rhum blanc', nameTranslations: RUM } },
    });

    expect(preview.categories.map(({ status }) => status)).toEqual(['ambiguous']);
    expect(imported.status).toBe(201);
    expect(await storedCategories()).toEqual([
      ['Rhum', local],
      ['RHUM', null],
      ['Rhum blanc', RUM],
    ]);
    const created = await prisma.category.findUniqueOrThrow({ where: { name: 'Rhum blanc' } });
    expect((await prisma.bottle.findFirstOrThrow()).categoryId).toBe(created.id);
  });

  // The wizard keeps one choice for them, built from either
  it.each([RUM, { de: 'RUM (de)' }])(
    'should accept the texts of either category whose names differ only by case (%o)',
    async (nameTranslations) => {
      const preview = await previewFile(
        jsonFile([
          { name: 'Rum', nameTranslations: RUM },
          { name: 'RUM', nameTranslations: { de: 'RUM (de)' } },
        ]),
      );

      const imported = await confirm(preview.payload, {
        rum: { action: 'create', data: { name: 'Rum', nameTranslations } },
      });

      expect(imported.status).toBe(201);
      expect(await storedCategories()).toEqual([['Rum', nameTranslations]]);
    },
  );

  // The confirmation is not a way around the languages of the forms
  describe('a language the payload does not give for the category', () => {
    it.each([
      { label: 'absent from the file', key: 'rum', extra: { it: 'Nuovo' } },
      { label: 'changed from the file', key: 'rum', extra: { de: 'Other' } },
      { label: 'given for another category only', key: 'rum', extra: CANE },
      { label: 'under a key the file does not name', key: 'aged rum', extra: {} },
      // Checked before the lookup: the answer does not depend on the rows
      { label: 'absent, for a category that exists', key: 'rum', extra: { it: 'X' }, stock: 'Rum' },
    ])('should be refused, and nothing written: $label', async ({ key, extra, stock }) => {
      if (stock) await seedCategory({ name: stock });
      const preview = await previewFile(
        jsonFile([
          { name: 'Cane', nameTranslations: CANE },
          { name: 'Rum', nameTranslations: RUM },
        ]),
      );
      const before = await rowCounts();

      const refused = await confirm(preview.payload, {
        // Valid, and created first: the refusal must cancel it
        cane: {
          action: 'create',
          data: { name: 'Cane', type: 'NEW TYPE', nameTranslations: CANE },
        },
        [key]: { action: 'create', data: { name: 'Rum', nameTranslations: { ...RUM, ...extra } } },
      });

      expect(refused.status).toBe(400);
      expect(refused.body.details).toMatchObject([
        {
          path: `body.resolutions.categories.${key}.data.nameTranslations`,
          code: 'unrecognized_keys',
        },
      ]);
      expect(await rowCounts()).toEqual(before);
    });
  });

  it('should still be refused by the category form, on creation and on update', async () => {
    const category = await seedCategory({ name: 'Rum', nameTranslations: JSON.stringify(RUM) });
    for (const send of [
      () =>
        request
          .post('/api/categories')
          .send({ name: 'Gin', type: 'SPIRIT', nameTranslations: CANE }),
      () => request.put(`/api/categories/${category.id}`).send({ nameTranslations: RUM }),
    ]) {
      const res = await send().set(authHeader());
      expect(res.status).toBe(400);
      expect(res.body.details).toMatchObject([
        { path: 'body.nameTranslations', code: 'unrecognized_keys' },
      ]);
    }
    expect(await storedCategories()).toEqual([['Rum', RUM]]);
  });
});
