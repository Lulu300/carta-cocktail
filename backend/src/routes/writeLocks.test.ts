import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import type { Response } from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config';
import { configureSqlite, createPrismaClient, serveWithoutLockWait } from '../lib/prisma';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import * as cocktailImage from '../services/cocktail/cocktailImage';
import * as cocktailService from '../services/cocktail/cocktailService';
import { derivedVariantNames } from '../services/cocktail/imageVariants';
import { withDatabaseLock } from '../test/databaseLock';
import { expectDocumentedResponse } from '../test/documentedResponse';
import { gate, sendTogether } from '../test/gate';
import {
  authHeader,
  prisma,
  request,
  seedApiToken,
  seedCategory,
  seedCocktail,
  seedFullCocktail,
  seedMenu,
} from '../test/helpers';
import { testImage, uploadedFile, writeStoredPhoto } from '../test/images';
import { setupRestoreTests } from '../test/restore';
import { TEST_DATABASE_URL } from '../test/testDatabase';

const other = createPrismaClient(TEST_DATABASE_URL);

setupRestoreTests();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await other.$disconnect();
});

const messages = {
  en: 'The database was busy. This change was not saved. Try again in a moment.',
  fr: 'La base de données était occupée. Cette modification n’a pas été enregistrée. Réessayez dans un instant.',
};

function expectBusy(res: Response, language: keyof typeof messages = 'en') {
  expect(res.status).toBe(503);
  expect(res.body).toEqual({ error: messages[language] });
  expect(res.headers).not.toHaveProperty('retry-after');
  expectDocumentedResponse(res);
}

const busyDriver = {
  name: 'DriverAdapterError',
  cause: { kind: 'SocketTimeout', originalCode: 'SQLITE_BUSY' },
};

function expectLogged(code: 'P1008' | 'P2010' | 'COMMIT') {
  const failure =
    code === 'COMMIT' ? busyDriver : { code, meta: { driverAdapterError: busyDriver } };
  expect(vi.mocked(console.error).mock.lastCall?.[0]).toMatchObject(failure);
}

function createUnit(header = authHeader()) {
  return request.post('/api/units').set(header).send({ name: 'Ounce', abbreviation: 'oz' });
}

