import { afterEach, expect, it } from 'vitest';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import { getAuthToken, prisma, request, seedFullCocktail } from '../test/helpers';
import { migrationScript } from '../test/migrationReplay';
import { setupRestoreTests } from '../test/restore';

setupRestoreTests();

const MIGRATION = '20261231120000_cocktail_recipe_version';

/** A restore ends the sessions before it: signs in as the version now stored allows. */
async function sessionHeader(): Promise<{ Authorization: string }> {
  const { tokenVersion } = await prisma.user.findUniqueOrThrow({ where: { id: 1 } });
  return { Authorization: `Bearer ${getAuthToken(1, { tokenVersion })}` };
}

async function hasVersionColumn(): Promise<boolean> {
  const columns = await prisma.$queryRaw<{ name: string }[]>`PRAGMA table_info("Cocktail")`;
  return columns.some(({ name }) => name === 'recipeVersion');
}

/** What the next start does: the entrypoint applies the missing migration. */
async function migrate(): Promise<void> {
  for (const statement of migrationScript(MIGRATION).split(';')) {
    if (/^\s*(ALTER|UPDATE)/m.test(statement)) await prisma.$executeRawUnsafe(statement);
  }
}

afterEach(async () => {
  if (!(await hasVersionColumn())) await migrate();
});

it('should refuse a recipe read before the restore of a backup without versions', async () => {
  const { id } = await seedFullCocktail({ instructions: ['Shake'] });
  // The backup of an older version of Carta, then its upgrade
  await prisma.$executeRawUnsafe('ALTER TABLE "Cocktail" DROP COLUMN "recipeVersion"');

  await withBackupArchive(new AbortController().signal, async (backup) => {
    await migrate();
    const path = `/api/cocktails/${id}`;
    const get = async () => (await request.get(path).set(await sessionHeader())).body;
    const stirWith = async (recipeVersion: string) =>
      request
        .put(path)
        .set(await sessionHeader())
        .send({ recipeVersion, instructions: ['Stir'] });
    const beforeRestore = await get();

    await restoreBackup(backup);
    expect(await hasVersionColumn()).toBe(false);
    await migrate();

    const refused = await stirWith(beforeRestore.recipeVersion);
    expect(refused.status).toBe(409);
    expect(refused.body.details).toEqual({ reason: 'recipeVersionStale' });
    const restored = await get();
    expect(restored.instructions).toMatchObject([{ text: 'Shake' }]);

    expect((await stirWith(restored.recipeVersion)).status).toBe(200);
  });
});
