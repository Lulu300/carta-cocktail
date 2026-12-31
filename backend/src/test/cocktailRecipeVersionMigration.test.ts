import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { type Connection, migrationScript, migrationsBefore, selectRows } from './migrationReplay';

/** Replays the cocktail_recipe_version migration (C-102) on the recipes of an instance in service. */

const MIGRATION = '20261231120000_cocktail_recipe_version';
const COLUMNS =
  '"id", "name", "description", "notes", "imagePath", "tags", "isAvailable", "createdAt", "updatedAt"';

let dir: string;
let db: Connection;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-migration-'));
  db = await new PrismaBetterSqlite3({ url: path.join(dir, 'previous.db') }).connect();
  for (const name of migrationsBefore(MIGRATION)) await db.executeScript(migrationScript(name));
});

afterEach(async () => {
  await db.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('cocktail_recipe_version migration', () => {
  it('should keep the recipes and give each one a version of its own', async () => {
    await db.executeScript(`
      INSERT INTO "Unit" ("id", "name", "abbreviation") VALUES (1, 'Centilitre', 'cl');
      INSERT INTO "Ingredient" ("id", "name") VALUES (1, 'Lime');
      INSERT INTO "Cocktail" ("id", "name", "notes", "tags", "isAvailable", "createdAt", "updatedAt") VALUES
        (1, 'Mojito', 'Muddle', 'rum', 1, 1700000000000, 1700000001000),
        (2, 'Negroni', NULL, '', 0, 1700000000000, 1700000002000);
      INSERT INTO "CocktailIngredient" ("id", "cocktailId", "quantity", "unitId", "sourceType", "ingredientId", "position")
        VALUES (1, 1, 2, 1, 'INGREDIENT', 1, 0);
      INSERT INTO "CocktailInstruction" ("id", "cocktailId", "stepNumber", "text") VALUES (1, 1, 1, 'Shake');
    `);
    const content = async () => [
      await selectRows(db, `SELECT ${COLUMNS} FROM "Cocktail" ORDER BY "id"`),
      await selectRows(db, 'SELECT * FROM "CocktailIngredient"'),
      await selectRows(db, 'SELECT * FROM "CocktailInstruction"'),
    ];
    const before = await content();

    await db.executeScript(migrationScript(MIGRATION));

    expect(before.map((rows) => rows.length)).toEqual([2, 1, 1]);
    expect(await content()).toEqual(before);
    const versions = await selectRows(db, 'SELECT "recipeVersion" AS "version" FROM "Cocktail"');
    expect(new Set(versions.map(({ version }) => version)).size).toBe(2);
    for (const { version } of versions) expect(version).toMatch(/^[0-9a-f]{32}$/);
  });

  it('should run on a database without recipes', async () => {
    await db.executeScript(migrationScript(MIGRATION));

    expect(await selectRows(db, 'SELECT * FROM "Cocktail"')).toEqual([]);
  });
});
