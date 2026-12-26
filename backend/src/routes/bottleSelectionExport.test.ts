import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

const exportSelection = (body: object, language = 'en') =>
  request.post('/api/bottles/export').set(authHeader()).set('Accept-Language', language).send(body);

/** The bytes of the exported file, as the browser saves them. */
async function exportedFile(ids: number[], format: Format): Promise<Buffer> {
  const res = await exportSelection({ ids, format })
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
      const post = () => request.post('/api/bottles/export').send({ ids: [id] });

      await post().expect(401);
      await post().set(readOnly.header).expect(403);
      await post().set(readWrite.header).expect(200);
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
      ['en', /some of these bottles no longer exist/],
      ['fr', /certaines de ces bouteilles n’existent plus/],
    ])(
      'should export nothing once a bottle was deleted, and say so in %s',
      async (lang, message) => {
        const kept = await seedBottle({ name: 'Kept' });
        const deleted = await seedBottle({ name: 'Deleted' });
        await prisma.bottle.delete({ where: { id: deleted.id } });

        for (const format of FORMATS) {
          const res = await exportSelection({ ids: [kept.id, deleted.id], format }, lang);

          expect(res.status).toBe(409);
          expect(res.body.error).toMatch(message);
          expect(res.body.details).toEqual({ missingCount: 1, missingIds: [deleted.id] });
          expect(res.headers).not.toHaveProperty('content-disposition');
        }
      },
    );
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
      // All counted, but only the first ones named: the refusal stays short
      expect(res.body.details.missingCount).toBe(MAX_EXPORT_SELECTION);
      expect(res.body.details.missingIds).toEqual(ids.slice(0, 100));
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
