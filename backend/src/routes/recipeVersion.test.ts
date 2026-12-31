import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addCocktailToMenu,
  authHeader,
  cleanDatabase,
  prisma,
  request,
  seedBottle,
  seedCategory,
  seedCocktailUsing,
  seedIngredient,
  seedMenu,
  seedRequiredData,
  seedUnit,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { testImage } from '../test/images';

/**
 * Two admins, or two tabs, on the same recipe (task C-102): the version a replacement requires,
 * and the writes that change it.
 */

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

const STALE = {
  error:
    'This recipe has changed since it was read, so nothing was saved. Read it again before changing it.',
  details: { reason: 'recipeVersionStale' },
};

function send(method: 'post' | 'put' | 'delete', url: string, body: object = {}, language = 'en') {
  return request[method](url).set(authHeader()).set('Accept-Language', language).send(body);
}

async function readRecipe(id: number) {
  const res = await request.get(`/api/cocktails/${id}`).set(authHeader());
  expect(res.status).toBe(200);
  return res.body;
}

async function versionOf(id: number): Promise<string> {
  return (await readRecipe(id)).recipeVersion;
}

/** Everything the database holds about the recipe, its version and dates included. */
function storedRecipe(id: number) {
  return prisma.cocktail.findUniqueOrThrow({
    where: { id },
    include: { ingredients: { include: { preferredBottles: true } }, instructions: true },
  });
}

/** A recipe with a line on a bottle, one on a category that prefers two bottles, and one on lime. */
async function seedRecipe() {
  const unit = await seedUnit();
  const category = await seedCategory({ name: 'Rum' });
  const gin = await seedBottle({ name: 'Gin' });
  const white = await seedBottle({ name: 'White rum', categoryId: category.id });
  const dark = await seedBottle({ name: 'Dark rum', categoryId: category.id });
  const lime = await seedIngredient({ name: 'Lime' });
  const cocktail = await seedCocktailUsing('Original', unit.id, [
    { sourceType: 'BOTTLE', bottleId: gin.id },
    { sourceType: 'CATEGORY', categoryId: category.id, preferredBottleIds: [white.id, dark.id] },
    { sourceType: 'INGREDIENT', ingredientId: lime.id },
  ]);
  const line = (ingredientId: number, quantity = 1) => ({
    sourceType: 'INGREDIENT',
    ingredientId,
    quantity,
    unitId: unit.id,
  });
  return { id: cocktail.id, unit, category, gin, white, dark, lime, line };
}

describe('two replacements read from the same recipe', () => {
  const EDITS = [
    ['ingredients', 'instructions'],
    ['instructions', 'ingredients'],
  ] as const;

  it.each(EDITS)('should keep the %s saved first and refuse the %s', async (...order) => {
    const { id, lime, line } = await seedRecipe();
    const [firstTab, secondTab] = [await readRecipe(id), await readRecipe(id)];
    const lists = { ingredients: [line(lime.id, 7)], instructions: ['Stir'] };
    const edit = (key: keyof typeof lists, recipeVersion: string) =>
      send('put', `/api/cocktails/${id}`, { name: key, [key]: lists[key], recipeVersion });

    const first = await edit(order[0], firstTab.recipeVersion);
    const saved = await storedRecipe(id);
    const second = await edit(order[1], secondTab.recipeVersion);

    expect([first.status, second.status]).toEqual([200, 409]);
    expect(second.body).toEqual(STALE);
    expect(await storedRecipe(id)).toEqual(saved);
    expect(saved.name).toBe(order[0]);

    // The same edit, on the recipe read after the refusal
    const current = await readRecipe(id);
    expect(current.recipeVersion).toBe(first.body.recipeVersion);
    expect((await edit(order[1], current.recipeVersion)).status).toBe(200);
    const merged = await readRecipe(id);
    expect(merged.ingredients).toMatchObject([{ quantity: 7 }]);
    expect(merged.instructions).toMatchObject([{ text: 'Stir' }]);
  });

  it('should let only one of the simultaneous requests through', async () => {
    const { id, lime, line } = await seedRecipe();
    const recipeVersion = await versionOf(id);
    const quantities = [2, 3, 4, 5];

    const responses = await Promise.all(
      quantities.map((quantity) =>
        send('put', `/api/cocktails/${id}`, {
          name: `Quantity ${quantity}`,
          ingredients: [line(lime.id, quantity)],
          recipeVersion,
        }),
      ),
    );

    const statuses = responses.map((res) => res.status);
    expect([...statuses].sort()).toEqual([200, 409, 409, 409]);
    const winner = quantities[statuses.indexOf(200)];
    expect(await storedRecipe(id)).toMatchObject({
      name: `Quantity ${winner}`,
      ingredients: [{ quantity: winner }],
    });
  });

  it('should always change the version of an accepted replacement, even with the same lists', async () => {
    const { id } = await seedRecipe();
    const before = await versionOf(id);

    const res = await send('put', `/api/cocktails/${id}`, {
      instructions: [],
      recipeVersion: before,
    });

    expect(res.status).toBe(200);
    expect(res.body.recipeVersion).not.toBe(before);
    expect(await versionOf(id)).toBe(res.body.recipeVersion);
  });
});

