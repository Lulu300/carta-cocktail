import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedCocktail,
  seedBottle,
  seedMenu,
  seedMenuSection,
  addCocktailToMenu,
  addBottleToMenu,
  seedCategory,
  compositionVersion,
} from '../test/helpers';
import type { MenuBottle, MenuCocktail } from '../generated/prisma/client';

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

describe('GET /api/menus', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/menus');
    expect(res.status).toBe(401);
  });

  it('should return all menus with counts', async () => {
    const res = await request.get('/api/menus').set(authHeader());
    expect(res.status).toBe(200);
    // Default menus: aperitifs and digestifs
    expect(res.body.length).toBeGreaterThanOrEqual(2);
    expect(res.body[0]._count).toBeDefined();
  });

  it('counts every item, and apart the items guests see, as the public list does', async () => {
    const menu = await seedMenu({ type: 'COCKTAILS' });
    await addCocktailToMenu(menu.id, (await seedCocktail({ name: 'Shown' })).id);
    await addCocktailToMenu(menu.id, (await seedCocktail({ name: 'Hidden' })).id, {
      isHidden: true,
    });
    const bottles = await seedMenu({ type: 'APEROS' });
    await addBottleToMenu(bottles.id, (await seedBottle({ remainingPercent: 40 })).id);
    await addBottleToMenu(bottles.id, (await seedBottle({ remainingPercent: 0 })).id);
    await addBottleToMenu(bottles.id, (await seedBottle()).id, { isHidden: true });

    const res = await request.get('/api/menus').set(authHeader());

    expect(res.status).toBe(200);
    const byId = new Map(res.body.map((item: { id: number }) => [item.id, item]));
    expect(byId.get(menu.id)).toMatchObject({
      _count: { cocktails: 2, bottles: 0 },
      visibleCount: { cocktails: 1, bottles: 0 },
    });
    expect(byId.get(bottles.id)).toMatchObject({
      _count: { cocktails: 0, bottles: 3 },
      visibleCount: { cocktails: 0, bottles: 1 },
    });
  });
});

describe('GET /api/menus/:id', () => {
  it('should return 404 for non-existent menu', async () => {
    const res = await request.get('/api/menus/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return menu with sections, cocktails, bottles', async () => {
    const menu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const res = await request.get(`/api/menus/${menu!.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('sections');
    expect(res.body).toHaveProperty('cocktails');
    expect(res.body).toHaveProperty('bottles');
  });

  it('should return the translations of nested entities as objects', async () => {
    const category = await seedCategory({
      name: 'White rum',
      nameTranslations: JSON.stringify({ fr: 'Rhum blanc' }),
    });
    const bottle = await seedBottle({ categoryId: category.id });
    const menu = await seedMenu({ type: 'APEROS' });
    await addBottleToMenu(menu.id, bottle.id);

    const res = await request.get(`/api/menus/${menu.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.bottles[0].bottle.category.nameTranslations).toEqual({ fr: 'Rhum blanc' });
  });
});

describe('POST /api/menus', () => {
  it('should return 400 if name is missing', async () => {
    const res = await request.post('/api/menus').set(authHeader()).send({ slug: 'test' });
    expect(res.status).toBe(400);
  });

  it('should return 400 if slug is missing', async () => {
    const res = await request.post('/api/menus').set(authHeader()).send({ name: 'Test' });
    expect(res.status).toBe(400);
  });

  it('should create menu with sanitized slug', async () => {
    const res = await request
      .post('/api/menus')
      .set(authHeader())
      .send({ name: 'My Menu', slug: 'My Menu!!!' });
    expect(res.status).toBe(201);
    expect(res.body.slug).toBe('my-menu---');
    expect(res.body.type).toBe('COCKTAILS');
  });

  it('should return 409 for duplicate slug', async () => {
    const res = await request
      .post('/api/menus')
      .set(authHeader())
      .send({ name: 'Aperos', slug: 'aperitifs' });
    expect(res.status).toBe(409);
  });

  it('should default type to COCKTAILS', async () => {
    const res = await request
      .post('/api/menus')
      .set(authHeader())
      .send({ name: 'Summer', slug: 'summer' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('COCKTAILS');
  });
});

describe('PUT /api/menus/:id', () => {
  it('should update menu name', async () => {
    const menu = await prisma.menu.create({
      data: { name: 'Old', slug: 'old', type: 'COCKTAILS' },
    });
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ name: 'New Name' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('New Name');
  });

  it('should return 400 for an unknown menu type', async () => {
    const menu = await prisma.menu.create({
      data: { name: 'Old', slug: 'old', type: 'COCKTAILS' },
    });
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ type: 'WINES' });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.type');
  });

  it('should return 400 and keep the associations for a cocktail line without cocktailId', async () => {
    const menu = await seedMenu();
    const cocktail = await seedCocktail({ name: 'Mojito' });
    await addCocktailToMenu(menu.id, cocktail.id);

    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ cocktails: [{ position: 0 }] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.cocktails.0.cocktailId');
    expect(await prisma.menuCocktail.count({ where: { menuId: menu.id } })).toBe(1);
  });

  it('should update cocktails associations', async () => {
    const menu = await prisma.menu.create({
      data: { name: 'Test', slug: 'test-menu', type: 'COCKTAILS' },
    });
    const cocktail = await seedCocktail({ name: 'Mojito' });

    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        cocktails: [{ cocktailId: cocktail.id, position: 0 }],
      });
    expect(res.status).toBe(200);
    expect(res.body.cocktails).toHaveLength(1);
    expect(res.body.cocktails[0].cocktailId).toBe(cocktail.id);
  });

  it('should return the translations of nested entities as objects', async () => {
    const category = await seedCategory({
      name: 'White rum',
      nameTranslations: JSON.stringify({ fr: 'Rhum blanc' }),
    });
    const bottle = await seedBottle({ categoryId: category.id });
    const menu = await seedMenu({ type: 'APEROS' });
    await addBottleToMenu(menu.id, bottle.id);

    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ name: 'Renamed' });
    expect(res.status).toBe(200);
    expect(res.body.bottles[0].bottle.category.nameTranslations).toEqual({ fr: 'Rhum blanc' });
  });
});

