import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authHeader,
  cleanDatabase,
  prisma,
  request,
  seedApiToken,
  seedBottle,
  seedCategory,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { MAX_EXPORT_SELECTION } from '../services/bottleExport';
import { BottleImportPreviewResponse } from '../validation/bottleImport';

beforeAll(async () => {
  await setupTestDatabase();
});
afterAll(async () => {
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
});

const FORMATS = ['json', 'csv'] as const;
type Format = (typeof FORMATS)[number];

/** The version of the stock the list of the bottles gives, as the page reads it. */
async function readStockVersion(): Promise<string> {
  const res = await request.get('/api/bottles').set(authHeader()).expect(200);
  return res.headers['x-stock-version'] as string;
}

const post = (body: object, language = 'en') =>
  request.post('/api/bottles/export').set(authHeader()).set('Accept-Language', language).send(body);

/** Exports from a list read just before, unless `body` says which one. */
const exportSelection = async (body: object, language?: string) =>
  post({ stockVersion: await readStockVersion(), ...body }, language);

/** The bytes of the exported file, as the browser saves them. */
async function exportedFile(ids: number[], format: Format): Promise<Buffer> {
  const res = await post({ ids, format, stockVersion: await readStockVersion() })
    .buffer(true)
    .parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => done(null, Buffer.concat(chunks)));
    });
  expect(res.status).toBe(200);
  return res.body as Buffer;
}

/** What the import reads in the file: the export is only right if it comes back. */
async function preview(file: Buffer, format: Format) {
  const res = await request
    .post('/api/bottles/import/preview')
    .set(authHeader())
    .attach('file', file, `bottles.${format}`);
  expect(res.status).toBe(200);
  return BottleImportPreviewResponse.parse(res.body);
}

/** Name and level of each bottle of the file, one entry per bottle. */
async function exportedBottles(ids: number[], format: Format): Promise<string[]> {
  const { payload, errors } = await preview(await exportedFile(ids, format), format);
  expect(errors).toEqual([]);
  return payload.bottles.flatMap((row) =>
    Array.from({ length: row.quantity }, () => `${row.name} ${row.remainingPercent}`),
  );
}

