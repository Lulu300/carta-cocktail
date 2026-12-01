import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  prisma,
  seedUnit,
} from '../test/helpers';
import { ensureDefaultUnits } from './defaultUnits';

beforeAll(async () => {
  await setupTestDatabase();
});
afterAll(async () => {
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
});

async function abbreviationsLike(abbreviation: string): Promise<string[]> {
  const units = await prisma.unit.findMany({ orderBy: { id: 'asc' } });
  return units
    .map((unit) => unit.abbreviation)
    .filter((value) => value.toLowerCase() === abbreviation);
}

describe('ensureDefaultUnits', () => {
  it('should create the default units once', async () => {
    await ensureDefaultUnits(prisma);
    const count = await prisma.unit.count();
    await ensureDefaultUnits(prisma);

    expect(count).toBeGreaterThan(0);
    expect(await prisma.unit.count()).toBe(count);
    expect(await prisma.unit.findUnique({ where: { abbreviation: 'cl' } })).toMatchObject({
      conversionFactorToMl: 10,
    });
  });

  it('should create the default units with their plurals, abbreviations and menu display', async () => {
    await ensureDefaultUnits(prisma);

    expect(await prisma.unit.findUnique({ where: { abbreviation: 'feuille' } })).toMatchObject({
      menuDisplay: 'NAME',
      pluralName: 'Feuilles',
      pluralNameTranslations: JSON.stringify({ fr: 'Feuilles', en: 'Leaves' }),
      abbreviationTranslations: JSON.stringify({ en: 'leaf' }),
    });
    expect(await prisma.unit.findUnique({ where: { abbreviation: 'pce' } })).toMatchObject({
      menuDisplay: 'NONE',
    });
    expect(await prisma.unit.findUnique({ where: { abbreviation: 'cl' } })).toMatchObject({
      menuDisplay: 'ABBREVIATION',
      abbreviationTranslations: null,
    });
  });

  // The migration filled the plurals once: a plural the admin cleared stays cleared
  it('should not write the plural of a default unit that exists', async () => {
    const unit = await seedUnit({
      name: 'Feuille',
      abbreviation: 'feuille',
      nameTranslations: null,
    });

    await ensureDefaultUnits(prisma);

    expect(await prisma.unit.findUniqueOrThrow({ where: { id: unit.id } })).toMatchObject({
      pluralName: null,
      pluralNameTranslations: null,
    });
  });

  it('should not create cl again after the admin changed it into CL', async () => {
    await ensureDefaultUnits(prisma);
    await prisma.unit.update({ where: { abbreviation: 'cl' }, data: { abbreviation: 'CL' } });

    await ensureDefaultUnits(prisma);

    expect(await abbreviationsLike('cl')).toEqual(['CL']);
  });

  // C-65: 'e\u0301corce' (decomposed, as macOS file names store it) looks like '\u00E9corce'
  it('should not create écorce again next to its decomposed form', async () => {
    await seedUnit({ abbreviation: 'e\u0301corce' });

    await ensureDefaultUnits(prisma);

    const peels = (await prisma.unit.findMany()).filter(
      (unit) => unit.abbreviation.normalize('NFC') === '\u00E9corce',
    );
    expect(peels.map((unit) => unit.abbreviation)).toEqual(['e\u0301corce']);
  });

  it('should leave units that differ only by case as they are, and add none', async () => {
    await seedUnit({ abbreviation: 'CL', nameTranslations: null });
    await seedUnit({ abbreviation: 'Cl', nameTranslations: null });

    await ensureDefaultUnits(prisma);

    expect(await abbreviationsLike('cl')).toEqual(['CL', 'Cl']);
    const units = await prisma.unit.findMany({ where: { abbreviation: { in: ['CL', 'Cl'] } } });
    expect(units.map((unit) => unit.nameTranslations)).toEqual([null, null]);
    expect(await prisma.unit.findUnique({ where: { abbreviation: 'ml' } })).not.toBeNull();
  });

  it('should give its translations to a default unit found in another case that has none', async () => {
    const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'CL', nameTranslations: null });

    await ensureDefaultUnits(prisma);

    const updated = await prisma.unit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(JSON.parse(updated.nameTranslations ?? '{}')).toEqual({
      fr: 'Centilitre',
      en: 'Centiliter',
    });
  });

  it('should keep the translations a unit already has', async () => {
    const unit = await seedUnit({
      abbreviation: 'cl',
      nameTranslations: JSON.stringify({ en: 'Centilitre (EU)' }),
    });

    await ensureDefaultUnits(prisma);

    expect((await prisma.unit.findUniqueOrThrow({ where: { id: unit.id } })).nameTranslations).toBe(
      JSON.stringify({ en: 'Centilitre (EU)' }),
    );
  });
});