describe('PUT /api/menus/:id - sections', () => {
  async function createMenuWithSection(slug: string) {
    const menu = await seedMenu({ slug });
    const section = await seedMenuSection(menu.id, { name: 'Classics' });
    return { menu, section };
  }

  it('should keep menuSectionId of cocktails', async () => {
    const { menu, section } = await createMenuWithSection('sections-cocktails');
    const mojito = await seedCocktail({ name: 'Mojito' });
    const negroni = await seedCocktail({ name: 'Negroni' });

    const put = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        cocktails: [
          { cocktailId: mojito.id, position: 0, menuSectionId: section.id },
          { cocktailId: negroni.id, position: 1, menuSectionId: null },
        ],
      });
    expect(put.status).toBe(200);

    const res = await request.get(`/api/menus/${menu.id}`).set(authHeader());
    const entries: Pick<MenuCocktail, 'cocktailId' | 'menuSectionId'>[] = res.body.cocktails;
    const sectionByCocktail = Object.fromEntries(
      entries.map((mc) => [mc.cocktailId, mc.menuSectionId]),
    );
    expect(sectionByCocktail[mojito.id]).toBe(section.id);
    expect(sectionByCocktail[negroni.id]).toBeNull();
  });

  it('should keep menuSectionId of bottles', async () => {
    const menu = await seedMenu({ slug: 'sections-bottles', type: 'APEROS' });
    const section = await seedMenuSection(menu.id, { name: 'Bitters' });
    const rum = await seedBottle({ name: 'Rum', isApero: true });
    const gin = await seedBottle({ name: 'Gin', isApero: true });

    const put = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        bottles: [
          { bottleId: rum.id, position: 0, menuSectionId: section.id },
          { bottleId: gin.id, position: 1 },
        ],
      });
    expect(put.status).toBe(200);

    const res = await request.get(`/api/menus/${menu.id}`).set(authHeader());
    const entries: Pick<MenuBottle, 'bottleId' | 'menuSectionId'>[] = res.body.bottles;
    const sectionByBottle = Object.fromEntries(
      entries.map((mb) => [mb.bottleId, mb.menuSectionId]),
    );
    expect(sectionByBottle[rum.id]).toBe(section.id);
    expect(sectionByBottle[gin.id]).toBeNull();
  });

  it('should return 400 and keep associations for a section of another menu', async () => {
    const { menu } = await createMenuWithSection('target-menu');
    const { section: foreignSection } = await createMenuWithSection('other-menu');
    const mojito = await seedCocktail({ name: 'Mojito' });
    const negroni = await seedCocktail({ name: 'Negroni' });
    await prisma.menuCocktail.create({ data: { menuId: menu.id, cocktailId: mojito.id } });

    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        cocktails: [{ cocktailId: negroni.id, menuSectionId: foreignSection.id }],
      });
    expect(res.status).toBe(400);

    const remaining = await prisma.menuCocktail.findMany({ where: { menuId: menu.id } });
    expect(remaining.map((mc) => mc.cocktailId)).toEqual([mojito.id]);
  });
});