describe.each([
  { journal: 'wal', mode: 'writer' },
  { journal: 'delete', mode: 'writer' },
  { journal: 'delete', mode: 'reader' },
] as const)('$journal journal with an external $mode', ({ journal, mode }) => {
  beforeEach(async () => {
    expect(await configureSqlite(prisma, { SQLITE_WAL: String(journal === 'wal') })).toBe(journal);
    await serveWithoutLockWait();
  });

  it('refuses writes while serving guests, rolls everything back and accepts one manual resend', async () => {
    const menu = await seedMenu();
    const photo = 'original.jpg';
    const original = await writeStoredPhoto(photo);
    const cocktail = await seedCocktail({ imagePath: photo });
    const image = await testImage();
    const header = authHeader();
    const inserts = vi.spyOn(prisma.ingredient, 'create');
    const ingredient = () => request.post('/api/ingredients').set(header).send({ name: 'Mint' });
    const settings = () => request.put('/api/settings').set(header).send({ siteName: 'New bar' });
    const category = () =>
      request
        .post('/api/categories')
        .set(header)
        .set('Accept-Language', 'fr')
        .send({ name: 'Berry', type: 'FRUIT' });
    const composition = () =>
      request
        .put(`/api/menus/${menu.id}`)
        .set(header)
        .send({
          cocktails: [{ cocktailId: cocktail.id }],
          compositionVersion: menu.compositionVersion,
        });
    const upload = () =>
      request
        .post(`/api/cocktails/${cocktail.id}/image`)
        .set(header)
        .attach('image', image, 'new.jpg');

    async function unchanged() {
      expect(await other.ingredient.count()).toBe(0);
      expect(await other.siteSettings.findUnique({ where: { id: 1 } })).toMatchObject({
        siteName: 'Test Carta',
      });
      expect(await other.category.count()).toBe(0);
      expect(await other.categoryType.count({ where: { name: 'FRUIT' } })).toBe(0);
      expect(await other.menuCocktail.count()).toBe(0);
      expect(await other.menu.findUnique({ where: { id: menu.id } })).toEqual(menu);
      expect(await other.cocktail.findUnique({ where: { id: cocktail.id } })).toEqual(cocktail);
      expect(fs.readdirSync(config.uploadDir)).toEqual([photo]);
      expect(fs.readFileSync(uploadedFile(photo))).toEqual(original);
    }

    await withDatabaseLock(mode, async () => {
      const [write, read] = await Promise.all([ingredient(), request.get('/api/public/menus')]);
      expectBusy(write);
      expectLogged('P1008');
      expect(read.status).toBe(200);
      expectBusy(await settings());
      expectLogged('P1008');
      expectBusy(await category(), 'fr');
      expectLogged(mode === 'reader' ? 'COMMIT' : 'P1008');
      expectBusy(await composition());
      expectLogged(mode === 'reader' ? 'COMMIT' : 'P2010');
      expectBusy(await upload());
      // An open transaction left after COMMIT would show its rows to this client.
      expect(await prisma.cocktail.findUnique({ where: { id: cocktail.id } })).toEqual(cocktail);
      await unchanged();
    });
    await delay(1000);
    await unchanged();
    expect(inserts).toHaveBeenCalledOnce();

    await ingredient().expect(201);
    expect(inserts).toHaveBeenCalledTimes(2);
    await settings().expect(200);
    await category().expect(201);
    const updated = await composition().expect(200);
    const uploaded = await upload().expect(200);
    expect(await other.ingredient.count()).toBe(1);
    expect(await other.siteSettings.findUnique({ where: { id: 1 } })).toMatchObject({
      siteName: 'New bar',
    });
    expect(await other.category.findMany()).toMatchObject([{ name: 'Berry', type: 'FRUIT' }]);
    expect(await other.categoryType.count({ where: { name: 'FRUIT' } })).toBe(1);
    expect(await other.menuCocktail.findMany()).toMatchObject([
      { menuId: menu.id, cocktailId: cocktail.id },
    ]);
    expect(updated.body.composition.version).not.toBe(menu.compositionVersion);
    expect(await other.menu.findUnique({ where: { id: menu.id } })).toMatchObject({
      compositionVersion: updated.body.composition.version,
    });
    const { imagePath } = uploaded.body;
    expect(await other.cocktail.findUnique({ where: { id: cocktail.id } })).toMatchObject({
      imagePath,
    });
    expect(fs.readdirSync(config.uploadDir).sort()).toEqual(
      [imagePath, ...derivedVariantNames(imagePath)].sort(),
    );
  });

  it('keeps session and token reads available even when first use or rehash cannot be recorded', async () => {
    const fresh = await seedApiToken();
    const recent = await seedApiToken();
    await request.get('/api/units').set(recent.header).expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: 1 } });
    const tokens = await prisma.apiToken.findMany({ orderBy: { id: 'asc' } });
    expect(tokens.map((token) => token.lastUsedAt)).toEqual([null, expect.any(Date)]);
    async function unchanged() {
      expect(await other.user.findUnique({ where: { id: 1 } })).toEqual(user);
      expect(await other.apiToken.findMany({ orderBy: { id: 'asc' } })).toEqual(tokens);
      expect(await other.unit.count()).toBe(0);
    }
    await withDatabaseLock(mode, async () => {
      for (const header of [authHeader(), fresh.header, recent.header]) {
        await request.get('/api/units').set(header).expect(200);
        expectBusy(await createUnit(header));
      }
      expect(console.warn).toHaveBeenCalledTimes(2);
      await request
        .post('/api/auth/login')
        .send({ email: user.email, password: 'testpass123' })
        .expect(200);
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('rehash'),
        expect.any(Error),
      );
      await unchanged();
    });
    await delay(1000);
    await unchanged();
    await createUnit(fresh.header).expect(201);
    expect(await other.unit.count()).toBe(1);
    expect(
      (await other.apiToken.findUniqueOrThrow({ where: { id: fresh.id } })).lastUsedAt,
    ).toBeInstanceOf(Date);
  });
});