describe('the version a replacement must send', () => {
  it.each([
    ['en', 'ingredients', /reload the page/],
    ['fr', 'ingredients', /rechargez la page/],
    ['en', 'instructions', /reload the page/],
  ])('should ask an old tab to reload, in %s, for its %s', async (language, list, message) => {
    const { id } = await seedRecipe();
    const before = await storedRecipe(id);

    const res = await send('put', `/api/cocktails/${id}`, { name: 'Lost', [list]: [] }, language);

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
    expect(res.body.error).toContain('recipeVersion');
    expect(res.body.details).toEqual({ reason: 'recipeVersionMissing' });
    expect(await storedRecipe(id)).toEqual(before);
  });

  it('should answer a conflict in French', async () => {
    const { id } = await seedRecipe();
    const body = { ingredients: [], recipeVersion: 'outdated' };

    const res = await send('put', `/api/cocktails/${id}`, body, 'fr');

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/^Cette recette a changé depuis sa lecture/);
  });

  it.each([[''], [12], [null]])('should refuse %j as a version', async (recipeVersion) => {
    const { id } = await seedRecipe();
    const before = await storedRecipe(id);

    const res = await send('put', `/api/cocktails/${id}`, { ingredients: [], recipeVersion });

    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.recipeVersion');
    expect(await storedRecipe(id)).toEqual(before);
  });

  it('should answer 404 for an unknown recipe, with or without a version', async () => {
    const body = { ingredients: [] };

    expect((await send('put', '/api/cocktails/9999', body)).status).toBe(404);
    const versioned = await send('put', '/api/cocktails/9999', { ...body, recipeVersion: 'any' });
    expect(versioned.status).toBe(404);
  });

  it('should tell an outdated recipe that names a deleted bottle that it changed', async () => {
    const { id, unit, category, white } = await seedRecipe();
    const recipeVersion = await versionOf(id);
    await send('delete', `/api/bottles/${white.id}`);

    const res = await send('put', `/api/cocktails/${id}`, {
      recipeVersion,
      ingredients: [
        {
          sourceType: 'CATEGORY',
          categoryId: category.id,
          preferredBottleIds: [white.id],
          quantity: 1,
          unitId: unit.id,
        },
      ],
    });

    expect(res.status).toBe(409);
    expect(res.body).toEqual(STALE);
  });

  it('should give the version back when the recipe is refused for another reason', async () => {
    const { id, lime, line } = await seedRecipe();
    const recipeVersion = await versionOf(id);
    const before = await storedRecipe(id);
    const replace = (ingredientId: number) =>
      send('put', `/api/cocktails/${id}`, { ingredients: [line(ingredientId)], recipeVersion });

    const refused = await replace(9999);

    expect(refused.status).toBe(400);
    expect(refused.body.details).toEqual([{ line: 0, field: 'ingredientId', id: 9999 }]);
    expect(await storedRecipe(id)).toEqual(before);
    expect((await replace(lime.id)).status).toBe(200);
  });
});