describe('PUT /api/menus/:id - atomicity', () => {
  it('should return 409 and keep associations when the slug is taken', async () => {
    const menuA = await prisma.menu.create({
      data: { name: 'A', slug: 'menu-a', type: 'COCKTAILS' },
    });
    await prisma.menu.create({ data: { name: 'B', slug: 'taken', type: 'COCKTAILS' } });
    const mojito = await seedCocktail({ name: 'Mojito' });
    await prisma.menuCocktail.create({ data: { menuId: menuA.id, cocktailId: mojito.id } });

    const res = await request
      .put(`/api/menus/${menuA.id}`)
      .set(authHeader())
      .send({
        slug: 'taken',
        compositionVersion: await compositionVersion(menuA.id),
        cocktails: [],
      });
    expect(res.status).toBe(409);

    const remaining = await prisma.menuCocktail.findMany({ where: { menuId: menuA.id } });
    expect(remaining).toHaveLength(1);
    expect(remaining[0].cocktailId).toBe(mojito.id);
  });

  it('should return 404 for a non-existent menu with cocktails in the body', async () => {
    const mojito = await seedCocktail({ name: 'Mojito' });
    const res = await request
      .put('/api/menus/9999')
      .set(authHeader())
      .send({ cocktails: [{ cocktailId: mojito.id }] });
    expect(res.status).toBe(404);
  });
});

describe('PUT /api/menus/:id - system menus', () => {
  async function aperitifsMenu() {
    return (await prisma.menu.findUnique({ where: { slug: 'aperitifs' } }))!;
  }

  it('should return 403 when changing the slug of aperitifs', async () => {
    const menu = await aperitifsMenu();
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ slug: 'renamed' });
    expect(res.status).toBe(403);
    expect(res.body.error).not.toBe('errors.cannotModifySystemMenu');
    const unchanged = await prisma.menu.findUnique({ where: { id: menu.id } });
    expect(unchanged!.slug).toBe('aperitifs');
  });

  it('should return 403 when changing the type of aperitifs', async () => {
    const menu = await aperitifsMenu();
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ type: 'COCKTAILS' });
    expect(res.status).toBe(403);
    const unchanged = await prisma.menu.findUnique({ where: { id: menu.id } });
    expect(unchanged!.type).toBe('APEROS');
  });

  it('should allow changing name, description and isPublic of aperitifs', async () => {
    const menu = await aperitifsMenu();
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ name: 'Before dinner', description: 'Light drinks', isPublic: true });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Before dinner');
    expect(res.body.description).toBe('Light drinks');
    expect(res.body.isPublic).toBe(true);
  });

  it('should allow sending the unchanged slug and type of aperitifs', async () => {
    const menu = await aperitifsMenu();
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ name: 'Aperitifs', slug: 'aperitifs', type: 'APEROS' });
    expect(res.status).toBe(200);
    expect(res.body.slug).toBe('aperitifs');
  });

  it('should return 400 when cocktails are sent for the aperitifs system menu', async () => {
    const menu = await aperitifsMenu();
    const cocktail = await seedCocktail();
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        cocktails: [{ cocktailId: cocktail.id }],
      });
    expect(res.status).toBe(400);
    expect(await prisma.menuCocktail.count({ where: { menuId: menu.id } })).toBe(0);
  });

  it('should return 400 and keep the bottles when bottles are sent for aperitifs', async () => {
    const menu = await aperitifsMenu();
    const kept = await seedBottle({ isApero: true });
    const other = await seedBottle({ isApero: true });
    await addBottleToMenu(menu.id, kept.id);

    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        bottles: [{ bottleId: other.id }],
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/follow their aperitif \/ digestif box/);
    const entries = await prisma.menuBottle.findMany({ where: { menuId: menu.id } });
    expect(entries.map((entry) => entry.bottleId)).toEqual([kept.id]);
  });
});

