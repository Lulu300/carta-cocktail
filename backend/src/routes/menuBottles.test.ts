import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedCategory,
  seedBottle,
  seedMenu,
  addBottleToMenu,
  excludeBottleFromMenu,
  findSystemMenu,
  seedMenuSection,
  compositionVersion,
} from '../test/helpers';
import { MAX_GROUP_BOTTLES } from '../validation/menuBottles';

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

async function bottleIdsOf(menuId: number): Promise<number[]> {
  const entries = await prisma.menuBottle.findMany({
    where: { menuId },
    orderBy: { position: 'asc' },
  });
  return entries.map((entry) => entry.bottleId);
}

async function excludedIdsOf(menuId: number): Promise<number[]> {
  const exclusions = await prisma.menuBottleExclusion.findMany({
    where: { menuId },
    orderBy: { bottleId: 'asc' },
  });
  return exclusions.map((exclusion) => exclusion.bottleId);
}

/** An apero bottle whose category is translated, as the menu editors display it. */
async function seedBottleOfTranslatedCategory() {
  const category = await seedCategory({
    name: 'White rum',
    nameTranslations: JSON.stringify({ fr: 'Rhum blanc' }),
  });
  return seedBottle({ name: 'Havana 3', categoryId: category.id, isApero: true });
}

const TRANSLATED_CATEGORY = { fr: 'Rhum blanc' };

const BOTTLE_NOT_ALLOWED =
  "This bottle cannot go in this menu: only bottles checked for the menu's type (aperitif or digestif) can";

