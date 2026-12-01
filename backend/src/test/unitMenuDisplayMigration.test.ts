import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { defaultUnitRows } from '../bootstrap/defaultUnits';
import { type Connection, migrationScript, migrationsBefore, selectRows } from './migrationReplay';

/**
 * Replays the unit_plural_menu_display migration (E-69) on a database at the schema of the
 * previous migrations, holding the units of an instance in service.
 */

const MIGRATION = '20261201120000_unit_plural_menu_display';

const NEW_COLUMNS =
  '"menuDisplay", "pluralName", "pluralNameTranslations", "abbreviationTranslations"';

let dir: string;
let db: Connection;

function select(sql: string) {
  return selectRows(db, sql);
}

function sqlText(value: string | null): string {
  return value === null ? 'NULL' : `'${value.replace(/'/g, "''")}'`;
}

/** Inserts a unit as the versions before the migration stored it. */
async function insertUnit(
  id: number,
  name: string,
  abbreviation: string,
  conversionFactorToMl: number | null,
  nameTranslations: string | null,
) {
  await db.executeScript(
    `INSERT INTO "Unit" ("id", "name", "abbreviation", "conversionFactorToMl", "nameTranslations")
       VALUES (${id}, ${sqlText(name)}, ${sqlText(abbreviation)}, ${conversionFactorToMl ?? 'NULL'}, ${sqlText(nameTranslations)})`,
  );
}

async function newColumnsOf(id: number) {
  const [row] = await select(`SELECT ${NEW_COLUMNS} FROM "Unit" WHERE "id" = ${id}`);
  return row;
}

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-migration-'));
  db = await new PrismaBetterSqlite3({ url: path.join(dir, 'previous.db') }).connect();
  for (const name of migrationsBefore(MIGRATION)) {
    await db.executeScript(migrationScript(name));
  }
});

