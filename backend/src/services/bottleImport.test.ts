import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanDatabase,
  findSystemMenu,
  prisma,
  seedBottle,
  seedCategory,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { BottleImportConfirm } from '../validation/bottleImport';
import { confirmBottleImport } from './bottleImport';

beforeAll(setupTestDatabase);
afterAll(teardownTestDatabase);
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
});

describe('confirmBottleImport', () => {
  it('counts copies against the resolved stock and syncs only the new flagged bottles', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    await seedBottle({ name: 'Crème', categoryId: rum.id, isDigestif: true });
    const row = { name: 'CRE\u0300ME', categoryName: 'Rum', capacityMl: 700 };
    const input = BottleImportConfirm.parse({
      payload: {
        version: 1,
        bottles: [
          { ...row, isApero: true },
          { ...row, isDigestif: true, quantity: 2 },
          { ...row, categoryName: 'Aged rum' },
          row,
          { ...row, quantity: 3 },
        ],
      },
      resolutions: {
        categories: { rum: { action: 'create', data: { name: 'Aged rum' } } },
        bottles: {
          1: { action: 'import', categoryId: rum.id, categoryName: 'Aged rum' },
          3: { action: 'skip' },
          4: { action: 'import', categoryId: 99999 },
        },
      },
    });

    expect(await confirmBottleImport(input)).toEqual({
      created: { bottles: 4 },
      duplicatesCreated: 2,
      skippedNoCategory: 1,
    });
    const aged = await prisma.category.findUniqueOrThrow({ where: { name: 'Aged rum' } });
    const bottles = await prisma.bottle.findMany({ orderBy: { id: 'asc' } });
    expect(bottles.map((b) => b.categoryId)).toEqual([rum.id, aged.id, rum.id, rum.id, aged.id]);
    const aperitifs = await findSystemMenu('aperitifs');
    const digestifs = await findSystemMenu('digestifs');
    const entries = await prisma.menuBottle.findMany({
      select: { menuId: true, bottleId: true },
      orderBy: { bottleId: 'asc' },
    });
    expect(entries).toEqual([
      { menuId: aperitifs.id, bottleId: bottles[1].id },
      { menuId: digestifs.id, bottleId: bottles[2].id },
      { menuId: digestifs.id, bottleId: bottles[3].id },
    ]);
  });

  it('ignores incomplete choices and uses the existing name as a fallback', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const row = { name: 'Cane', capacityMl: 700 };
    const input = BottleImportConfirm.parse({
      payload: {
        version: 1,
        bottles: [
          { ...row, categoryName: 'RUM' },
          { ...row, categoryName: 'Unknown' },
        ],
      },
      resolutions: {
        categories: { rum: { action: 'use_existing' }, unknown: { action: 'create' } },
      },
    });
    expect(await confirmBottleImport(input)).toEqual({
      created: { bottles: 1 },
      duplicatesCreated: 0,
      skippedNoCategory: 1,
    });
    expect(await prisma.bottle.findMany({ select: { categoryId: true } })).toEqual([
      { categoryId: rum.id },
    ]);
  });

  it('rolls back both menus, the bottles, category and type if the second menu fails', async () => {
    const input = BottleImportConfirm.parse({
      payload: {
        version: 1,
        bottles: [
          { name: 'Red', categoryName: 'Bitter', capacityMl: 700, isApero: true, isDigestif: true },
        ],
      },
      resolutions: { categories: { bitter: { action: 'create', data: { type: 'HERBAL' } } } },
    });
    // The trigger only fires after the first menu already contains this new bottle.
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER fail_second_menu BEFORE INSERT ON MenuBottle
      WHEN EXISTS (SELECT 1 FROM MenuBottle WHERE bottleId = NEW.bottleId AND menuId <> NEW.menuId)
      BEGIN SELECT RAISE(ABORT, 'second menu failed'); END
    `);
    try {
      await expect(confirmBottleImport(input)).rejects.toMatchObject({ code: 'P2003' });
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_second_menu');
    }

    expect(await prisma.menuBottle.count()).toBe(0);
    expect(await prisma.bottle.count()).toBe(0);
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.categoryType.findUnique({ where: { name: 'HERBAL' } })).toBeNull();
  });
});