describe('defects and preferences checked on the version read (BE-11)', () => {
  it.each(['repair', 'keep'] as const)(
    'should not bring back a defect repaired meanwhile, %s sent first',
    async (first) => {
      const { id, lime, line } = await seedRecipe();
      await prisma.cocktailIngredient.updateMany({
        where: { cocktailId: id },
        data: { quantity: 0 },
      });
      const recipeVersion = await versionOf(id);
      const quantities = first === 'repair' ? [5, 0] : [0, 5];

      const responses = await Promise.all(
        quantities.map((quantity) =>
          send('put', `/api/cocktails/${id}`, {
            ingredients: [line(lime.id, quantity)],
            recipeVersion,
          }),
        ),
      );

      const statuses = responses.map((res) => res.status);
      expect([...statuses].sort()).toEqual([200, 409]);
      expect((await storedRecipe(id)).ingredients).toMatchObject([
        { quantity: quantities[statuses.indexOf(200)] },
      ]);
    },
  );

  it('should keep a stored defect and refuse an added one, with the current version', async () => {
    const { id, lime, line } = await seedRecipe();
    await prisma.cocktailIngredient.deleteMany({
      where: { cocktailId: id, NOT: { ingredientId: lime.id } },
    });
    await prisma.cocktailIngredient.updateMany({
      where: { cocktailId: id },
      data: { quantity: 0 },
    });
    const replace = async (quantities: number[]) =>
      send('put', `/api/cocktails/${id}`, {
        ingredients: quantities.map((quantity) => line(lime.id, quantity)),
        recipeVersion: await versionOf(id),
      });

    expect((await replace([0])).status).toBe(200);
    const added = await replace([0, 0]);
    expect(added.status).toBe(400);
    expect(added.body.details[0].path).toBe('body.ingredients.1.quantity');
    expect((await storedRecipe(id)).ingredients).toHaveLength(1);
  });
});

describe('updates of the other fields', () => {
  it('should need no version and answer none', async () => {
    const { id } = await seedRecipe();

    const res = await send('put', `/api/cocktails/${id}`, { isAvailable: false });

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('recipeVersion');
    expect(res.body.ingredients).toHaveLength(3);
  });

  it.each([
    ['name', 'Renamed'],
    ['description', 'Fresh'],
    ['notes', 'Shake hard'],
    ['tags', ['summer']],
    ['isAvailable', false],
  ])('should refuse the recipe an editor read before a change of its %s', async (field, value) => {
    const { id } = await seedRecipe();
    const recipeVersion = await versionOf(id);
    expect((await send('put', `/api/cocktails/${id}`, { [field]: value })).status).toBe(200);
    const saved = await storedRecipe(id);

    const res = await send('put', `/api/cocktails/${id}`, {
      name: 'Original',
      description: null,
      notes: null,
      tags: [],
      isAvailable: true,
      ingredients: [],
      recipeVersion,
    });

    expect(res.status).toBe(409);
    expect(await storedRecipe(id)).toEqual(saved);
  });

  it('should keep the version when nothing changes', async () => {
    const { id } = await seedRecipe();
    const before = await versionOf(id);

    await send('put', `/api/cocktails/${id}`, { name: 'Original', tags: [], isAvailable: true });

    expect(await versionOf(id)).toBe(before);
  });

  it('should check a version sent without a list', async () => {
    const { id } = await seedRecipe();
    const recipeVersion = await versionOf(id);
    const rename = (name: string) => send('put', `/api/cocktails/${id}`, { name, recipeVersion });

    const renamed = await rename('First');
    const outdated = await rename('Second');

    expect([renamed.status, outdated.status]).toEqual([200, 409]);
    expect(renamed.body.recipeVersion).toBe(await versionOf(id));
    expect((await readRecipe(id)).name).toBe('First');
  });
});

