import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../app';
import { config } from '../config';
import { configureSqlite, createPrismaClient } from '../lib/prisma';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import { backfillImageVariants } from '../services/cocktail/imageVariants';
import { gate } from '../test/gate';
import {
  authHeader,
  cleanDatabase,
  connectMcpClient,
  listenOnLoopback,
  prisma,
  request,
  seedApiToken,
  seedBottle,
  seedCocktail,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { testImage, uploadedFile, writeStoredPhoto } from '../test/images';
import { TEST_DATABASE_DIR } from '../test/testDatabase';
import { removeSuiteUploadDir } from '../test/uploadDir';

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

function holdNextPhotoRename() {
  const hold = gate();
  const rename = fs.promises.rename;
  vi.spyOn(fs.promises, 'rename').mockImplementationOnce(async (...args) => {
    await hold.wait();
    return rename(...args);
  });
  return hold;
}

const maintenanceMessage =
  'A backup is being restored. This operation is temporarily unavailable. Try again after the restore.';

it('keeps API, MCP and photos readable without incidental writes during preparation', async () => {
  const token = await seedApiToken();
  const bottle = await seedBottle({ remainingPercent: 80 });
  const image = await writeStoredPhoto('live.jpg', await testImage());
  await prisma.siteSettings.deleteMany();
  const server = await listenOnLoopback();
  const clients: Client[] = [];
  const hold = holdNextPhotoRename();
  try {
    await withBackupArchive(new AbortController().signal, async (zipPath) => {
      // Hold the first pass with a partial file and queue a second one.
      await seedCocktail({ imagePath: 'live.jpg' });
      const first = backfillImageVariants(prisma);
      const queued = backfillImageVariants(prisma);
      await hold.held;
      const restoring = restoreBackup(zipPath);
      try {
        await request
          .get('/api/public/settings')
          .expect(200, { siteName: 'Carta Cocktail', siteIcon: '' });
        await request.get('/api/settings').set(token.header).expect(200);
        await request.get('/api/health').expect(200);
        expect((await request.get('/uploads/live.jpg').expect(200)).body).toEqual(image);
        await request
          .put('/api/settings')
          .set(authHeader())
          .send({ siteName: 'New' })
          .expect(503, { error: maintenanceMessage });
        await request
          .post('/api/cocktails/1/image')
          .set(authHeader())
          .set('Accept-Language', 'fr')
          .attach('image', image, 'new.jpg')
          .expect(503, {
            error:
              'Restauration en cours. Cette opération est temporairement indisponible. Réessayez après la restauration.',
          });
        const endpoint = new URL(`http://127.0.0.1:${server.port}/api/mcp`);
        const client = await connectMcpClient(endpoint, token.header, clients);
        const read = await client.callTool({ name: 'list_bottles', arguments: {} });
        expect(read.isError).not.toBe(true);
        const write = await client.callTool({
          name: 'update_bottle',
          arguments: { id: bottle.id, remainingPercent: 0 },
        });
        expect(write.isError).toBe(true);
        expect(write.content).toEqual([
          { type: 'text', text: JSON.stringify({ status: 503, error: maintenanceMessage }) },
        ]);
        expect(
          (await prisma.bottle.findUniqueOrThrow({ where: { id: bottle.id } })).remainingPercent,
        ).toBe(80);
        expect(await prisma.siteSettings.count()).toBe(0);
        expect(
          (await prisma.apiToken.findUniqueOrThrow({ where: { id: token.id } })).lastUsedAt,
        ).toBeNull();
        expect(await backfillImageVariants(prisma)).toBeNull();
      } finally {
        hold.release();
        await restoring;
      }
      expect(await first).toEqual({ created: 3, failed: 0 });
      expect(await queued).toEqual({ created: 0, failed: 0 });
      expect(fs.readdirSync(config.uploadDir)).toEqual(['live.jpg']);
    });
  } finally {
    hold.release();
    await Promise.all(clients.map((client) => client.close()));
    server.close();
  }
});

it('includes a disconnected writer in the previous database, never the replacement', async () => {
  await withBackupArchive(new AbortController().signal, async (zipPath) => {
    const dir = path.join(TEST_DATABASE_DIR, 'backups');
    const before = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    const hold = gate();
    const update = prisma.siteSettings.upsert.bind(prisma.siteSettings);
    vi.spyOn(prisma.siteSettings, 'upsert').mockImplementationOnce(
      (args) => hold.wait().then(() => update(args)) as ReturnType<typeof update>,
    );
    const server = http.createServer(app);
    const listener = await listenOnLoopback(server);
    const closed = new Promise<void>((resolve) => {
      server.once('request', (_req, res: http.ServerResponse) => res.once('close', resolve));
    });
    const client = http.request({
      host: '127.0.0.1',
      port: listener.port,
      path: '/api/settings',
      method: 'PUT',
      headers: { ...authHeader(), 'Content-Type': 'application/json' },
    });
    client.on('error', () => {});
    client.end(JSON.stringify({ siteName: 'Accepted' }));
    try {
      await hold.held;
      client.destroy();
      await closed;
      const restoring = restoreBackup(zipPath);
      try {
        await request.get('/api/public/settings').expect(200);
        await request
          .put('/api/settings')
          .set(authHeader())
          .send({ siteName: 'Too late' })
          .expect(503);
      } finally {
        hold.release();
        await restoring;
      }
      const copy = fs.readdirSync(dir).find((name) => !before.includes(name));
      expect(copy).toBeDefined();
      const previous = createPrismaClient(`file:${path.join(dir, copy!)}`);
      try {
        expect((await previous.siteSettings.findFirstOrThrow()).siteName).toBe('Accepted');
      } finally {
        await previous.$disconnect();
      }
      expect((await prisma.siteSettings.findFirstOrThrow()).siteName).toBe('Test Carta');
    } finally {
      hold.release();
      listener.close();
    }
  });
});

it('finishes every file and database change of an admitted upload before replacing it', async () => {
  const cocktail = await seedCocktail();
  await withBackupArchive(new AbortController().signal, async (zipPath) => {
    const hold = holdNextPhotoRename();
    const upload = request
      .post(`/api/cocktails/${cocktail.id}/image`)
      .set(authHeader())
      .attach('image', await testImage(), 'new.jpg')
      .then((res) => res);
    await hold.held;
    const restoring = restoreBackup(zipPath);
    try {
      await request.get('/api/public/menus').expect(200);
      await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader()).expect(503);
    } finally {
      hold.release();
      await restoring;
    }
    const response = await upload;
    expect(response.status).toBe(200);
    expect(fs.existsSync(uploadedFile(response.body.imagePath))).toBe(false);
    expect(fs.readdirSync(config.uploadDir)).toEqual([]);
    expect(
      (await prisma.cocktail.findUniqueOrThrow({ where: { id: cocktail.id } })).imagePath,
    ).toBeNull();
  });
});