it('keeps the saved recipe when the separate photo request is refused', async () => {
  await configureSqlite(prisma, {});
  await serveWithoutLockWait();
  const create = vi.spyOn(cocktailService, 'createCocktail');
  const upload = vi.spyOn(cocktailImage, 'setImage');
  const header = authHeader();
  const name = 'Mojito';
  const { body } = await request.post('/api/cocktails').set(header).send({ name }).expect(201);
  const recipe = await other.cocktail.findUniqueOrThrow({ where: { id: body.id } });
  expect(recipe).toMatchObject({ name, imagePath: null });
  const image = await testImage();

  async function onlyRecipeSaved() {
    expect(await other.cocktail.findMany()).toEqual([recipe]);
    expect(fs.readdirSync(config.uploadDir)).toEqual([]);
    expect(create).toHaveBeenCalledOnce();
    expect(upload).toHaveBeenCalledOnce();
  }

  await withDatabaseLock('writer', async () => {
    const res = await request
      .post(`/api/cocktails/${body.id}/image`)
      .set(header)
      .set('Accept-Language', 'fr')
      .attach('image', image, 'mojito.jpg');
    await onlyRecipeSaved();
    expectBusy(res, 'fr');
  });
  await delay(1000);
  await onlyRecipeSaved();
});

it('preserves refusals made before the write', async () => {
  await serveWithoutLockWait();
  const readOnly = await seedApiToken({ scope: 'READ_ONLY' });
  const category = await seedCategory();
  await withDatabaseLock('writer', async () => {
    await request.post('/api/units').set(authHeader()).send({}).expect(400);
    await request.post('/api/units').send({}).expect(401);
    await createUnit(readOnly.header).expect(403);
    await request
      .put('/api/categories/999999')
      .set(authHeader())
      .send({ name: 'Missing' })
      .expect(404);
    await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: category.name, type: 'NEW' })
      .expect(409);
  });
});

it('keeps the existing read and backup errors when an exclusive lock also blocks authentication', async () => {
  await configureSqlite(prisma, { SQLITE_WAL: 'false' });
  await serveWithoutLockWait();
  await withDatabaseLock('exclusive', async () => {
    await request.get('/api/public/menus').expect(500);
    await request.post('/api/bottles/export').set(authHeader()).expect(500);
    await request
      .post('/api/auth/login')
      .send({ email: 'admin@test.local', password: 'testpass123' })
      .expect(500);
    await request.post('/api/backup/import').set(authHeader()).expect(500);
    expectBusy(await createUnit());
  });
});

it('treats a blocked evening simulation as a read under an exclusive lock', async () => {
  expect(await configureSqlite(prisma, { SQLITE_WAL: 'false' })).toBe('delete');
  await serveWithoutLockWait();
  const { id } = await seedFullCocktail();
  const stock = await prisma.bottle.findMany();
  const session = authHeader();
  const simulate = () =>
    request
      .post('/api/availability/evening')
      .set(session)
      .send({ recipes: [{ cocktailId: id, glasses: 1 }] });
  const before = await simulate().expect(200);
  await withDatabaseLock('exclusive', async () => {
    for (const [language, error] of [
      ['en', 'Internal server error'],
      ['fr', 'Erreur interne du serveur'],
    ]) {
      const blocked = await simulate().set('Accept-Language', language);
      expectLogged('P1008');
      expect.soft(blocked.status).toBe(500);
      expect.soft(blocked.body).toEqual({ error });
    }
  });
  await simulate().expect(200, before.body);
  expect(await prisma.bottle.findMany()).toEqual(stock);
});

it('keeps the serving timeout after replacing the database and reconnecting', async () => {
  await configureSqlite(prisma, {});
  await serveWithoutLockWait();
  await withBackupArchive(new AbortController().signal, async (path) => {
    await restoreBackup(path);
  });
  expect(await prisma.$queryRaw`PRAGMA busy_timeout`).toEqual([{ timeout: 0n }]);
});

it('reports a stale WAL snapshot even after the other writer has committed', async () => {
  await configureSqlite(prisma, {});
  await serveWithoutLockWait();
  const transact = prisma.$transaction.bind(prisma);
  vi.spyOn(prisma, '$transaction').mockImplementationOnce((run) =>
    transact(async (tx) => {
      await tx.unit.count();
      await other.siteSettings.update({ where: { id: 1 }, data: { siteName: 'Changed' } });
      return run(tx);
    }),
  );
  expectBusy(await createUnit());
  expect(vi.mocked(console.error).mock.lastCall?.[0]).toMatchObject({
    code: 'P1008',
    meta: { driverAdapterError: { cause: { originalCode: 'SQLITE_BUSY_SNAPSHOT' } } },
  });
  expect(await other.unit.count()).toBe(0);
  await createUnit().expect(201);
});

