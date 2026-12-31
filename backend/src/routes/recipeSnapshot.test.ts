import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureSqlite } from '../lib/prisma';
import { updateCocktail } from '../services/cocktail/cocktailService';
import {
  authHeader,
  cleanDatabase,
  prisma,
  request,
  seedFullCocktail,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { TEST_DATABASE_PATH } from '../test/testDatabase';

/**
 * A recipe is read with a query for its row, then one for each of its lists. A write that lands
 * in between must not give the new lines with the version they replaced (task C-102).
 */

interface SqliteDatabase {
  prepare: (this: SqliteDatabase, sql: string) => { run: (...values: unknown[]) => unknown };
  exec: (sql: string) => unknown;
  close: () => unknown;
}
type DatabaseClass = { prototype: SqliteDatabase; new (path: string): SqliteDatabase };

let Database: DatabaseClass;
let journalMode: string;

beforeAll(async () => {
  // The package ships no types
  ({ default: Database } = await vi.importActual<{ default: DatabaseClass }>('better-sqlite3'));
  await setupTestDatabase();
  const [row] = await prisma.$queryRaw<{ journal_mode: string }[]>`PRAGMA journal_mode`;
  journalMode = row!.journal_mode;
  // As the server does: another connection can then commit while the recipe is read
  await configureSqlite(prisma, {});
});
afterAll(async () => {
  await prisma.$queryRawUnsafe(`PRAGMA journal_mode = ${journalMode}`);
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
});

const readRecipe = (id: number) => request.get(`/api/cocktails/${id}`).set(authHeader());

/** Runs `write` when the recipe is read, at the query of this table. */
function onceRead(table: string, write: () => unknown) {
  const { prepare } = Database.prototype;
  let written: unknown;
  const spy = vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (
    this: SqliteDatabase,
    sql,
  ) {
    if (sql.startsWith('SELECT') && sql.includes(`FROM \`main\`.\`${table}\` `))
      written ??= write() ?? true;
    return prepare.call(this, sql);
  });
  return async () => {
    spy.mockRestore();
    expect(written).toBeDefined();
    await written;
  };
}

const writers = [
  {
    name: 'another request',
    // It queues behind the query of the row, and so comes before the one of the lines
    table: 'Cocktail',
    write: (id: number, recipeVersion: string) =>
      updateCocktail(id, { ingredients: [], instructions: ['Stir'], recipeVersion }),
  },
  {
    name: 'another connection',
    // It commits at once
    table: 'CocktailIngredient',
    write: (id: number) => {
      const other = new Database(TEST_DATABASE_PATH);
      other.exec('BEGIN IMMEDIATE');
      other.prepare('DELETE FROM CocktailIngredient WHERE cocktailId = ?').run(id);
      other.prepare('UPDATE CocktailInstruction SET text = ? WHERE cocktailId = ?').run('Stir', id);
      other.prepare('UPDATE Cocktail SET recipeVersion = ? WHERE id = ?').run('other', id);
      other.exec('COMMIT');
      other.close();
    },
  },
];

describe('GET /api/cocktails/:id during a change of the recipe', () => {
  it.each(writers)(
    'should answer the lines and the steps of the version it gives: $name',
    async ({ table, write }) => {
      const { id } = await seedFullCocktail({ instructions: ['Shake'] });
      const before = (await readRecipe(id)).body;
      const finishWrite = onceRead(table, () => write(id, before.recipeVersion));

      const during = await readRecipe(id);
      await finishWrite();

      expect(during.status).toBe(200);
      expect(during.body).toEqual(before);
      const after = (await readRecipe(id)).body;
      expect(after).toMatchObject({ ingredients: [], instructions: [{ text: 'Stir' }] });
      expect(after.recipeVersion).not.toBe(before.recipeVersion);
    },
  );

  it('should wait for a long write, such as an import, rather than fail', async () => {
    const { id } = await seedFullCocktail();
    let started!: () => void;
    const isStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    // Longer than Prisma lets an interactive transaction wait by default (2 s)
    const write = prisma.$transaction(async (tx) => {
      await tx.cocktail.update({ where: { id }, data: { name: 'Slow' } });
      started();
      await new Promise((resolve) => setTimeout(resolve, 2_300));
    });
    await isStarted;

    const read = await readRecipe(id);

    await write;
    expect(read.status).toBe(200);
    expect(read.body.name).toBe('Slow');
  });
});