describe('GET /api/menu-bottles/menu/:menuId', () => {
  it('should return bottles for a menu', async () => {
    const menu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const res = await request.get(`/api/menu-bottles/menu/${menu!.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('should return the category translations as an object', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    await addBottleToMenu(menu.id, (await seedBottleOfTranslatedCategory()).id);
    const res = await request.get(`/api/menu-bottles/menu/${menu.id}`).set(authHeader());
    expect(res.body[0].bottle.category.nameTranslations).toEqual(TRANSLATED_CATEGORY);
  });
});

describe('POST /api/menu-bottles', () => {
  it('should return the category translations as an object', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottleOfTranslatedCategory();
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id });
    expect(res.status).toBe(201);
    expect(res.body.bottle.category.nameTranslations).toEqual(TRANSLATED_CATEGORY);
  });

  it('should return 400 if menuId is missing', async () => {
    const bottle = await seedBottle();
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ bottleId: bottle.id });
    expect(res.status).toBe(400);
  });

  it('should return 400 if bottleId is missing', async () => {
    const menu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu!.id });
    expect(res.status).toBe(400);
  });

  it('should return 400 for an unknown menu', async () => {
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: 9999, bottleId: bottle.id });
    expect(res.status).toBe(400);
  });

  it('should add a checked bottle to a personal menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id });
    expect(res.status).toBe(201);
    expect(res.body.menuId).toBe(menu.id);
    expect(res.body.bottleId).toBe(bottle.id);
    expect(res.body.bottle.category).toBeDefined();
  });

  it('should add a bottle without position after the last one', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const first = await seedBottle({ isApero: true });
    const second = await seedBottle({ isApero: true });

    const res1 = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: first.id });
    const res2 = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: second.id });

    expect(res1.body.position).toBe(0);
    expect(res2.body.position).toBe(1);
  });

  it('should add a bottle in a section of the menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const section = await seedMenuSection(menu.id);
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id, menuSectionId: section.id });
    expect(res.status).toBe(201);
    expect(res.body.menuSectionId).toBe(section.id);
  });

  it('should return 400 for a section of another menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const other = await seedMenu({ type: 'APEROS' });
    const foreign = await seedMenuSection(other.id);
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id, menuSectionId: foreign.id });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("This section is not one of this menu's sections");
    expect(await prisma.menuBottle.count()).toBe(0);
  });

  it('should return 400 for a bottle not checked for the menu type', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isDigestif: true });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(BOTTLE_NOT_ALLOWED);
    expect(await prisma.menuBottle.count()).toBe(0);
  });

  it('should return 400 for a cocktail menu', async () => {
    const menu = await seedMenu();
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(BOTTLE_NOT_ALLOWED);
  });

  it('should return 400 for a system menu, whose bottles follow their flags', async () => {
    const menu = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id });
    expect(res.status).toBe(400);
    expect(await prisma.menuBottle.count()).toBe(0);
  });

  it('should return 409 for duplicate bottle in menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    await addBottleToMenu(menu.id, bottle.id);
    const res = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id });
    expect(res.status).toBe(409);
  });
});

describe('PUT /api/menu-bottles/:id', () => {
  it('should return the category translations as an object', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const entry = await addBottleToMenu(menu.id, (await seedBottleOfTranslatedCategory()).id);
    const res = await request
      .put(`/api/menu-bottles/${entry.id}`)
      .set(authHeader())
      .send({ isHidden: true });
    expect(res.status).toBe(200);
    expect(res.body.bottle.category.nameTranslations).toEqual(TRANSLATED_CATEGORY);
  });

  it('should update position and isHidden', async () => {
    const menu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const bottle = await seedBottle();
    const mb = await addBottleToMenu(menu!.id, bottle.id);

    const res = await request
      .put(`/api/menu-bottles/${mb.id}`)
      .set(authHeader())
      .send({ position: 5, isHidden: true });
    expect(res.status).toBe(200);
    expect(res.body.position).toBe(5);
    expect(res.body.isHidden).toBe(true);
  });

  it('should move the bottle into a section of its menu, then out of it', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const section = await seedMenuSection(menu.id);
    const mb = await addBottleToMenu(menu.id, (await seedBottle({ isApero: true })).id);

    const into = await request
      .put(`/api/menu-bottles/${mb.id}`)
      .set(authHeader())
      .send({ menuSectionId: section.id });
    expect(into.status).toBe(200);
    expect(into.body.menuSectionId).toBe(section.id);

    const out = await request
      .put(`/api/menu-bottles/${mb.id}`)
      .set(authHeader())
      .send({ menuSectionId: null });
    expect(out.status).toBe(200);
    expect(out.body.menuSectionId).toBeNull();
  });

  it('should return 400 for a section of another menu and leave the entry unchanged', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const other = await seedMenu({ type: 'APEROS' });
    const foreign = await seedMenuSection(other.id);
    const mb = await addBottleToMenu(menu.id, (await seedBottle({ isApero: true })).id);

    const res = await request
      .put(`/api/menu-bottles/${mb.id}`)
      .set(authHeader())
      .send({ menuSectionId: foreign.id, isHidden: true });

    expect(res.status).toBe(400);
    const entry = await prisma.menuBottle.findUniqueOrThrow({ where: { id: mb.id } });
    expect(entry.menuSectionId).toBeNull();
    expect(entry.isHidden).toBe(false);
  });

  it('should return 404 for an unknown entry', async () => {
    const res = await request
      .put('/api/menu-bottles/9999')
      .set(authHeader())
      .send({ isHidden: true });
    expect(res.status).toBe(404);
  });
});

describe('PUT /api/menu-bottles/menu/:menuId/entries', () => {
  /** A personal menu with three bottles at positions 0, 1, 2. */
  async function seedMenuWithEntries() {
    const menu = await seedMenu({ type: 'APEROS' });
    const entries = [];
    for (const position of [0, 1, 2]) {
      entries.push(
        await addBottleToMenu(menu.id, (await seedBottle({ isApero: true })).id, { position }),
      );
    }
    return { menu, ids: entries.map((entry) => entry.id) };
  }

  async function entriesOf(menuId: number) {
    return prisma.menuBottle.findMany({
      where: { menuId },
      orderBy: { id: 'asc' },
      select: { id: true, position: true, isHidden: true, menuSectionId: true },
    });
  }

  it('should hide several entries in one request and keep their positions', async () => {
    const { menu, ids } = await seedMenuWithEntries();

    const res = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids: [ids[0], ids[2]], isHidden: true });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Bottles updated');
    expect(await entriesOf(menu.id)).toEqual([
      { id: ids[0], position: 0, isHidden: true, menuSectionId: null },
      { id: ids[1], position: 1, isHidden: false, menuSectionId: null },
      { id: ids[2], position: 2, isHidden: true, menuSectionId: null },
    ]);
  });

  it('should move several entries into a section of the menu, then out of it', async () => {
    const { menu, ids } = await seedMenuWithEntries();
    const section = await seedMenuSection(menu.id);
    const group = [ids[0], ids[1]];

    const into = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids: group, menuSectionId: section.id });
    expect(into.status).toBe(200);
    expect((await entriesOf(menu.id)).map((entry) => entry.menuSectionId)).toEqual([
      section.id,
      section.id,
      null,
    ]);

    const out = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids: group, menuSectionId: null });
    expect(out.status).toBe(200);
    expect((await entriesOf(menu.id)).map((entry) => entry.menuSectionId)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it('should update the entries of a system menu as well', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const entry = await addBottleToMenu(aperitifs.id, (await seedBottle({ isApero: true })).id);

    const res = await request
      .put(`/api/menu-bottles/menu/${aperitifs.id}/entries`)
      .set(authHeader())
      .send({ ids: [entry.id], isHidden: true });

    expect(res.status).toBe(200);
    expect((await entriesOf(aperitifs.id))[0].isHidden).toBe(true);
  });

  it('should answer in French', async () => {
    const { menu, ids } = await seedMenuWithEntries();
    const res = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .set('Accept-Language', 'fr')
      .send({ ids, isHidden: true });
    expect(res.body.message).toBe('Bouteilles mises à jour');
  });

  it('should return 400 for a section of another menu and leave every entry unchanged', async () => {
    const { menu, ids } = await seedMenuWithEntries();
    const foreign = await seedMenuSection((await seedMenu({ type: 'APEROS' })).id);
    const before = await entriesOf(menu.id);

    const res = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids, menuSectionId: foreign.id, isHidden: true });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("This section is not one of this menu's sections");
    expect(await entriesOf(menu.id)).toEqual(before);
  });

  it('should return 404 for an entry of another menu and leave every entry unchanged', async () => {
    const { menu, ids } = await seedMenuWithEntries();
    const other = await seedMenu({ type: 'APEROS' });
    const foreign = await addBottleToMenu(other.id, (await seedBottle({ isApero: true })).id);
    const before = await entriesOf(menu.id);

    const res = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids: [ids[0], foreign.id], isHidden: true });

    expect(res.status).toBe(404);
    expect(await entriesOf(menu.id)).toEqual(before);
    expect((await entriesOf(other.id))[0].isHidden).toBe(false);
  });

  it('should return 404 for an unknown menu', async () => {
    const res = await request
      .put('/api/menu-bottles/menu/9999/entries')
      .set(authHeader())
      .send({ ids: [1], isHidden: true });
    expect(res.status).toBe(404);
  });

  it('should accept an id listed twice', async () => {
    const { menu, ids } = await seedMenuWithEntries();
    const res = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids: [ids[1], ids[1]], isHidden: true });
    expect(res.status).toBe(200);
    expect((await entriesOf(menu.id)).map((entry) => entry.isHidden)).toEqual([false, true, false]);
  });

  it('should return 400 for an empty list of entries', async () => {
    const { menu } = await seedMenuWithEntries();
    const res = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids: [], isHidden: true });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.ids');
  });

  it('should ignore a position, which each entry keeps', async () => {
    const { menu, ids } = await seedMenuWithEntries();
    const res = await request
      .put(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ ids, position: 7 });
    expect(res.status).toBe(200);
    expect((await entriesOf(menu.id)).map((entry) => entry.position)).toEqual([0, 1, 2]);
  });
});

describe('POST /api/menu-bottles/menu/:menuId/entries', () => {
  it('should add several bottles at the end of a personal menu in one request, in the order given', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const listed = await seedBottle({ isApero: true });
    await addBottleToMenu(menu.id, listed.id, { position: 4 });
    const [first, second] = [
      await seedBottle({ isApero: true }),
      await seedBottle({ isApero: true, remainingPercent: 0 }),
    ];

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [second.id, first.id] });

    expect(res.status).toBe(201);
    expect(res.body.message).toBe('Bottles added to the menu');
    expect(await bottleIdsOf(menu.id)).toEqual([listed.id, second.id, first.id]);
    const added = await prisma.menuBottle.findMany({
      where: { bottleId: { in: [first.id, second.id] } },
    });
    expect(added.map((entry) => entry.position).sort()).toEqual([5, 6]);
    expect(added.every((entry) => !entry.isHidden && entry.menuSectionId === null)).toBe(true);
  });

  it('should add a bottle removed from the system menu of the same type', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, bottle.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id] });

    expect(res.status).toBe(201);
    expect(await bottleIdsOf(menu.id)).toEqual([bottle.id]);
    expect(await excludedIdsOf(aperitifs.id)).toEqual([bottle.id]);
  });

  it('should answer in French', async () => {
    const menu = await seedMenu({ type: 'DIGESTIFS' });
    const bottle = await seedBottle({ isDigestif: true });
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .set('Accept-Language', 'fr')
      .send({ bottleIds: [bottle.id] });
    expect(res.body.message).toBe('Bouteilles ajoutées à la carte');
  });

  it('should accept a bottle listed twice', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id, bottle.id] });
    expect(res.status).toBe(201);
    expect(await bottleIdsOf(menu.id)).toEqual([bottle.id]);
  });

  it('should return 400 and add nothing when one bottle is not checked for the menu type', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const apero = await seedBottle({ isApero: true });
    const digestif = await seedBottle({ isDigestif: true });

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [apero.id, digestif.id] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe(BOTTLE_NOT_ALLOWED);
    expect(await bottleIdsOf(menu.id)).toEqual([]);
  });

  it('should return 409 and add nothing when one bottle is already in the menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const [listed, other] = [
      await seedBottle({ isApero: true }),
      await seedBottle({ isApero: true }),
    ];
    await addBottleToMenu(menu.id, listed.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [other.id, listed.id] });

    expect(res.status).toBe(409);
    expect(await bottleIdsOf(menu.id)).toEqual([listed.id]);
  });

  it('should return 400 for a system menu, whose bottles follow their flags', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, bottle.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id] });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/follow their aperitif/);
    expect(await bottleIdsOf(aperitifs.id)).toEqual([]);
  });

  it('should return 400 for a cocktail menu', async () => {
    const menu = await seedMenu({ type: 'COCKTAILS' });
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(BOTTLE_NOT_ALLOWED);
  });

  it('should return 404 for an unknown menu', async () => {
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post('/api/menu-bottles/menu/9999/entries')
      .set(authHeader())
      .send({ bottleIds: [bottle.id] });
    expect(res.status).toBe(404);
  });

  it('should return 400 for an empty list of bottles', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.bottleIds');
  });
});

describe('POST /api/menu-bottles/menu/:menuId/entries/remove', () => {
  it('should remove several entries of a personal menu in one request, without exclusion', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const [a, b, c] = [
      await seedBottle({ isApero: true }),
      await seedBottle({ isApero: true }),
      await seedBottle({ isApero: true }),
    ];
    const entryA = await addBottleToMenu(menu.id, a.id, { position: 0 });
    await addBottleToMenu(menu.id, b.id, { position: 1 });
    const entryC = await addBottleToMenu(menu.id, c.id, { position: 2 });

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries/remove`)
      .set(authHeader())
      .send({ ids: [entryA.id, entryC.id] });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Bottles removed from the menu');
    expect(await bottleIdsOf(menu.id)).toEqual([b.id]);
    expect(await prisma.menuBottleExclusion.count()).toBe(0);
  });

  it('should answer in French', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const entry = await addBottleToMenu(menu.id, (await seedBottle({ isApero: true })).id);
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries/remove`)
      .set(authHeader())
      .set('Accept-Language', 'fr')
      .send({ ids: [entry.id] });
    expect(res.body.message).toBe('Bouteilles retirées de la carte');
  });

  it('should exclude the bottles from a system menu, as the removal of one entry does', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const [a, b] = [await seedBottle({ isApero: true }), await seedBottle({ isApero: true })];
    const entryA = await addBottleToMenu(aperitifs.id, a.id, { position: 0 });
    await addBottleToMenu(aperitifs.id, b.id, { position: 1 });

    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/entries/remove`)
      .set(authHeader())
      .send({ ids: [entryA.id] });

    expect(res.status).toBe(200);
    expect(await bottleIdsOf(aperitifs.id)).toEqual([b.id]);
    expect(await excludedIdsOf(aperitifs.id)).toEqual([a.id]);
  });

  it('should return 404 for an entry of another menu and remove nothing', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const other = await seedMenu({ type: 'APEROS' });
    const own = await addBottleToMenu(menu.id, (await seedBottle({ isApero: true })).id);
    const foreign = await addBottleToMenu(other.id, (await seedBottle({ isApero: true })).id);

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries/remove`)
      .set(authHeader())
      .send({ ids: [own.id, foreign.id] });

    expect(res.status).toBe(404);
    expect(await bottleIdsOf(menu.id)).toEqual([own.bottleId]);
    expect(await bottleIdsOf(other.id)).toEqual([foreign.bottleId]);
  });

  it('should accept an id listed twice', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const entry = await addBottleToMenu(menu.id, (await seedBottle({ isApero: true })).id);
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries/remove`)
      .set(authHeader())
      .send({ ids: [entry.id, entry.id] });
    expect(res.status).toBe(200);
    expect(await bottleIdsOf(menu.id)).toEqual([]);
  });

  it('should return 404 for an unknown menu', async () => {
    const res = await request
      .post('/api/menu-bottles/menu/9999/entries/remove')
      .set(authHeader())
      .send({ ids: [1] });
    expect(res.status).toBe(404);
  });

  it('should return 400 for an empty list of entries', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries/remove`)
      .set(authHeader())
      .send({ ids: [] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.ids');
  });
});

describe('POST /api/menu-bottles/menu/:menuId/reorder', () => {
  /** A personal menu with three bottles at positions 0, 1, 2. */
  async function seedMenuWithBottles() {
    const menu = await seedMenu({ type: 'APEROS' });
    const entries = [];
    for (const position of [0, 1, 2]) {
      entries.push(
        await addBottleToMenu(menu.id, (await seedBottle({ isApero: true })).id, { position }),
      );
    }
    return { menu, ids: entries.map((entry) => entry.id) };
  }

  async function entryPositions(menuId: number): Promise<number[][]> {
    const entries = await prisma.menuBottle.findMany({ where: { menuId }, orderBy: { id: 'asc' } });
    return entries.map((entry) => [entry.id, entry.position]);
  }

  it('should reorder every bottle of the menu in one request', async () => {
    const {
      menu,
      ids: [a, b, c],
    } = await seedMenuWithBottles();

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/reorder`)
      .set(authHeader())
      .send({ compositionVersion: await compositionVersion(menu.id), ids: [c, a, b] });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Bottles reordered');
    expect(await entryPositions(menu.id)).toEqual([
      [a, 1],
      [b, 2],
      [c, 0],
    ]);
  });

  it('should reorder a system menu as well', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const first = await addBottleToMenu(aperitifs.id, (await seedBottle({ isApero: true })).id, {
      position: 0,
    });
    const second = await addBottleToMenu(aperitifs.id, (await seedBottle({ isApero: true })).id, {
      position: 1,
    });

    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/reorder`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(aperitifs.id),
        ids: [second.id, first.id],
      });

    expect(res.status).toBe(200);
    expect(await entryPositions(aperitifs.id)).toEqual([
      [first.id, 1],
      [second.id, 0],
    ]);
  });

  it('should return 400 for an entry of another menu and leave the positions unchanged', async () => {
    const {
      menu,
      ids: [a, b],
    } = await seedMenuWithBottles();
    const other = await seedMenu({ type: 'APEROS' });
    const foreign = await addBottleToMenu(other.id, (await seedBottle({ isApero: true })).id, {
      position: 5,
    });
    const before = await entryPositions(menu.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/reorder`)
      .set(authHeader())
      .send({ compositionVersion: await compositionVersion(menu.id), ids: [b, a, foreign.id] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The new order lists an item that is not in this menu');
    expect(await entryPositions(menu.id)).toEqual(before);
    expect(await entryPositions(other.id)).toEqual([[foreign.id, 5]]);
  });

  it('should return 400 for a partial list and leave the positions unchanged', async () => {
    const {
      menu,
      ids: [a, b],
    } = await seedMenuWithBottles();
    const before = await entryPositions(menu.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/reorder`)
      .set(authHeader())
      .send({ compositionVersion: await compositionVersion(menu.id), ids: [b, a] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The new order must list every item of the menu');
    expect(await entryPositions(menu.id)).toEqual(before);
  });

  it('should return 400 for a duplicate id', async () => {
    const {
      menu,
      ids: [a, b],
    } = await seedMenuWithBottles();
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/reorder`)
      .set(authHeader())
      .send({ compositionVersion: await compositionVersion(menu.id), ids: [a, a, b] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The new order lists the same item twice');
  });

  it('should return 400 when ids is missing', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/reorder`)
      .set(authHeader())
      .send({ compositionVersion: await compositionVersion(menu.id) });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.ids');
  });

  it('should return 404 for an unknown menu', async () => {
    const res = await request
      .post('/api/menu-bottles/menu/9999/reorder')
      .set(authHeader())
      .send({ compositionVersion: 'unknown', ids: [] });
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/menu-bottles/:id', () => {
  it('should return 404 for an unknown entry', async () => {
    const res = await request.delete('/api/menu-bottles/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should answer in French', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const mb = await addBottleToMenu(aperitifs.id, (await seedBottle({ isApero: true })).id);

    const res = await request
      .delete(`/api/menu-bottles/${mb.id}`)
      .set(authHeader())
      .set('Accept-Language', 'fr');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ message: 'Bouteille retirée de la carte' });
  });

  it('should exclude the bottle from a system menu only', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const digestifs = await findSystemMenu('digestifs');
    const bottle = await seedBottle({ isApero: true, isDigestif: true });
    const mb = await addBottleToMenu(aperitifs.id, bottle.id);
    await addBottleToMenu(digestifs.id, bottle.id);

    const res = await request.delete(`/api/menu-bottles/${mb.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Bottle removed from the menu');
    expect(await bottleIdsOf(aperitifs.id)).toEqual([]);
    expect(await excludedIdsOf(aperitifs.id)).toEqual([bottle.id]);
    expect(await bottleIdsOf(digestifs.id)).toEqual([bottle.id]);
    expect(await excludedIdsOf(digestifs.id)).toEqual([]);
  });

  it('should simply remove the bottle from a personal menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    const mb = await addBottleToMenu(menu.id, bottle.id);

    const res = await request.delete(`/api/menu-bottles/${mb.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(await bottleIdsOf(menu.id)).toEqual([]);
    expect(await prisma.menuBottleExclusion.count()).toBe(0);
  });
});

describe('POST /api/menu-bottles/menu/:menuId/sync', () => {
  it('should return 404 for non-existent menu', async () => {
    const res = await request.post('/api/menu-bottles/menu/9999/sync').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return 400 for cocktail-type menu', async () => {
    const menu = await prisma.menu.create({
      data: { name: 'Cocktails', slug: 'cocktails-menu', type: 'COCKTAILS' },
    });
    const res = await request.post(`/api/menu-bottles/menu/${menu.id}/sync`).set(authHeader());
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('A cocktail menu has no bottles to synchronize');
  });

  it('should return 400 for a personal menu and leave it unchanged', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    await seedBottle({ isApero: true });
    const res = await request.post(`/api/menu-bottles/menu/${menu.id}/sync`).set(authHeader());
    expect(res.status).toBe(400);
    expect(await bottleIdsOf(menu.id)).toEqual([]);
  });

  it('should add apero bottles and remove non-apero bottles', async () => {
    const menu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const cat = await seedCategory();

    // Create an apero bottle (should be added)
    const aperoBottle = await seedBottle({ name: 'Campari', categoryId: cat.id, isApero: true });
    // Create a non-apero bottle already in menu (should be removed)
    const nonAperoBottle = await seedBottle({
      name: 'Whiskey',
      categoryId: cat.id,
      isApero: false,
    });
    await prisma.menuBottle.create({
      data: { menuId: menu!.id, bottleId: nonAperoBottle.id, position: 0 },
    });

    const res = await request.post(`/api/menu-bottles/menu/${menu!.id}/sync`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.added).toBe(1);
    expect(res.body.removed).toBe(1);
    expect(res.body.message).toBe('Menu synchronized with the bottles');

    // Verify apero bottle is in menu
    const mbs = await prisma.menuBottle.findMany({ where: { menuId: menu!.id } });
    expect(mbs.some((mb) => mb.bottleId === aperoBottle.id)).toBe(true);
    expect(mbs.some((mb) => mb.bottleId === nonAperoBottle.id)).toBe(false);
  });

  it('should keep an empty checked bottle and leave out an excluded one', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const empty = await seedBottle({ isApero: true, remainingPercent: 0 });
    const excluded = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, excluded.id);

    const res = await request.post(`/api/menu-bottles/menu/${aperitifs.id}/sync`).set(authHeader());

    expect(res.status).toBe(200);
    expect(await bottleIdsOf(aperitifs.id)).toEqual([empty.id]);
  });
});

describe('GET /api/menu-bottles/menu/:menuId/exclusions', () => {
  it('should list the excluded bottles with their category, by name', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const spritz = await seedBottle({ name: 'Spritz', isApero: true });
    const aperol = await seedBottle({ name: 'Aperol', isApero: true });
    await excludeBottleFromMenu(aperitifs.id, spritz.id);
    await excludeBottleFromMenu(aperitifs.id, aperol.id);

    const res = await request
      .get(`/api/menu-bottles/menu/${aperitifs.id}/exclusions`)
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(
      res.body.map((exclusion: { bottle: { name: string } }) => exclusion.bottle.name),
    ).toEqual(['Aperol', 'Spritz']);
    expect(res.body[0].bottle.category).toBeDefined();
  });

  it('should return the category translations as an object', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    await excludeBottleFromMenu(aperitifs.id, (await seedBottleOfTranslatedCategory()).id);
    const res = await request
      .get(`/api/menu-bottles/menu/${aperitifs.id}/exclusions`)
      .set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body[0].bottle.category.nameTranslations).toEqual(TRANSLATED_CATEGORY);
  });

  it('should return an empty list for a personal menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const res = await request.get(`/api/menu-bottles/menu/${menu.id}/exclusions`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('POST /api/menu-bottles/menu/:menuId/exclusions', () => {
  it('should exclude several bottles of a system menu at once', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const [a, b, c] = [
      await seedBottle({ isApero: true }),
      await seedBottle({ isApero: true }),
      await seedBottle({ isApero: true }),
    ];
    await addBottleToMenu(aperitifs.id, a.id, { position: 0 });
    await addBottleToMenu(aperitifs.id, b.id, { position: 1 });
    await addBottleToMenu(aperitifs.id, c.id, { position: 2 });

    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/exclusions`)
      .set(authHeader())
      .send({ bottleIds: [a.id, b.id] });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Bottles removed from the menu');
    expect(await excludedIdsOf(aperitifs.id)).toEqual([a.id, b.id]);
    expect(await bottleIdsOf(aperitifs.id)).toEqual([c.id]);
  });

  it('should ignore a bottle that is not in the menu or already excluded', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const excluded = await seedBottle({ isApero: true });
    const absent = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, excluded.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/exclusions`)
      .set(authHeader())
      .send({ bottleIds: [excluded.id, absent.id] });

    expect(res.status).toBe(200);
    expect(await excludedIdsOf(aperitifs.id)).toEqual([excluded.id]);
  });

  it('should return 400 for a personal menu', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    await addBottleToMenu(menu.id, bottle.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/exclusions`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id] });

    expect(res.status).toBe(400);
    expect(await bottleIdsOf(menu.id)).toEqual([bottle.id]);
  });

  it('should return 400 for an empty list of bottles', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/exclusions`)
      .set(authHeader())
      .send({ bottleIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.bottleIds');
  });
});

describe('POST /api/menu-bottles/menu/:menuId/exclusions/restore', () => {
  it('should put several bottles back at the end of the menu in one request', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const listed = await seedBottle({ isApero: true });
    const [first, second] = [
      await seedBottle({ isApero: true }),
      await seedBottle({ isApero: true }),
    ];
    const kept = await seedBottle({ isApero: true });
    await addBottleToMenu(aperitifs.id, listed.id, { position: 3 });
    for (const bottle of [first, second, kept])
      await excludeBottleFromMenu(aperitifs.id, bottle.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/exclusions/restore`)
      .set(authHeader())
      .send({ bottleIds: [first.id, second.id] });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Bottles put back in the menu');
    expect(await bottleIdsOf(aperitifs.id)).toEqual([listed.id, first.id, second.id]);
    expect(await excludedIdsOf(aperitifs.id)).toEqual([kept.id]);
    const restored = await prisma.menuBottle.findMany({
      where: { bottleId: { in: [first.id, second.id] } },
    });
    expect(restored.every((entry) => !entry.isHidden && entry.menuSectionId === null)).toBe(true);
  });

  it('should answer in French', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, bottle.id);
    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/exclusions/restore`)
      .set(authHeader())
      .set('Accept-Language', 'fr')
      .send({ bottleIds: [bottle.id] });
    expect(res.body.message).toBe('Bouteilles remises dans la carte');
  });

  it('should return 404 and put nothing back when one bottle is not excluded', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const excluded = await seedBottle({ isApero: true });
    const listed = await seedBottle({ isApero: true });
    await excludeBottleFromMenu(aperitifs.id, excluded.id);
    await addBottleToMenu(aperitifs.id, listed.id);

    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/exclusions/restore`)
      .set(authHeader())
      .send({ bottleIds: [excluded.id, listed.id] });

    expect(res.status).toBe(404);
    expect(await excludedIdsOf(aperitifs.id)).toEqual([excluded.id]);
    expect(await bottleIdsOf(aperitifs.id)).toEqual([listed.id]);
  });

  it('should return 404 for a personal menu, which has no exclusions', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .post(`/api/menu-bottles/menu/${menu.id}/exclusions/restore`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id] });
    expect(res.status).toBe(404);
  });

  it('should return 400 for an empty list of bottles', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const res = await request
      .post(`/api/menu-bottles/menu/${aperitifs.id}/exclusions/restore`)
      .set(authHeader())
      .send({ bottleIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.bottleIds');
  });
});

