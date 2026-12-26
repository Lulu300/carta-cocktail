import { Worker } from 'node:worker_threads';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanDatabase,
  compositionVersion,
  prisma,
  seedMenu,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { TEST_DATABASE_PATH } from '../test/testDatabase';
import { claimComposition, recordCompositionChange } from './compositionVersion';

beforeAll(async () => {
  await setupTestDatabase();
});
afterAll(async () => {
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
});

const HOLD_MS = 200;

/**
 * Another writer, on its own SQLite connection and thread: it changes the version, says so while
 * it still holds the write lock, then ends its transaction with `end`. A second connection in
 * this thread would not do: better-sqlite3 waits for the lock synchronously, so the first one
 * could never release it.
 */
async function otherWriter(menuId: number, end: 'COMMIT' | 'ROLLBACK'): Promise<Worker> {
  const worker = new Worker(
    `const { parentPort, workerData } = require('node:worker_threads');
     const db = require('better-sqlite3')(workerData.path);
     db.exec('BEGIN IMMEDIATE');
     db.prepare('UPDATE "Menu" SET "compositionVersion" = ? WHERE "id" = ?').run('other', workerData.menuId);
     parentPort.postMessage('locked');
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workerData.holdMs);
     db.exec(workerData.end);
     db.close();`,
    { eval: true, workerData: { path: TEST_DATABASE_PATH, menuId, end, holdMs: HOLD_MS } },
  );
  await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  return worker;
}

describe('claimComposition against another SQLite connection', () => {
  it('should wait for its commit, then refuse the version it replaced', async () => {
    const { id } = await seedMenu();
    const version = await compositionVersion(id);
    const other = await otherWriter(id, 'COMMIT');

    const claim = prisma.$transaction((tx) => claimComposition(tx, id, version));

    await expect(claim).rejects.toMatchObject({
      status: 409,
      details: { reason: 'compositionVersionStale' },
    });
    expect(await compositionVersion(id)).toBe('other');
    await other.terminate();
  });

  it('should go on when the other one rolls back', async () => {
    const { id } = await seedMenu();
    const version = await compositionVersion(id);
    const other = await otherWriter(id, 'ROLLBACK');

    const change = await prisma.$transaction((tx) => claimComposition(tx, id, version));

    expect(change.previousVersion).toBe(version);
    expect(await compositionVersion(id)).toBe(change.version);
    await other.terminate();
  });
});

describe('versions', () => {
  it('should never come back, so an outdated one cannot match again', async () => {
    const { id } = await seedMenu();
    const versions = new Set([await compositionVersion(id)]);
    for (let i = 0; i < 5; i += 1)
      versions.add((await recordCompositionChange(prisma, id)).version);

    expect(versions.size).toBe(6);
  });

  it('should answer not found for the change of an unknown menu', async () => {
    await expect(recordCompositionChange(prisma, 9999)).rejects.toMatchObject({ code: 'P2025' });
    await expect(claimComposition(prisma, 9999, 'any')).rejects.toMatchObject({ code: 'P2025' });
  });
});
