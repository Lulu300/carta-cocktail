import fs from 'node:fs';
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
  await teardownTestDatabase();
});

// This file has its own module state: a failed recovery must stay closed until restart.
it('keeps traffic out when even reconnecting to the previous database fails', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await withBackupArchive(new AbortController().signal, async (zipPath) => {
    vi.spyOn(prisma, '$connect')
      .mockRejectedValueOnce(new Error('switch'))
      .mockRejectedValueOnce(new Error('rollback'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rm = fs.rmSync;
    vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
      if (/\.db\.restore-\d{8}-\d{9}$/.test(String(target))) throw new Error('private');
      rm(target, options);
    });
    await expect(restoreBackup(zipPath)).rejects.toThrow('switch');
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Restore cleanup failed for the prepared database.',
    );
    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining('recovery failed'),
      new Error('rollback'),
    );
    await request.get('/api/health').expect(503, { status: 'unavailable' });
    await request.get('/api/public/settings').expect(503);
    await request.get('/uploads/photo.jpg').expect(503);
    await request.put('/api/settings').set(authHeader()).send({ siteName: 'Unsafe' }).expect(503);
    await expect(restoreBackup(zipPath)).rejects.toThrow('errors.restoreInProgress');
  });
});