describe('POST /api/bottles/export', () => {
  describe('access', () => {
    it('should follow the scope of the token, like the other POST routes', async () => {
      const { id } = await seedBottle();
      const readOnly = await seedApiToken({ scope: 'READ_ONLY' });
      const readWrite = await seedApiToken();
      const stockVersion = await readStockVersion();
      const send = () => request.post('/api/bottles/export').send({ ids: [id], stockVersion });

      await send().expect(401);
      await send().set(readOnly.header).expect(403);
      await send().set(readWrite.header).expect(200);
      // Still open to a read-only token, as before
      await request.get('/api/bottles/export').set(readOnly.header).expect(200);
    });
  });

  describe('content', () => {
    it.each(FORMATS)(
      'should give the selected bottles only, in the order of the ids, in %s',
      async (format) => {
        const gin = await seedCategory({ name: 'Gin' });
        const rum = await seedCategory({ name: 'Rum' });
        const a = await seedBottle({ name: 'A', categoryId: gin.id, remainingPercent: 100 });
        await seedBottle({ name: 'Not selected', categoryId: gin.id });
        const b = await seedBottle({ name: 'B', categoryId: rum.id, remainingPercent: 40 });
        const empty = await seedBottle({ name: 'A', categoryId: gin.id, remainingPercent: 0 });

        const ids = [b.id, a.id, empty.id];

        expect(await exportedBottles(ids, format)).toEqual(['B 40', 'A 100', 'A 0']);
        expect(await exportedBottles([...ids].reverse(), format)).toEqual(['A 0', 'A 100', 'B 40']);
      },
    );

    it.each(FORMATS)(
      'should group identical bottles only when they follow each other, in %s',
      async (format) => {
        const full = [await seedBottle({ name: 'A' }), await seedBottle({ name: 'A' })];
        const half = await seedBottle({ name: 'A', remainingPercent: 50 });
        const last = await seedBottle({ name: 'A' });
        const ids = [...full, half, last].map((bottle) => bottle.id);

        const { payload } = await preview(await exportedFile(ids, format), format);

        expect(payload.bottles.map((row) => [row.remainingPercent, row.quantity])).toEqual([
          [100, 2],
          [50, 1],
          [100, 1],
        ]);
        // The export of the whole stock keeps its single row for the identical bottles
        const all = await request.get('/api/bottles/export').set(authHeader());
        expect(all.body.bottles.map((row: { quantity: number }) => row.quantity)).toEqual([3, 1]);
      },
    );

    it.each(FORMATS)(
      'should keep every bottle of a group larger than a row can hold, in %s',
      async (format) => {
        const { categoryId } = await seedBottle({ name: 'Beer' });
        await prisma.bottle.createMany({
          data: Array.from({ length: 101 }, () => ({ name: 'Beer', categoryId, capacityMl: 700 })),
        });
        const ids = (await prisma.bottle.findMany()).map((bottle) => bottle.id);

        const { payload } = await preview(await exportedFile(ids, format), format);

        expect(payload.bottles.map((row) => row.quantity)).toEqual([50, 50, 2]);
      },
    );

    it('should not merge two bottles whose names and categories only look alike once joined', async () => {
      const first = await seedCategory({ name: 'C' });
      const second = await seedCategory({ name: 'B|C' });
      const ids = [
        (await seedBottle({ name: 'A|B', categoryId: first.id })).id,
        (await seedBottle({ name: 'A', categoryId: second.id })).id,
      ];

      expect(await exportedBottles(ids, 'json')).toEqual(['A|B 100', 'A 100']);
    });

    it.each(FORMATS)('should import back the selection unchanged, from %s', async (format) => {
      const rum = await seedCategory({
        name: 'Rhum',
        nameTranslations: JSON.stringify({ fr: 'Rhum', en: 'Rum' }),
      });
      const ids = [];
      for (const fields of [
        { name: '=1+1', location: 'Cave, étagère 3', purchasePrice: 0 },
        { name: 'Old\nTom', openedAt: new Date('2024-03-12T00:00:00.000Z'), remainingPercent: 0 },
        { name: 'Château "Margaux"', alcoholPercentage: 40.5, isApero: true },
        { name: 'Château "Margaux"', alcoholPercentage: 40.5, isApero: true },
        { name: '=1+1', location: 'Cave, étagère 3', purchasePrice: 0, isDigestif: true },
      ]) {
        ids.push((await seedBottle({ categoryId: rum.id, ...fields })).id);
      }
      await seedBottle({ name: 'Not selected', categoryId: rum.id });
      const stored = () =>
        prisma.bottle.findMany({ omit: { id: true, createdAt: true }, orderBy: { id: 'asc' } });
      const selected = (await stored()).slice(0, ids.length);

      const { payload } = await preview(await exportedFile(ids, format), format);
      await prisma.bottle.deleteMany();
      await request
        .post('/api/bottles/import/confirm')
        .set(authHeader())
        .send({ payload, resolutions: {} })
        .expect(201);

      expect(await stored()).toEqual(selected);
    });

    it('should name the file and send JSON by default', async () => {
      const { id } = await seedBottle();

      const json = await exportSelection({ ids: [id] });
      const csv = await exportSelection({ ids: [id], format: 'csv' });

      expect(json.headers['content-disposition']).toMatch(/"bottles-\d{4}-\d{2}-\d{2}\.json"/);
      expect(csv.headers['content-disposition']).toMatch(/"bottles-\d{4}-\d{2}-\d{2}\.csv"/);
      expect(csv.headers['content-type']).toMatch(/text\/csv/);
    });
  });

  describe('refused selections', () => {
    it.each([
      ['no list', {}],
      ['an empty list', { ids: [] }],
      ['the filters of the GET route', { search: 'gin', categoryId: 1 }],
      ['an id that is not a number', { ids: ['1'] }],
      ['an unknown format', { ids: [1], format: 'xml' }],
    ])('should refuse %s rather than export the stock', async (_case, body) => {
      await seedBottle();

      const res = await exportSelection(body);

      expect(res.status).toBe(400);
      expect(res.body).not.toHaveProperty('bottles');
    });

    it('should refuse a bottle listed twice: the import would create it twice', async () => {
      const { id } = await seedBottle();

      const res = await exportSelection({ ids: [id, id] });

      expect(res.status).toBe(400);
      expect(res.body.details).toMatchObject([{ path: 'body.ids' }]);
    });

    it.each([
      ['no version of the stock', {}],
      ['an empty version', { stockVersion: '' }],
    ])('should refuse %s: nothing would tell what the admin saw', async (_case, version) => {
      const { id } = await seedBottle();

      const res = await post({ ids: [id], ...version });

      expect(res.status).toBe(400);
      expect(res.body.details).toMatchObject([{ path: 'body.stockVersion' }]);
    });

    it('should refuse a bottle the stock does not have, even with its current version', async () => {
      const { id } = await seedBottle();

      const res = await exportSelection({ ids: [id, id + 1] });

      expect(res.status).toBe(409);
      expect(res.headers).not.toHaveProperty('content-disposition');
    });
  });

  describe('a stock changed since the list was read', () => {
    /** 12 bottles at the bar and one in the cellar, as the page lists them. */
    async function seedBar() {
      const gin = await seedCategory({ name: 'Gin' });
      await prisma.bottle.createMany({
        data: Array.from({ length: 12 }, (_, index) => ({
          name: `Gin ${index}`,
          categoryId: gin.id,
          capacityMl: 700,
          location: 'Bar',
        })),
      });
      await seedBottle({ name: 'Reserve', categoryId: gin.id, location: 'Cellar' });
      return { gin, ...(await listBar()) };
    }

    async function listBar() {
      const res = await request.get('/api/bottles').set(authHeader()).expect(200);
      const bottles = res.body as { id: number; location: string | null }[];
      return {
        ids: bottles.filter(({ location }) => location === 'Bar').map(({ id }) => id),
        stockVersion: res.headers['x-stock-version'] as string,
      };
    }

    describe.each(FORMATS)('in %s', (format) => {
      it.each([
        ['en', /Nothing was exported: the stock changed/],
        ['fr', /Rien n’a été exporté : le stock a changé/],
      ])(
        'should export nothing once one of 12 bottles moved, then the 11 left on a new request, in %s',
        async (language, message) => {
          const { ids, stockVersion } = await seedBar();
          expect(ids).toHaveLength(12);
          await request
            .put(`/api/bottles/${ids[3]}`)
            .set(authHeader())
            .send({ location: 'Cellar' })
            .expect(200);

          const refused = await post({ ids, stockVersion, format }, language);

          expect(refused.status).toBe(409);
          expect(refused.body).toEqual({ error: expect.stringMatching(message) });
          expect(refused.headers).not.toHaveProperty('content-disposition');
          expect(refused.headers['content-type']).toMatch(/application\/json/);
          // The same request again is no confirmation: it still names the old list
          expect((await post({ ids, stockVersion, format }, language)).status).toBe(409);

          const updated = await listBar();
          expect(updated.ids).toEqual(ids.filter((id) => id !== ids[3]));
          const { payload } = await preview(await exportedFile(updated.ids, format), format);
          expect(payload.bottles.map((row) => row.location)).toEqual(Array(11).fill('Bar'));
        },
      );

      type Bar = Awaited<ReturnType<typeof seedBar>>;
      const updateBottle = (data: object) => (bar: Bar) =>
        prisma.bottle.update({ where: { id: bar.ids[0]! }, data });
      const updateCategory = (data: object) => (bar: Bar) =>
        prisma.category.update({ where: { id: bar.gin.id }, data });

      it.each<[string, (bar: Bar) => Promise<unknown>]>([
        ['a renamed bottle', updateBottle({ name: 'Other' })],
        ['another level', updateBottle({ remainingPercent: 40 })],
        ['a bottle now empty', updateBottle({ remainingPercent: 0 })],
        ['another capacity', updateBottle({ capacityMl: 500 })],
        ['another strength', updateBottle({ alcoholPercentage: 47.3 })],
        ['a price of 0 instead of none', updateBottle({ purchasePrice: 0 })],
        ['another opening date', updateBottle({ openedAt: new Date('2026-01-02') })],
        ['no place any more', updateBottle({ location: null })],
        ['another use', updateBottle({ isApero: true })],
        [
          'another category',
          async (bar) => {
            const rum = await seedCategory({ name: 'Rum' });
            await updateBottle({ categoryId: rum.id })(bar);
          },
        ],
        ['a renamed category', updateCategory({ name: 'Genever' })],
        ['a translated category', updateCategory({ nameTranslations: '{"fr":"Genièvre"}' })],
        ['another target of the category', updateCategory({ desiredStock: 7 })],
        ['a deleted bottle', (bar) => prisma.bottle.delete({ where: { id: bar.ids[0]! } })],
        ['a stock now empty', () => prisma.bottle.deleteMany()],
        // The list would hold 13 bottles: the 12 it showed are not the bar any more
        [
          'a bottle moved into the list',
          () => prisma.bottle.updateMany({ where: { name: 'Reserve' }, data: { location: 'Bar' } }),
        ],
        ['an added bottle', (bar) => seedBottle({ categoryId: bar.gin.id, location: 'Bar' })],
      ])('should export nothing after %s', async (_case, change) => {
        const bar = await seedBar();
        await post({ ids: bar.ids, stockVersion: bar.stockVersion, format }).expect(200);

        await change(bar);

        const res = await post({ ids: bar.ids, stockVersion: bar.stockVersion, format });
        expect(res.status).toBe(409);
        expect(res.headers).not.toHaveProperty('content-disposition');
      });
    });

    it('should keep the version while the bottles are the same, and find it back once restored', async () => {
      const { ids, stockVersion } = await seedBar();
      await seedCategory({ name: 'Without a bottle' });
      expect(await readStockVersion()).toBe(stockVersion);

      const move = (location: string) =>
        prisma.bottle.update({ where: { id: ids[0]! }, data: { location } });
      await move('Cellar');
      expect(await readStockVersion()).not.toBe(stockVersion);
      await move('Bar');
      expect(await readStockVersion()).toBe(stockVersion);
    });

    it('should list, version and export bottles of the same name in one order, however SQLite reads them', async () => {
      const { id: categoryId } = await seedCategory({ name: 'Gin' });
      const ids: number[] = [];
      for (const remainingPercent of [40, 100, 0, 70]) {
        ids.push((await seedBottle({ name: 'Same', categoryId, remainingPercent })).id);
      }
      const read = async () => {
        const list = await request.get('/api/bottles').set(authHeader()).expect(200);
        const file = await request.get('/api/bottles/export').set(authHeader()).expect(200);
        return {
          ids: list.body.map((bottle: { id: number }) => bottle.id),
          stockVersion: list.headers['x-stock-version'] as string,
          levels: file.body.bottles.map(
            (row: { remainingPercent: number }) => row.remainingPercent,
          ),
        };
      };
      const first = await read();
      expect(first).toMatchObject({ ids, levels: [40, 100, 0, 70] });

      // An index SQLite prefers here: it finds the bottles of a name by level instead of by id
      await prisma.$executeRaw`CREATE INDEX "other_plan" ON "Bottle" ("categoryId", "name", "remainingPercent")`;
      try {
        expect(await read()).toEqual(first);
        // The order of a selection stays the one of the request
        const picked = [ids[2]!, ids[0]!, ids[3]!];
        const res = await post({ ids: picked, stockVersion: first.stockVersion }).expect(200);
        expect(
          res.body.bottles.map((row: { remainingPercent: number }) => row.remainingPercent),
        ).toEqual([0, 40, 70]);
      } finally {
        await prisma.$executeRaw`DROP INDEX "other_plan"`;
      }
    });

    it('should give no version with a filtered list, which is not the whole stock', async () => {
      const { gin } = await seedBar();

      for (const query of [`categoryId=${gin.id}`, 'type=SPIRIT']) {
        const res = await request.get(`/api/bottles?${query}`).set(authHeader()).expect(200);
        expect(res.body).toHaveLength(13);
        expect(res.headers).not.toHaveProperty('x-stock-version');
      }
    });

    it('should build the file from the very bottles it checked', async () => {
      const { ids, stockVersion } = await seedBar();
      const reads = vi.spyOn(prisma.bottle, 'findMany');

      await post({ ids, stockVersion }).expect(200);

      // A second read could see a change the check did not
      expect(reads).toHaveBeenCalledTimes(1);
      reads.mockRestore();
    });
  });

  describe('large selections', () => {
    it('should export more bottles than a URL, the default body or one SQL query can name', async () => {
      const count = 33_000;
      const { categoryId } = await seedBottle({ name: 'First' });
      await prisma.bottle.createMany({
        data: Array.from({ length: count - 1 }, (_, index) => ({
          name: `Bottle ${index}`,
          categoryId,
          capacityMl: 700,
        })),
      });
      const bottles = await prisma.bottle.findMany({ orderBy: { id: 'desc' } });
      const ids = bottles.map((bottle) => bottle.id);
      expect(JSON.stringify({ ids }).length).toBeGreaterThan(100 * 1024);

      const res = await exportSelection({ ids });

      expect(res.status).toBe(200);
      expect(res.body.bottles.map((row: { name: string }) => row.name)).toEqual(
        bottles.map((bottle) => bottle.name),
      );
    }, 60_000);

    it('should let the longest ids of a full selection through the body limit', async () => {
      const ids = Array.from(
        { length: MAX_EXPORT_SELECTION },
        (_, index) => Number.MAX_SAFE_INTEGER - index,
      );

      // Read whole, up to the search for the bottles: not a 413
      const res = await exportSelection({ ids, format: 'json' });

      expect(res.status).toBe(409);
      // The refusal stays short, whatever the number of ids
      expect(res.text.length).toBeLessThan(500);
    });

    it('should refuse the most invalid ids a body can hold with a few issues, not one per id', async () => {
      await seedBottle();
      const ids = Array.from({ length: 340_000 }, () => '');
      expect(JSON.stringify({ ids }).length).toBeGreaterThan(1_000_000);

      const res = await exportSelection({ ids });

      expect(res.status).toBe(400);
      expect(res.body.details).toHaveLength(20);
      expect(res.body.details[0]).toMatchObject({ path: 'body.ids.0', code: 'invalid_type' });
      expect(res.text.length).toBeLessThan(5_000);
    });

    it.each([
      ['en', 'at most 50,000 bottles'],
      ['fr', 'au plus 50 000 bouteilles'],
    ])('should refuse a selection over the limit and name it in %s', async (language, message) => {
      const ids = Array.from({ length: MAX_EXPORT_SELECTION + 1 }, (_, index) => index + 1);

      const res = await exportSelection({ ids }, language);

      expect(res.status).toBe(400);
      expect(res.body.error.replace(/\s/g, ' ')).toContain(message);
    });
  });
});
