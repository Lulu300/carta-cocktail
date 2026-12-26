import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { config } from '../config';
import { configureSqlite } from '../lib/prisma';
import { gate, type Hold } from './gate';
import {
  cleanDatabase,
  prisma,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from './helpers';
import { removeSuiteUploadDir } from './uploadDir';

export function setupRestoreTests() {
  beforeAll(async () => {
    await setupTestDatabase();
    expect(await configureSqlite(prisma, {})).toBe('wal');
  });
  beforeEach(async () => {
    await cleanDatabase();
    await seedRequiredData();
    removeSuiteUploadDir(config.uploadDir);
    fs.mkdirSync(config.uploadDir);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await configureSqlite(prisma, { SQLITE_WAL: 'false' });
    await teardownTestDatabase();
  });
}

/** Holds the next request in authMiddleware, while it reads the user: before the route handler runs. */
export function holdNextAuthentication(finished?: () => void): Hold {
  const { held, release, wait } = gate();
  const findUnique = prisma.user.findUnique.bind(prisma.user);
  vi.spyOn(prisma.user, 'findUnique').mockImplementationOnce(
    (args) =>
      wait()
        .then(() => findUnique(args))
        .finally(finished) as ReturnType<typeof findUnique>,
  );
  return { held, release };
}