it('keeps a raw query on a read-only connection at 500', async () => {
  const menu = await seedMenu();
  await prisma.$executeRawUnsafe('PRAGMA query_only = ON');
  try {
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ cocktails: [], compositionVersion: menu.compositionVersion });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(vi.mocked(console.error).mock.lastCall?.[0]).toMatchObject({
      code: 'P2010',
      meta: { driverAdapterError: { cause: { originalCode: 'SQLITE_READONLY' } } },
    });
  } finally {
    await prisma.$executeRawUnsafe('PRAGMA query_only = OFF');
  }
});

describe('waiting for the server connection', () => {
  beforeEach(async () => {
    await configureSqlite(prisma, {});
    await serveWithoutLockWait();
  });

  it('lets authentication queue for longer than maxWait when the transaction is already open', async () => {
    const transact = prisma.$transaction.bind(prisma);
    // sendTogether releases its gate once authentication has asked for the user.
    vi.spyOn(prisma, '$transaction').mockImplementationOnce((run) =>
      transact(async (tx) => {
        const result = await run(tx);
        await delay(2300);
        return result;
      }),
    );
    const [answer] = await sendTogether(prisma, [createUnit()]);
    expect(answer.status).toBe(201);
    expect(await other.unit.count()).toBe(1);
  });

  // Hold a real request just after authentication, as it asks for its transaction.
  function afterAuthentication(header: ReturnType<typeof authHeader>) {
    const hold = gate();
    const transact = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (run) => {
      await hold.wait();
      return transact(run);
    });
    const response = createUnit(header).then((res) => res);
    return { ...hold, response, transact };
  }

  it.each(['session', 'recent token'])(
    'never starts the queued transaction after maxWait (%s)',
    async (kind) => {
      const header = kind === 'session' ? authHeader() : (await seedApiToken()).header;
      await request.get('/api/units').set(header).expect(200);
      const pending = afterAuthentication(header);
      expect(await Promise.race([pending.held, pending.response])).toBeUndefined();
      const blocker = pending.transact(async () => {
        pending.release();
        await delay(2700);
      });
      try {
        const res = await Promise.race([pending.response, blocker]);
        if (!res) throw new Error('Expected maxWait to expire before the holder finished');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'Internal server error' });
        expect(console.error).toHaveBeenCalledWith(
          expect.objectContaining({
            code: 'P2028',
            message: expect.stringContaining('Unable to start a transaction'),
          }),
        );
        expect(await other.unit.count()).toBe(0);
      } finally {
        pending.release();
        await Promise.all([blocker, pending.response]);
      }
      await delay(1000);
      expect(await other.unit.count()).toBe(0);
      await createUnit(header).expect(201);
      expect(await other.unit.count()).toBe(1);
    },
  );

  it('finishes the queued write when the holder only runs synchronous SQLite queries', async () => {
    const pending = afterAuthentication(authHeader());
    expect(await Promise.race([pending.held, pending.response])).toBeUndefined();
    try {
      await pending.transact(async (tx) => {
        pending.release();
        const start = performance.now();
        // No timer or I/O turn to fire maxWait. Keep individual statements short.
        while (performance.now() - start < 2300) {
          await tx.$queryRaw`WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i<50000) SELECT sum(i) FROM n`;
        }
      });
    } finally {
      pending.release();
      await pending.response;
    }
    expect((await pending.response).status).toBe(201);
    expect(await other.unit.count()).toBe(1);
  });

  it('rolls back a started transaction that expires at the default timeout', async () => {
    const transact = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce((run) =>
      transact(async (tx) => {
        const result = await run(tx);
        await delay(5300);
        return result;
      }),
    );
    const res = await createUnit();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(console.error).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'P2028',
        message: expect.stringMatching(/expired transaction.*5000/),
      }),
    );
    expect(await other.unit.count()).toBe(0);
    await createUnit().expect(201);
  });
});
