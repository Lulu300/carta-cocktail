import Database from 'better-sqlite3';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureSqlite } from '../lib/prisma';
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

let journalMode: string;

beforeAll(async () => {
  await setupTestDatabase();
  const [row] = await prisma.$queryRaw<{ journal_mode: string }[]>`PRAGMA journal_mode`;
  journalMode = row!.journal_mode;
  // As the server does: the other connection can then commit while the recipe is read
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

/** Commits another recipe from another connection, just before the lines are read. */
function changeBeforeLines(id: number) {
  // Bound to each connection when it is called: `this` is the one that reads
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const prepare = Database.prototype.prepare;
  const change = vi.fn(() => {
    const other = new Database(TEST_DATABASE_PATH);
    other.transaction(() => {
      other.prepare('UPDATE CocktailInstruction SET text = ? WHERE cocktailId = ?').run('Stir', id);
      other.prepare('UPDATE CocktailIngredient SET quantity = 9 WHERE cocktailId = ?').run(id);
      other.prepare('UPDATE Cocktail SET recipeVersion = ? WHERE id = ?').run('other', id);
    })();
    other.close();
  });
  const spy = vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (
    this: Database.Database,
    sql: string,
  ) {
    if (/^SELECT.*FROM `main`.`CocktailIngredient`/s.test(sql) && !change.mock.calls.length)
      change();
    return prepare.call(this, sql);
  });
  return { change, restore: () => spy.mockRestore() };
}

describe('GET /api/cocktails/:id during a change of the recipe', () => {
  it('should answer the lines and the steps of the version it gives', async () => {
    const { id } = await seedFullCocktail({ instructions: ['Shake'] });
    const before = (await readRecipe(id)).body;
    const { change, restore } = changeBeforeLines(id);

    const during = await readRecipe(id);
    restore();

    expect(change).toHaveBeenCalledOnce();
    expect(during.status).toBe(200);
    expect(during.body).toEqual(before);
    const after = (await readRecipe(id)).body;
    expect(after).toMatchObject({ recipeVersion: 'other', instructions: [{ text: 'Stir' }] });
    expect(after.ingredients[0].quantity).toBe(9);
  });

  it('should wait for a long write instead of failing', async () => {
    const { id } = await seedFullCocktail();
    // Longer than Prisma lets an interactive transaction wait before it starts (2 s)
    const write = prisma.$transaction(async (tx) => {
      await tx.cocktail.update({ where: { id }, data: { name: 'Slow' } });
      await new Promise((resolve) => setTimeout(resolve, 2300));
    });

    const read = await readRecipe(id);

    await write;
    expect(read.status).toBe(200);
    expect(read.body.name).toBe('Slow');
  });
});
