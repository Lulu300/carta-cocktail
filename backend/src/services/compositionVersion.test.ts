import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanDatabase,
  compositionVersion,
  prisma,
  seedMenu,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { otherWriter } from '../test/otherWriter';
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

function otherVersion(menuId: number, end: 'COMMIT' | 'ROLLBACK') {
  const sql = 'UPDATE "Menu" SET "compositionVersion" = ? WHERE "id" = ?';
  return otherWriter(sql, ['other', menuId], end);
}

describe('claimComposition against another SQLite connection', () => {
  it('should wait for its commit, then refuse the version it replaced', async () => {
    const { id } = await seedMenu();
    const version = await compositionVersion(id);
    await otherVersion(id, 'COMMIT');

    const claim = prisma.$transaction((tx) => claimComposition(tx, id, version));

    await expect(claim).rejects.toMatchObject({
      status: 409,
      details: { reason: 'compositionVersionStale' },
    });
    expect(await compositionVersion(id)).toBe('other');
  });

  it('should go on when the other one rolls back', async () => {
    const { id } = await seedMenu();
    const version = await compositionVersion(id);
    await otherVersion(id, 'ROLLBACK');

    const change = await prisma.$transaction((tx) => claimComposition(tx, id, version));

    expect(change.previousVersion).toBe(version);
    expect(await compositionVersion(id)).toBe(change.version);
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