describe('indirect changes of a recipe', () => {
  type Seeded = Awaited<ReturnType<typeof seedRecipe>>;

  it.each<[string, (seeded: Seeded) => string]>([
    ['the ordinary deletion of a preferred bottle', ({ white }) => `/api/bottles/${white.id}`],
    ['the forced deletion of a bottle', ({ gin }) => `/api/bottles/${gin.id}?force=true`],
    [
      'the forced deletion of an ingredient',
      ({ lime }) => `/api/ingredients/${lime.id}?force=true`,
    ],
    [
      'the forced deletion of a category and its bottles',
      ({ category }) => `/api/categories/${category.id}?force=true`,
    ],
  ])('should change the version of that recipe only after %s', async (_label, url) => {
    const seeded = await seedRecipe();
    const { id, unit } = seeded;
    const mint = await seedIngredient({ name: 'Mint' });
    const other = await seedCocktailUsing('Other', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);
    const [recipeVersion, otherVersion] = [await versionOf(id), await versionOf(other.id)];
    const { updatedAt } = await storedRecipe(id);

    const deletion = await send('delete', url(seeded));

    expect(deletion.status).toBe(200);
    const saved = await storedRecipe(id);
    expect(deletion.body.recipes).toEqual([
      { id, previousVersion: recipeVersion, version: saved.recipeVersion },
    ]);
    expect(saved.recipeVersion).not.toBe(recipeVersion);
    expect(saved.updatedAt).toEqual(updatedAt);
    expect(await versionOf(other.id)).toBe(otherVersion);
    const res = await send('put', `/api/cocktails/${id}`, { ingredients: [], recipeVersion });
    expect(res.status).toBe(409);
    expect(await storedRecipe(id)).toEqual(saved);
  });

  it('should change the version once when a deletion removes a line and a preference', async () => {
    const { unit, category, white } = await seedRecipe();
    const both = await seedCocktailUsing('Both', unit.id, [
      { sourceType: 'BOTTLE', bottleId: white.id },
      { sourceType: 'CATEGORY', categoryId: category.id, preferredBottleIds: [white.id] },
    ]);

    const res = await send('delete', `/api/bottles/${white.id}?force=true`);

    const ids = res.body.recipes.map((recipe: { id: number }) => recipe.id);
    expect(ids).toHaveLength(2);
    expect(ids).toContain(both.id);
  });

  it('should see a preference for a bottle of the deleted category under another category', async () => {
    const { unit, white } = await seedRecipe();
    const liqueurs = await seedCategory({ name: 'Liqueurs' });
    // The bottle moved after the recipe was saved: the impact of the deletion does not name it
    const legacy = await seedCocktailUsing('Legacy', unit.id, [
      { sourceType: 'CATEGORY', categoryId: liqueurs.id, preferredBottleIds: [white.id] },
    ]);
    const before = await versionOf(legacy.id);

    const res = await send('delete', `/api/categories/${white.categoryId}?force=true`);

    const named = res.body.impact.cocktails.map((recipe: { id: number }) => recipe.id);
    expect(named).not.toContain(legacy.id);
    expect(res.body.recipes).toContainEqual({
      id: legacy.id,
      previousVersion: before,
      version: await versionOf(legacy.id),
    });
    expect((await storedRecipe(legacy.id)).ingredients).toMatchObject([{ preferredBottles: [] }]);
  });

  it.each<[string, string, (seeded: Seeded) => string]>([
    ['bottle', 'Bottle', ({ white }) => `/api/bottles/${white.id}`],
    ['ingredient', 'Ingredient', ({ lime }) => `/api/ingredients/${lime.id}?force=true`],
    ['category', 'Category', ({ category }) => `/api/categories/${category.id}?force=true`],
  ])('should keep the recipe and its version when deleting the %s fails', async (...test) => {
    const [, table, url] = test;
    const seeded = await seedRecipe();
    const before = await storedRecipe(seeded.id);
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_deletion BEFORE DELETE ON "${table}" BEGIN SELECT RAISE(ABORT, 'refused'); END`,
    );
    try {
      expect((await send('delete', url(seeded))).status).toBeGreaterThanOrEqual(400);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER refuse_deletion');
    }

    expect(await storedRecipe(seeded.id)).toEqual(before);
  });

  it.each(['deletion', 'replacement'])(
    'should not mix a replacement with a simultaneous deletion, %s sent first',
    async (first) => {
      const { id, lime, white, line } = await seedRecipe();
      const recipeVersion = await versionOf(id);
      const remove = () => send('delete', `/api/bottles/${white.id}`);
      const replace = () =>
        send('put', `/api/cocktails/${id}`, { ingredients: [line(lime.id, 9)], recipeVersion });

      const answers =
        first === 'deletion'
          ? await Promise.all([remove(), replace()])
          : (await Promise.all([replace(), remove()])).reverse();
      const [deleted, replaced] = answers;

      expect(deleted?.status).toBe(200);
      const stored = await storedRecipe(id);
      // The deletion only touches the recipe if it still preferred the bottle when it ran
      if (deleted?.body.recipes.length > 0) {
        expect(replaced?.status).toBe(409);
        expect(stored.ingredients).toHaveLength(3);
        expect(stored.recipeVersion).toBe(deleted?.body.recipes[0].version);
      } else {
        expect(replaced?.status).toBe(200);
        expect(stored.ingredients).toMatchObject([{ quantity: 9 }]);
        expect(stored.recipeVersion).toBe(replaced?.body.recipeVersion);
      }
    },
  );

  it('should keep the version after a refused deletion or a change outside the recipe', async () => {
    const { id, gin, white } = await seedRecipe();
    const before = await versionOf(id);
    const elsewhere = await seedCategory({ name: 'Elsewhere' });
    const menu = await seedMenu();
    await addCocktailToMenu(menu.id, id);

    const photo = await request
      .post(`/api/cocktails/${id}/image`)
      .set(authHeader())
      .attach('image', await testImage(), { filename: 'photo.png', contentType: 'image/png' });
    const statuses = [
      photo.status,
      (await send('delete', `/api/bottles/${gin.id}`)).status,
      (await send('put', `/api/bottles/${gin.id}`, { remainingPercent: 10 })).status,
      (await send('put', `/api/bottles/${white.id}`, { categoryId: elsewhere.id })).status,
    ];

    expect(statuses).toEqual([200, 409, 200, 200]);
    expect(photo.body).not.toHaveProperty('recipeVersion');
    expect(await versionOf(id)).toBe(before);
  });
});

describe('where the version can be read', () => {
  it('should come with every full recipe the admin reads or creates, and nowhere else', async () => {
    const { id } = await seedRecipe();
    const menu = await seedMenu({ isPublic: true });
    await addCocktailToMenu(menu.id, id);
    const { recipeVersion } = await storedRecipe(id);

    const created = await send('post', '/api/cocktails', { name: 'New' });
    const twin = await send('post', '/api/cocktails', { name: 'New' });
    const list = await request.get('/api/cocktails').set(authHeader());

    expect(await versionOf(id)).toBe(recipeVersion);
    expect(created.body.recipeVersion).toBe(await versionOf(created.body.id));
    expect(created.body.recipeVersion).not.toBe(twin.body.recipeVersion);
    expect(list.body.find((recipe: { id: number }) => recipe.id === id).recipeVersion).toBe(
      recipeVersion,
    );

    const emptied = await send('put', `/api/menus/${menu.id}`, { name: 'Renamed' });
    for (const answer of [
      emptied,
      await request.get(`/api/menus/${menu.id}`).set(authHeader()),
      await request.get(`/api/public/menus/${menu.slug}`).set(authHeader()),
      await request.get(`/api/public/cocktails/${id}`).set(authHeader()),
      await request.get(`/api/cocktails/${id}/export`).set(authHeader()),
    ]) {
      expect(answer.status).toBe(200);
      expect(JSON.stringify(answer.body)).not.toContain('recipeVersion');
    }
  });
});
