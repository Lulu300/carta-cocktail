import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  cleanDatabase,
  prisma,
  seedMenu,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { recordCompositionChange } from './compositionVersion';
import { readMenuDetail, replaceComposition } from './menuComposition';

beforeAll(async () => {
  await setupTestDatabase();
});
afterAll(async () => {
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
});

interface SqliteDatabase {
  prepare: (this: SqliteDatabase, sql: string) => unknown;
}

/** Runs `write` once the row of a menu is read, before its relations are. */
async function onceMenuRowRead(write: () => Promise<unknown>) {
  // The package ships no types
  const { default: Database } = await vi.importActual<{
    default: { prototype: SqliteDatabase };
  }>('better-sqlite3');
  const { prepare } = Database.prototype;
  let written: Promise<unknown> | undefined;
  const spy = vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (
    this: SqliteDatabase,
    sql,
  ) {
    if (sql.includes('FROM `main`.`Menu` ')) written ??= write();
    return prepare.call(this, sql);
  });
  return async () => {
    spy.mockRestore();
    await written;
  };
}

it('should never give a version newer than the items: a list made from them is refused', async () => {
  const menu = await seedMenu();
  const finishWrite = await onceMenuRowRead(() =>
    prisma.$transaction(async (tx) => {
      await tx.menuSection.create({ data: { menuId: menu.id, name: 'New', position: 0 } });
      return recordCompositionChange(tx, menu.id);
    }),
  );
  const read = await readMenuDetail(menu.id);
  await finishWrite();

  // The write landed in the middle of the read
  expect(read?.sections).toHaveLength(1);
  expect(read?.compositionVersion).toBe(menu.compositionVersion);
  await expect(
    prisma.$transaction((tx) =>
      replaceComposition(tx, menu, { cocktails: [] }, read?.compositionVersion),
    ),
  ).rejects.toMatchObject({
    status: 409,
    details: { reason: 'compositionVersionStale' },
  });
});

// In a transaction, the read would fail after 2 s
it('should wait for a long write, such as an import, rather than fail', async () => {
  const { id } = await seedMenu();
  let started!: () => void;
  const isStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const write = prisma.$transaction(
    async (tx) => {
      await tx.menuSection.create({ data: { menuId: id, name: 'New', position: 0 } });
      started();
      await new Promise((resolve) => setTimeout(resolve, 2_300));
    },
    { timeout: 10_000 },
  );
  await isStarted;

  const menu = await readMenuDetail(id);

  await write;
  expect(menu?.sections).toHaveLength(1);
});
