import type { Client } from '@modelcontextprotocol/client';
import { expect, it, vi } from 'vitest';
import { BadRequestError } from '../errors';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import { beginSwitch, withRestore } from '../services/maintenance';
import { gate } from '../test/gate';
import {
  authHeader,
  connectMcpClient,
  listenOnLoopback,
  prisma,
  request,
  seedApiToken,
  seedBottle,
  seedCocktail,
} from '../test/helpers';
import { setupRestoreTests } from '../test/restore';

setupRestoreTests();

const recipe = {
  version: 1,
  cocktail: {
    name: 'Negroni',
    ingredients: [
      { sourceType: 'CATEGORY', sourceName: 'Gin', quantity: 3, unit: { abbreviation: 'cl' } },
    ],
  },
};

it('keeps only read-only POST operations available during preparation', async () => {
  const { id } = await seedCocktail();
  const bottle = await seedBottle();
  const readOnly = await seedApiToken({ scope: 'READ_ONLY' });
  const list = await request.get('/api/bottles').set(authHeader()).expect(200);
  const stockVersion = list.headers['x-stock-version'];
  const exportFile = await request.get('/api/bottles/export').set(authHeader()).expect(200);
  const postReads = [
    () => request.post('/api/cocktails/export').send({ ids: [id] }),
    () => request.post('/api/bottles/export').send({ ids: [bottle.id], stockVersion }),
    () => request.post('/api/cocktails/import/preview').send(recipe),
    () =>
      request
        .post('/api/bottles/import/preview')
        .attach('file', Buffer.from(JSON.stringify(exportFile.body)), 'bottles.json'),
  ];
  await withRestore(async () => {
    const results = await Promise.all(postReads.map((post) => post().set(authHeader())));
    expect(results.map((result) => result.status)).toEqual([200, 200, 200, 200]);
    for (const post of postReads) {
      await post().set(readOnly.header).expect(403);
      await post().expect(401);
    }
    await request
      .post('/API/Cocktails/Export/')
      .set(authHeader())
      .send({ ids: [id] })
      .expect(200);
    for (const type of ['cocktails', 'bottles']) {
      await request.post(`/api/${type}/import/confirm`).set(authHeader()).send({}).expect(503);
    }
    await request.get('/api/backup/export').set(authHeader()).expect(409);
    await request.post('/api/backup/import').set(authHeader()).expect(409);
    await beginSwitch();
    for (const post of postReads) await post().set(authHeader()).expect(503);
  });
  expect(await prisma.cocktail.count()).toBe(1);
  expect(await prisma.bottle.count()).toBe(1);
});

it('permits MCP previews and batch export in Code Mode without broadening token scopes', async () => {
  const { id } = await seedCocktail();
  await request
    .put('/api/settings/code-mode')
    .set(authHeader())
    .send({ enabled: true })
    .expect(200);
  const token = await seedApiToken();
  const readOnly = await seedApiToken({ scope: 'READ_ONLY' });
  const server = await listenOnLoopback();
  const endpoint = new URL(`http://127.0.0.1:${server.port}/api/mcp`);
  const clients: Client[] = [];
  try {
    await withRestore(async () => {
      const client = await connectMcpClient(endpoint, token.header, clients);
      const reader = await connectMcpClient(endpoint, readOnly.header, clients);
      const name = 'preview_cocktail_import';
      expect((await reader.listTools()).tools.map((t) => t.name)).not.toContain(name);
      const preview = await client.callTool({ name, arguments: recipe });
      expect(preview.isError).toBeFalsy();
      const code = `async () => (await codemode.request({method:'POST',path:'/api/cocktails/export',body:{ids:[${id}]}})).status`;
      const batch = await client.callTool({ name: 'execute', arguments: { code } });
      expect(batch.content).toEqual([{ type: 'text', text: '200' }]);
      const refused = await reader.callTool({ name: 'execute', arguments: { code } });
      expect(refused.isError).toBe(true);
      await beginSwitch();
      await request.post('/api/mcp').set(token.header).send({}).expect(503);
    });
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    server.close();
  }
});

function failOneRead(route: string, wait: () => Promise<void>) {
  const failure = new BadRequestError();
  const delayed = () => wait().then(() => []);
  switch (route) {
    case 'units':
    case 'ingredients':
      if (route === 'units') vi.spyOn(prisma.unit, 'findMany').mockRejectedValueOnce(failure);
      else vi.spyOn(prisma.ingredient, 'findMany').mockRejectedValueOnce(failure);
      vi.spyOn(prisma.cocktailIngredient, 'findMany').mockImplementationOnce(
        delayed as typeof prisma.cocktailIngredient.findMany,
      );
      break;
    case 'menus':
      vi.spyOn(prisma.menu, 'findMany')
        .mockRejectedValueOnce(failure)
        .mockImplementationOnce(delayed as typeof prisma.menu.findMany);
      break;
    default:
      if (route === 'categories') vi.spyOn(prisma.bottle, 'groupBy').mockRejectedValueOnce(failure);
      else vi.spyOn(prisma.bottle, 'findMany').mockRejectedValueOnce(failure);
      vi.spyOn(prisma.category, 'findMany').mockImplementationOnce(
        delayed as typeof prisma.category.findMany,
      );
  }
}

it.each(['units', 'ingredients', 'menus', 'categories', 'availability/cocktails'])(
  'drains a sibling read after a rejection on %s',
  async (route) => {
    await withBackupArchive(new AbortController().signal, async (zipPath) => {
      const reading = gate();
      const order: string[] = [];
      failOneRead(route, async () => {
        await reading.wait();
        await prisma.$queryRaw`SELECT 1`;
        order.push('read');
      });
      const response = request
        .get('/api/' + route)
        .set(authHeader())
        .then((res) => res);
      await reading.held;
      const checkpoint = gate();
      const query = prisma.$queryRawUnsafe.bind(prisma);
      vi.spyOn(prisma, '$queryRawUnsafe').mockImplementationOnce((...args) => {
        order.push('checkpoint');
        return checkpoint.wait().then(() => query(...args)) as ReturnType<typeof query>;
      });
      const restoring = restoreBackup(zipPath);
      try {
        await vi.waitFor(async () => {
          await request.get('/api/health').expect(503);
        });
      } finally {
        reading.release();
        checkpoint.release();
        await restoring;
      }
      expect((await response).status).toBe(400);
      expect(order).toEqual(['read', 'checkpoint']);
    });
  },
  6000,
);
