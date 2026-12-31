import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanDatabase,
  prisma,
  recipeVersion,
  seedFullCocktail,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../../test/helpers';
import { otherWriter } from '../../test/otherWriter';
import { updateCocktail } from './cocktailService';

let journalMode: string;

async function setJournalMode(mode: string) {
  await prisma.$queryRawUnsafe(`PRAGMA journal_mode = ${mode}`);
}

beforeAll(async () => {
  await setupTestDatabase();
  const [row] = await prisma.$queryRaw<{ journal_mode: string }[]>`PRAGMA journal_mode`;
  journalMode = row!.journal_mode;
});
afterAll(async () => {
  await setJournalMode(journalMode);
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
});

/** Renames the recipe and changes its version, as another process on the same database would. */
function renameElsewhere(id: number, end: 'COMMIT' | 'ROLLBACK') {
  const sql = 'UPDATE "Cocktail" SET "name" = ?, "recipeVersion" = ? WHERE "id" = ?';
  return otherWriter(sql, ['Elsewhere', 'other', id], end);
}

function storedRecipe(id: number) {
  return prisma.cocktail.findUniqueOrThrow({ where: { id }, include: { instructions: true } });
}

describe('updateCocktail against another SQLite connection', () => {
  // A journal without WAL locks readers out during a commit: both modes run in production
  it.each(['WAL', 'DELETE'])(
    'should wait for its commit, then refuse the version it replaced (%s)',
    async (mode) => {
      await setJournalMode(mode);
      const { id } = await seedFullCocktail({ instructions: ['Shake'] });
      const version = await recipeVersion(id);
      await renameElsewhere(id, 'COMMIT');

      const update = updateCocktail(id, {
        name: 'Mine',
        instructions: ['Stir'],
        recipeVersion: version,
      });

      await expect(update).rejects.toMatchObject({
        status: 409,
        details: { reason: 'recipeVersionStale' },
      });
      expect(await storedRecipe(id)).toMatchObject({
        name: 'Elsewhere',
        recipeVersion: 'other',
        instructions: [{ text: 'Shake' }],
      });
    },
  );

  it('should replace the recipe when the other one rolls back', async () => {
    const { id } = await seedFullCocktail({ instructions: ['Shake'] });
    const version = await recipeVersion(id);
    await renameElsewhere(id, 'ROLLBACK');

    const updated = await updateCocktail(id, {
      name: 'Mine',
      instructions: ['Stir'],
      recipeVersion: version,
    });

    expect(await storedRecipe(id)).toMatchObject({
      name: 'Mine',
      recipeVersion: updated.recipeVersion,
      instructions: [{ text: 'Stir' }],
    });
    expect(updated.recipeVersion).not.toBe(version);
  });
});
