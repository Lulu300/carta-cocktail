import fs from 'node:fs';
import { TEST_DATABASE_PATH } from '../test/testDatabase';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { restoreBackup, withBackupArchive } from './backupService';
import {
  authHeader,
  cleanDatabase,
  prisma,
  request,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';

beforeAll(async () => {
  await setupTestDatabase();
  await cleanDatabase();
  await seedRequiredData();
});
afterAll(async () => {
  vi.restoreAllMocks();
  fs.rmdirSync(TEST_DATABASE_PATH + '.restore-pending');
  fs.rmSync(TEST_DATABASE_PATH + '.restore-20261229-080000500');
  await teardownTestDatabase();
});

// This file has its own module state: a failed recovery must stay closed until restart.
it('keeps traffic out when even reconnecting to the previous database fails', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T08:00:00.500Z') });
  await withBackupArchive(new AbortController().signal, async (zipPath) => {
    vi.spyOn(prisma, '$connect')
      .mockRejectedValueOnce(new Error('switch'))
      .mockRejectedValueOnce(new Error('rollback'));
    const cleanup = vi.spyOn(fs, 'rmSync');
    await expect(restoreBackup(zipPath)).rejects.toThrow('Restore recovery required');
    expect(fs.readdirSync(TEST_DATABASE_PATH + '.restore-pending')).toEqual([]);
    expect(
      cleanup.mock.calls.some(([target]) => /\.db\.restore-\d{8}-\d{9}$/.test(String(target))),
    ).toBe(false);
    await request.get('/api/health').expect(503, { status: 'unavailable' });
    await request.get('/api/public/settings').expect(503);
    await request.get('/uploads/photo.jpg').expect(503);
    await request.put('/api/settings').set(authHeader()).send({ siteName: 'Unsafe' }).expect(503);
    await expect(restoreBackup(zipPath)).rejects.toThrow('errors.restoreInProgress');
  });
  vi.useRealTimers();
});
