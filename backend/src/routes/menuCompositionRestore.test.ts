import { afterEach, expect, it } from 'vitest';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import {
  getAuthToken,
  prisma,
  request,
  seedCocktail,
  seedMenu,
  seedMenuSection,
} from '../test/helpers';
import { migrationScript } from '../test/migrationReplay';
import { setupRestoreTests } from '../test/restore';

setupRestoreTests();

const MIGRATION = '20261225120000_menu_composition_version';

/** A restore ends the sessions before it: signs in as the version now stored allows. */
async function sessionHeader(): Promise<{ Authorization: string }> {
  const { tokenVersion } = await prisma.user.findUniqueOrThrow({ where: { id: 1 } });
  return { Authorization: `Bearer ${getAuthToken(1, { tokenVersion })}` };
}

async function hasVersionColumn(): Promise<boolean> {
  const columns = await prisma.$queryRaw<{ name: string }[]>`PRAGMA table_info("Menu")`;
  return columns.some(({ name }) => name === 'compositionVersion');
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

it('should refuse a composition read before the restore of a backup without versions', async () => {
  const menu = await seedMenu({ isPublic: false });
  const section = await seedMenuSection(menu.id);
  const cocktail = await seedCocktail();
  // The backup of an older version of Carta, then its upgrade
  await prisma.$executeRawUnsafe('ALTER TABLE "Menu" DROP COLUMN "compositionVersion"');

  await withBackupArchive(new AbortController().signal, async (backup) => {
    await migrate();
    const path = `/api/menus/${menu.id}`;
    const get = async () => (await request.get(path).set(await sessionHeader())).body;
    const addWith = async (compositionVersion: string) =>
      request
        .put(path)
        .set(await sessionHeader())
        .send({ compositionVersion, cocktails: [{ cocktailId: cocktail.id }] });
    const beforeRestore = await get();

    await restoreBackup(backup);
    expect(await hasVersionColumn()).toBe(false);
    await migrate();

    const refused = await addWith(beforeRestore.compositionVersion);
    expect(refused.status).toBe(409);
    expect(refused.body.details).toEqual({ reason: 'compositionVersionStale' });
    const restored = await get();
    expect(restored).toMatchObject({ sections: [{ id: section.id }], cocktails: [] });

    expect((await addWith(restored.compositionVersion)).status).toBe(200);
    expect((await get()).cocktails).toHaveLength(1);
  });
});