describe('DELETE /api/menu-bottles/menu/:menuId/exclusions/:bottleId', () => {
  it('should put the bottle back at the end of the menu', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const listed = await seedBottle({ isApero: true });
    const excluded = await seedBottle({ isApero: true });
    await addBottleToMenu(aperitifs.id, listed.id, { position: 3 });
    await excludeBottleFromMenu(aperitifs.id, excluded.id);

    const res = await request
      .delete(`/api/menu-bottles/menu/${aperitifs.id}/exclusions/${excluded.id}`)
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Bottle put back in the menu');
    expect(await bottleIdsOf(aperitifs.id)).toEqual([listed.id, excluded.id]);
    expect(await excludedIdsOf(aperitifs.id)).toEqual([]);
  });

  it('should return 404 for an unknown exclusion', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .delete(`/api/menu-bottles/menu/${aperitifs.id}/exclusions/${bottle.id}`)
      .set(authHeader());
    expect(res.status).toBe(404);
  });
});

describe('group routes: size of the list', () => {
  const tooManyIds = Array.from({ length: MAX_GROUP_BOTTLES + 1 }, (_, index) => 10_000 + index);

  it.each([
    ['post', 'entries', 'bottleIds'],
    ['post', 'entries/remove', 'ids'],
    ['put', 'entries', 'ids'],
    ['post', 'exclusions', 'bottleIds'],
    ['post', 'exclusions/restore', 'bottleIds'],
  ] as const)(
    `should accept ${MAX_GROUP_BOTTLES} ids and refuse one more: %s …/%s`,
    async (method, route, field) => {
      const aperitifs = await findSystemMenu('aperitifs');
      const send = (ids: number[]) =>
        request[method](`/api/menu-bottles/menu/${aperitifs.id}/${route}`)
          .set(authHeader())
          .send({ [field]: ids, isHidden: true });

      // Unknown ids: refused further on, never by the size of the list.
      expect((await send(tooManyIds.slice(0, MAX_GROUP_BOTTLES))).body.details).toBeUndefined();
      const tooMany = await send(tooManyIds);
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.details[0].path).toBe(`body.${field}`);
    },
  );
});
