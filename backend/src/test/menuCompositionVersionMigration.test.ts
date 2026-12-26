import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { type Connection, migrationScript, migrationsBefore, selectRows } from './migrationReplay';

/** Replays the menu_composition_version migration (C-76) on the menus of an instance in service. */

const MIGRATION = '20261225120000_menu_composition_version';
const COLUMNS = '"id", "name", "slug", "type", "isPublic", "createdAt", "updatedAt"';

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

describe('menu_composition_version migration', () => {
  it('should keep the menus and give each one a version of its own', async () => {
    await db.executeScript(`
      INSERT INTO "Menu" ("id", "name", "slug", "type", "isPublic", "createdAt", "updatedAt") VALUES
        (1, 'Summer', 'summer', 'COCKTAILS', 1, 1700000000000, 1700000001000),
        (2, 'Aperitifs', 'aperitifs', 'APEROS', 0, 1700000000000, 1700000002000);
      INSERT INTO "MenuSection" ("id", "menuId", "name", "position") VALUES (1, 1, 'Classics', 0);
    `);
    const before = await selectRows(db, `SELECT ${COLUMNS} FROM "Menu" ORDER BY "id"`);

    await db.executeScript(migrationScript(MIGRATION));

    expect(await selectRows(db, `SELECT ${COLUMNS} FROM "Menu" ORDER BY "id"`)).toEqual(before);
    expect(await selectRows(db, 'SELECT "id" FROM "MenuSection"')).toHaveLength(1);
    const versions = await selectRows(db, 'SELECT "compositionVersion" AS "version" FROM "Menu"');
    expect(new Set(versions.map(({ version }) => version)).size).toBe(2);
    for (const { version } of versions) expect(version).toMatch(/^[0-9a-f]{32}$/);
  });

  it('should run on a database without menus', async () => {
    await db.executeScript(migrationScript(MIGRATION));

    expect(await selectRows(db, 'SELECT * FROM "Menu"')).toEqual([]);
  });
});