describe('Personal bottle menus', () => {
  it('should create an empty APEROS menu, never filled by the sync, and delete it', async () => {
    await seedBottle({ isApero: true });
    const created = await request
      .post('/api/menus')
      .set(authHeader())
      .send({ name: 'Summer aperitifs', slug: 'summer', type: 'APEROS' });
    expect(created.status).toBe(201);
    expect(created.body.type).toBe('APEROS');

    await request
      .post('/api/bottles')
      .set(authHeader())
      .send({
        name: 'Aperol',
        categoryId: (await prisma.category.findFirstOrThrow()).id,
        capacityMl: 700,
        isApero: true,
      });
    expect(await prisma.menuBottle.count({ where: { menuId: created.body.id } })).toBe(0);

    const deleted = await request.delete(`/api/menus/${created.body.id}`).set(authHeader());
    expect(deleted.status).toBe(200);
  });

  it('should accept bottles checked for its type', async () => {
    const menu = await seedMenu({ type: 'DIGESTIFS' });
    const cognac = await seedBottle({ isDigestif: true });
    const emptyArmagnac = await seedBottle({ isDigestif: true, remainingPercent: 0 });

    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        bottles: [{ bottleId: cognac.id }, { bottleId: emptyArmagnac.id }],
      });

    expect(res.status).toBe(200);
    expect(res.body.bottles.map((mb: { bottleId: number }) => mb.bottleId)).toEqual([
      cognac.id,
      emptyArmagnac.id,
    ]);
  });

  it('should return 400 and keep the composition for a bottle not checked for its type', async () => {
    const menu = await seedMenu({ type: 'DIGESTIFS' });
    const cognac = await seedBottle({ isDigestif: true });
    const aperol = await seedBottle({ isApero: true });
    await addBottleToMenu(menu.id, cognac.id);

    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        bottles: [{ bottleId: cognac.id }, { bottleId: aperol.id }],
      });

    expect(res.status).toBe(400);
    const entries = await prisma.menuBottle.findMany({ where: { menuId: menu.id } });
    expect(entries.map((entry) => entry.bottleId)).toEqual([cognac.id]);
  });

  it.each(['APEROS', 'DIGESTIFS'] as const)(
    'should return 400 and keep the composition when cocktails are sent for a %s menu',
    async (type) => {
      const menu = await seedMenu({ type });
      const cocktail = await seedCocktail();

      const res = await request
        .put(`/api/menus/${menu.id}`)
        .set(authHeader())
        .send({
          name: 'Renamed',
          compositionVersion: await compositionVersion(menu.id),
          cocktails: [{ cocktailId: cocktail.id }],
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/only a cocktail menu can hold cocktails/);
      expect(await prisma.menuCocktail.count({ where: { menuId: menu.id } })).toBe(0);
      expect((await prisma.menu.findUniqueOrThrow({ where: { id: menu.id } })).name).not.toBe(
        'Renamed',
      );
    },
  );

  it('should accept an empty cocktails list for a bottle menu', async () => {
    const menu = await seedMenu({ type: 'DIGESTIFS' });
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ compositionVersion: await compositionVersion(menu.id), cocktails: [] });
    expect(res.status).toBe(200);
  });

  it('should return 400 when bottles are sent for a cocktail menu', async () => {
    const menu = await seedMenu({ type: 'COCKTAILS' });
    const bottle = await seedBottle({ isApero: true });
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        bottles: [{ bottleId: bottle.id }],
      });
    expect(res.status).toBe(400);
    expect(await prisma.menuBottle.count({ where: { menuId: menu.id } })).toBe(0);
  });

  it('should still accept cocktails for a cocktail menu', async () => {
    const menu = await seedMenu({ type: 'COCKTAILS' });
    const cocktail = await seedCocktail();
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        cocktails: [{ cocktailId: cocktail.id }],
      });
    expect(res.status).toBe(200);
    expect(res.body.cocktails).toHaveLength(1);
  });

  it.each([
    ['COCKTAILS', 'APEROS'],
    ['APEROS', 'DIGESTIFS'],
    ['DIGESTIFS', 'COCKTAILS'],
  ] as const)('should return 400 when changing the type from %s to %s', async (from, to) => {
    const menu = await seedMenu({ type: from });
    const res = await request.put(`/api/menus/${menu.id}`).set(authHeader()).send({ type: to });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The type of a menu cannot be changed after its creation');
    expect((await prisma.menu.findUniqueOrThrow({ where: { id: menu.id } })).type).toBe(from);
  });

  it('should accept the unchanged type', async () => {
    const menu = await seedMenu({ type: 'APEROS' });
    const res = await request
      .put(`/api/menus/${menu.id}`)
      .set(authHeader())
      .send({ name: 'Renamed', type: 'APEROS' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Renamed');
  });
});

describe('DELETE /api/menus/:id', () => {
  it('should return 404 for non-existent menu', async () => {
    const res = await request.delete('/api/menus/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return 403 when deleting aperitifs menu', async () => {
    const menu = await prisma.menu.findUnique({ where: { slug: 'aperitifs' } });
    const res = await request
      .delete(`/api/menus/${menu!.id}`)
      .set(authHeader())
      .set('Accept-Language', 'fr');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Impossible de supprimer un menu système' });
  });

  it('should return 403 when deleting digestifs menu', async () => {
    const menu = await prisma.menu.findUnique({ where: { slug: 'digestifs' } });
    const res = await request.delete(`/api/menus/${menu!.id}`).set(authHeader());
    expect(res.status).toBe(403);
  });

  it('should delete a custom menu', async () => {
    const menu = await prisma.menu.create({
      data: { name: 'Custom', slug: 'custom', type: 'COCKTAILS' },
    });
    const res = await request.delete(`/api/menus/${menu.id}`).set(authHeader());
    expect(res.status).toBe(200);
  });
});
