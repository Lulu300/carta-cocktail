import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import {
  cleanDatabase,
  findSystemMenu,
  prisma,
  seedAppState,
  seedCocktail,
  seedIngredient,
  seedMenu,
  seedRequiredData,
  seedUnit,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { defaultUnitRows } from './defaultUnits';
import { ensureAdmin } from './ensureAdmin';
import { seedDefaults } from './seedDefaults';

const env = { ADMIN_EMAIL: 'owner@bar.test', ADMIN_PASSWORD: 'first-test-password' };

beforeAll(setupTestDatabase);
afterAll(teardownTestDatabase);
// Start without seedRequiredData so the first run sees the migrated, empty schema.
beforeEach(cleanDatabase);
afterEach(() => {
  vi.restoreAllMocks();
});

async function lists() {
  return {
    units: await prisma.unit.findMany({ orderBy: { id: 'asc' } }),
    types: await prisma.categoryType.findMany({ orderBy: { name: 'asc' } }),
  };
}

async function clearLists() {
  await prisma.unit.deleteMany();
  await prisma.categoryType.deleteMany();
}

async function expectFirstRun() {
  const { units, types } = await lists();
  expect(units).toMatchObject(defaultUnitRows());
  expect(types.map((type) => type.name)).toEqual(['SOFT', 'SPIRIT', 'SYRUP']);
  expect(types[1]).toMatchObject({
    nameTranslations: JSON.stringify({ fr: 'Alcool', en: 'Spirit' }),
    color: 'blue',
  });
  expect(await prisma.user.findMany()).toMatchObject([{ email: env.ADMIN_EMAIL }]);
  expect(await findSystemMenu('aperitifs')).toMatchObject({ type: 'APEROS', isPublic: false });
  expect(await findSystemMenu('digestifs')).toMatchObject({ type: 'DIGESTIFS', isPublic: false });
  expect(await prisma.siteSettings.findUnique({ where: { id: 1 } })).toMatchObject({
    siteName: 'Carta Cocktail',
  });
}

describe('seedDefaults', () => {
  it('keeps deletions, edits, cleared translations, case changes and an unused dash', async () => {
    await seedDefaults(prisma, env);
    await expectFirstRun();
    await prisma.unit.delete({ where: { abbreviation: 'ml' } });
    await prisma.unit.update({
      where: { abbreviation: 'cl' },
      data: { abbreviation: 'CL', nameTranslations: null, pluralName: null },
    });
    await prisma.unit.update({
      where: { abbreviation: 'oz' },
      data: {
        name: 'Mesure',
        nameTranslations: JSON.stringify({ en: 'Measure' }),
        abbreviation: 'mes',
        conversionFactorToMl: 42,
      },
    });
    await seedUnit({ name: 'My dash', abbreviation: 'dash' });
    await prisma.categoryType.delete({ where: { name: 'SYRUP' } });
    await prisma.categoryType.update({
      where: { name: 'SOFT' },
      data: { name: 'Soft', nameTranslations: null },
    });
    await prisma.categoryType.update({
      where: { name: 'SPIRIT' },
      data: { name: 'RUM', nameTranslations: JSON.stringify({ fr: 'Rhum' }), color: 'red' },
    });
    const edited = await lists();
    const admin = await prisma.user.findFirstOrThrow();

    await seedDefaults(prisma, {});

    expect(await lists()).toEqual(edited);
    expect(await prisma.user.findMany()).toEqual([admin]);
  });

  it('confirms a reset only after commit and keeps both lists empty on retry', async () => {
    await seedDefaults(prisma, env);
    await clearLists();
    const previous = await prisma.user.findFirstOrThrow();
    const reset = {
      ADMIN_EMAIL: 'replacement@bar.test',
      ADMIN_PASSWORD: 'replacement-test-password',
      ADMIN_RESET_PASSWORD: 'true',
    };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    // Let the UPDATE succeed, then reject COMMIT through a deferred foreign key.
    await prisma.$executeRawUnsafe(`CREATE TABLE reset_check (
      user_id INTEGER REFERENCES "User"(id) DEFERRABLE INITIALLY DEFERRED)`);
    try {
      await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_reset_commit AFTER UPDATE ON "User"
        BEGIN INSERT INTO reset_check VALUES (-1); END`);
      await expect(seedDefaults(prisma, reset)).rejects.toThrow('ForeignKeyConstraintViolation');
      expect(await prisma.user.findFirstOrThrow()).toEqual(previous);
      expect(log).not.toHaveBeenCalled();
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS fail_reset_commit');
      await prisma.$executeRawUnsafe('DROP TABLE reset_check');
    }

    await seedDefaults(prisma, reset);

    expect(await lists()).toEqual({ units: [], types: [] });
    const admin = await prisma.user.findFirstOrThrow();
    expect(admin.email).toBe(reset.ADMIN_EMAIL);
    expect(await bcrypt.compare(reset.ADMIN_PASSWORD, admin.passwordHash)).toBe(true);
    expect(log.mock.calls).toEqual([
      ['Admin credentials reset from environment (login email: replacement@bar.test)'],
    ]);
  });

  it('repairs missing system rows on a legacy install without repopulating lists', async () => {
    await seedRequiredData();
    await clearLists();
    await prisma.menu.delete({ where: { slug: 'digestifs' } });
    const menu = await prisma.menu.update({
      where: { slug: 'aperitifs' },
      data: { name: 'Bar', isPublic: true },
    });

    await seedDefaults(prisma, {});

    expect(await findSystemMenu('aperitifs')).toEqual(menu);
    expect(await findSystemMenu('digestifs')).toMatchObject({ type: 'DIGESTIFS' });
    expect(await prisma.siteSettings.findFirst()).toMatchObject({ siteName: 'Test Carta' });
    expect(await lists()).toEqual({ units: [], types: [] });
  });

  it('preserves the empty lists and settings from a restored ZIP', async () => {
    await seedRequiredData();
    await clearLists();
    await withBackupArchive(new AbortController().signal, async (zipPath) => {
      await seedUnit();
      await prisma.siteSettings.update({ where: { id: 1 }, data: { siteName: 'Live' } });
      await restoreBackup(zipPath);
    });

    await seedDefaults(prisma, {});
    expect(await lists()).toEqual({ units: [], types: [] });
    expect(await prisma.siteSettings.findFirst()).toMatchObject({ siteName: 'Test Carta' });
  });

  it.each([
    ['an admin', () => ensureAdmin(prisma, env)],
    ['settings', () => prisma.siteSettings.create({ data: { id: 1 } })],
    ['an earlier start', () => seedAppState({ lastRunVersion: '1.24.0' })],
    ['a menu', () => seedMenu()],
    ['an ingredient', () => seedIngredient()],
    ['a cocktail', () => seedCocktail()],
    ['a custom type', () => prisma.categoryType.create({ data: { name: 'RUM' } })],
  ] as const)('does not treat a database with only %s as new', async (_label, populate) => {
    await populate();
    const original = await lists();
    await seedDefaults(prisma, env);

    expect(await lists()).toEqual(original);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.siteSettings.count()).toBe(1);
  });

  it('initializes both lists only once when two starts overlap', async () => {
    await Promise.all([seedDefaults(prisma, env), seedDefaults(prisma, env)]);
    await expectFirstRun();
  });

  it('keeps ambiguous and decomposed abbreviations from older databases', async () => {
    await seedUnit({ abbreviation: 'CL' });
    await seedUnit({ abbreviation: 'Cl' });
    await seedUnit({ abbreviation: 'e\u0301corce' });
    const legacy = await lists();
    await seedDefaults(prisma, env);
    expect(await lists()).toEqual(legacy);
  });

  it('rolls back a failed first start and retries the entire seed', async () => {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER interrupt_seed AFTER INSERT ON "User"
      BEGIN SELECT RAISE(ABORT, 'interrupted'); END`);
    try {
      await expect(seedDefaults(prisma, env)).rejects.toThrow();
      expect(await lists()).toEqual({ units: [], types: [] });
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.menu.count()).toBe(0);
      expect(await prisma.siteSettings.count()).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER interrupt_seed');
    }

    await seedDefaults(prisma, env);
    await expectFirstRun();
  });
});