afterEach(async () => {
  await db.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('unit_plural_menu_display migration', () => {
  it('should give the default units of an instance the values a new instance gets', async () => {
    const defaults = defaultUnitRows();
    for (const [index, unit] of defaults.entries()) {
      await insertUnit(
        index + 1,
        unit.name,
        unit.abbreviation,
        unit.conversionFactorToMl,
        unit.nameTranslations,
      );
    }

    await db.executeScript(migrationScript(MIGRATION));

    const rows = await select(
      `SELECT "name", "abbreviation", "conversionFactorToMl", "nameTranslations", ${NEW_COLUMNS}
         FROM "Unit" ORDER BY "id"`,
    );
    expect(rows).toEqual(defaults.map((unit) => ({ ...unit })));
  });

  it('should keep the values, the rows and the recipe lines of an instance as they were', async () => {
    await insertUnit(1, 'Centilitre', 'cl', 10, '{"fr":"Centilitre","en":"Centiliter"}');
    await db.executeScript(`
      INSERT INTO "Cocktail" ("id", "name", "tags", "createdAt", "updatedAt")
        VALUES (1, 'Mojito', '', 1700000000000, 1700000000000);
      INSERT INTO "Ingredient" ("id", "name", "createdAt") VALUES (1, 'Lime', 1700000000000);
      INSERT INTO "CocktailIngredient" ("cocktailId", "quantity", "unitId", "sourceType", "ingredientId")
        VALUES (1, 0.5, 1, 'INGREDIENT', 1);
    `);
    const columnsBefore =
      '"id", "name", "abbreviation", "conversionFactorToMl", "nameTranslations"';
    const unitsBefore = await select(`SELECT ${columnsBefore} FROM "Unit"`);
    const linesBefore = await select('SELECT * FROM "CocktailIngredient"');

    await db.executeScript(migrationScript(MIGRATION));

    expect(await select(`SELECT ${columnsBefore} FROM "Unit"`)).toEqual(unitsBefore);
    expect(await select('SELECT * FROM "CocktailIngredient"')).toEqual(linesBefore);
    expect(await select('PRAGMA foreign_key_check')).toEqual([]);
    expect(await select('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });

  it('should keep the abbreviation of a unit converted to ml and write the name of the others', async () => {
    await insertUnit(1, 'Cuillère de bar', 'bsp', 5, null);
    await insertUnit(2, 'Quartier', 'quartier', null, '{"fr":"Quartier","en":"Wedge"}');

    await db.executeScript(migrationScript(MIGRATION));

    const untouched = {
      pluralName: null,
      pluralNameTranslations: null,
      abbreviationTranslations: null,
    };
    expect(await newColumnsOf(1)).toEqual({ menuDisplay: 'ABBREVIATION', ...untouched });
    expect(await newColumnsOf(2)).toEqual({ menuDisplay: 'NAME', ...untouched });
  });

  it('should find a default unit whose abbreviation changed case', async () => {
    await insertUnit(
      1,
      'Cuillère à soupe',
      'CS',
      15,
      '{"fr":"Cuillère à soupe","en":"Tablespoon"}',
    );

    await db.executeScript(migrationScript(MIGRATION));

    expect(await newColumnsOf(1)).toEqual({
      menuDisplay: 'NAME',
      pluralName: 'Cuillères à soupe',
      pluralNameTranslations: '{"fr":"Cuillères à soupe","en":"Tablespoons"}',
      abbreviationTranslations: '{"en":"tbsp"}',
    });
  });

  it('should leave a default unit the admin renamed as any other unit', async () => {
    await insertUnit(1, "Zeste d'orange", 'zeste', null, null);
    await insertUnit(2, 'Dose', 'cl', 10, null);

    await db.executeScript(migrationScript(MIGRATION));

    expect((await newColumnsOf(1))?.pluralName).toBeNull();
    expect(await newColumnsOf(2)).toEqual({
      menuDisplay: 'ABBREVIATION',
      pluralName: null,
      pluralNameTranslations: null,
      abbreviationTranslations: null,
    });
  });

  it('should only write the plural of a language whose name is still the default one', async () => {
    await insertUnit(1, 'Feuille', 'feuille', null, '{"fr":"Feuille","en":"Mint leaf"}');
    await insertUnit(2, 'Pièce', 'pce', null, '{"en":"Piece"}');
    await insertUnit(3, 'Brin', 'brin', null, '{"fr":"Brin de menthe","en":"Sprig of mint"}');

    await db.executeScript(migrationScript(MIGRATION));

    expect(await newColumnsOf(1)).toEqual({
      menuDisplay: 'NAME',
      pluralName: 'Feuilles',
      pluralNameTranslations: '{"fr":"Feuilles"}',
      abbreviationTranslations: '{"en":"leaf"}',
    });
    expect(await newColumnsOf(2)).toMatchObject({
      menuDisplay: 'NONE',
      pluralNameTranslations: '{"en":"Pieces"}',
    });
    expect(await newColumnsOf(3)).toMatchObject({
      pluralName: 'Brins',
      pluralNameTranslations: null,
    });
  });

  it.each([
    ['unreadable', 'not json'],
    ['a list', '["Tranche"]'],
    ['missing', null],
  ])('should write no plural translation when the translations are %s', async (_label, raw) => {
    await insertUnit(1, 'Tranche', 'tranche', null, raw);

    await db.executeScript(migrationScript(MIGRATION));

    expect(await newColumnsOf(1)).toEqual({
      menuDisplay: 'NAME',
      pluralName: 'Tranches',
      pluralNameTranslations: null,
      abbreviationTranslations: '{"en":"slice"}',
    });
    expect(await select('SELECT "nameTranslations" FROM "Unit"')).toEqual([
      { nameTranslations: raw },
    ]);
  });

  it('should write a new unit with its name by default', async () => {
    await db.executeScript(migrationScript(MIGRATION));

    await insertUnit(1, 'Quartier', 'quartier', null, null);

    expect((await newColumnsOf(1))?.menuDisplay).toBe('NAME');
  });
});
