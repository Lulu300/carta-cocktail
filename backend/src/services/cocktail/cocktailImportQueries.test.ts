import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  seedUnit,
  seedCategory,
  seedBottle,
} from '../../test/helpers';
import { ImportRecipeV1, ImportResolutions } from '../../validation/cocktailImport';
import { confirmImport, previewImport } from './cocktailImport';

const queries = vi.hoisted(() => [] as string[]);

// The import uses the shared client, also inside its transaction: it logs its SQL in this file
vi.mock('../../lib/prisma', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/prisma')>();
  const logged = actual.createPrismaClient(undefined, {
    log: [{ emit: 'event', level: 'query' }],
  });
  logged.$on('query', ({ query }) => queries.push(query));
  return { ...actual, prisma: logged };
});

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

/** The SELECT statements `run` sends. */
async function readsOf(run: () => Promise<unknown>): Promise<string[]> {
  queries.length = 0;
  await run();
  return queries.filter((query) => query.startsWith('SELECT'));
}

const line = {
  sourceType: 'BOTTLE',
  sourceName: 'Havana',
  sourceDetail: { categoryName: 'Rum' },
  quantity: 4,
  unit: { abbreviation: 'cl' },
};

describe('reads of a recipe import', () => {
  it.each(['use_existing', 'create', 'reuse_created'])(
    'are the same for 1 and 20 bottle lines (%s)',
    async (action) => {
      const unit = await seedUnit({ abbreviation: 'cl' });
      const rum = await seedCategory({ name: 'Rum' });
      const bottle = await seedBottle({ name: 'Havana', categoryId: rum.id });
      const use = (existingId: number) => ({ action: 'use_existing', existingId });
      const create = { action: 'create', explicit: true, data: { capacityMl: 700 } };
      const choice = {
        use_existing: { ...use(bottle.id), explicit: true },
        create,
        reuse_created: { action: 'reuse_created', explicit: true, createdKey: '0' },
      }[action];

      const readsFor = async (count: number) => {
        const { cocktail } = ImportRecipeV1.parse({
          version: 1,
          cocktail: { name: 'Punch', ingredients: Array.from({ length: count }, () => line) },
        });
        const occurrences = cocktail.ingredients!.map((_, index) => [
          String(index),
          index === 0 && action === 'reuse_created' ? create : choice,
        ]);
        const resolutions = ImportResolutions.parse({
          units: { cl: use(unit.id) },
          categories: { rum: use(rum.id) },
          bottleOccurrences: Object.fromEntries(occurrences),
        });
        return {
          preview: await readsOf(() => previewImport(cocktail)),
          confirm: await readsOf(() => confirmImport(cocktail, resolutions)),
        };
      };

      const one = await readsFor(1);
      const twenty = await readsFor(20);
      expect(one.preview.length).toBeGreaterThan(0);
      expect(one.confirm.length).toBeGreaterThan(0);
      expect(twenty.preview).toHaveLength(one.preview.length);
      expect(twenty.confirm).toHaveLength(one.confirm.length);
    },
  );
});
