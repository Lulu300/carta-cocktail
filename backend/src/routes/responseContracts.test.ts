import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { z } from 'zod';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  seedBottle,
  seedCategory,
  seedFullCocktail,
  seedIngredient,
  seedMenu,
  seedMenuSection,
  addCocktailToMenu,
  addBottleToMenu,
  findSystemMenu,
  prisma,
  seedUnit,
  expectContract,
  seedApiToken,
  compositionVersion,
  recipeVersion,
} from '../test/helpers';
import { testImage } from '../test/images';
import { ApiToken, CreatedApiToken } from '../validation/apiTokens';
import { LoginResponse, User } from '../validation/auth';
import {
  CocktailAvailabilities,
  CocktailAvailability,
  EveningSimulation,
} from '../validation/availability';
import {
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  BottlesExport,
} from '../validation/bottleImport';
import { Bottle, CategoryDetail, Shortage } from '../validation/bottles';
import { Category, CategoryListItem } from '../validation/categories';
import { CategoryType, CategoryTypeListItem } from '../validation/categoryTypes';
import {
  CocktailExportFile,
  CocktailExportFormat,
  ImportPreviewResponse,
  MissingExportSources,
} from '../validation/cocktailImport';
import { Cocktail, CocktailDetail, CocktailRow, UpdatedCocktail } from '../validation/cocktails';
import { SourceDeletionResponse } from '../validation/recipeVersion';
import { DeletionImpact, DeletionResponse, MessageResponse } from '../validation/common';
import {
  BulkAvailabilityResponse,
  Ingredient,
  IngredientAvailabilityImpact,
  IngredientListItem,
} from '../validation/ingredients';
import { MenuBottleExclusion, MenuSyncResponse } from '../validation/menuBottles';
import {
  CreatedMenu,
  MenuBottle,
  MenuBottleWrite,
  MenuDetail,
  MenuOverview,
  MenuSummary,
  UpdatedMenu,
} from '../validation/menus';
import { CompositionMessageResponse } from '../validation/menuComposition';
import { MenuSection, MenuSectionWrite } from '../validation/menuSections';
import { PublicCocktail, PublicMenu } from '../validation/public';
import { AdminSiteSettings, ProfileResponse, SiteSettings } from '../validation/settings';
import { HealthResponse } from '../validation/system';
import { Unit, UnitListItem } from '../validation/units';

/*
 * Contract tests (task F-05): each response is parsed with the strict schema its frontend type
 * is generated from, so a field added, removed or retyped by a route fails here until the schema
 * and frontend/src/types/generated.ts follow. The data fills every nullable field at least once.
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

const TRANSLATIONS = JSON.stringify({ fr: 'Rhum', en: 'Rum' });

/** A recipe with one line of each source type, a preferred bottle and translated names. */
async function seedRecipe() {
  const unit = await seedUnit({ nameTranslations: JSON.stringify({ fr: 'Centilitre' }) });
  const category = await seedCategory({ name: 'Rum', nameTranslations: TRANSLATIONS });
  const bottle = await seedBottle({
    name: 'Havana Club 3',
    categoryId: category.id,
    alcoholPercentage: 40,
    purchasePrice: 18.5,
    location: 'Bar',
    openedAt: new Date('2026-10-11T00:00:00.000Z'),
    isApero: true,
  });
  const ingredient = await seedIngredient({ name: 'Lime', icon: '🍋' });
  const cocktail = await seedFullCocktail({
    name: 'Daiquiri',
    tags: 'classic,sour',
    unitId: unit.id,
    ingredients: [
      { sourceType: 'BOTTLE', bottleId: bottle.id },
      { sourceType: 'CATEGORY', categoryId: category.id, preferredBottleIds: [bottle.id] },
      { sourceType: 'INGREDIENT', ingredientId: ingredient.id },
    ],
    instructions: ['Shake with ice', 'Strain'],
  });
  return { unit, category, bottle, ingredient, cocktail };
}

/** A published cocktail menu with a section, and the aperitifs menu holding the bottle. */
async function seedPublishedMenus() {
  const recipe = await seedRecipe();
  const menu = await seedMenu({ slug: 'summer', isPublic: true, description: 'Long drinks' });
  const section = await seedMenuSection(menu.id, { name: 'Classics' });
  await addCocktailToMenu(menu.id, recipe.cocktail.id, { menuSectionId: section.id });
  const aperitifs = await prisma.menu.update({
    where: { id: (await findSystemMenu('aperitifs')).id },
    data: { isPublic: true },
  });
  await addBottleToMenu(aperitifs.id, recipe.bottle.id);
  return { ...recipe, menu, aperitifs };
}

describe('response contracts of the public routes', () => {
  it('GET /api/public/menus answers MenuSummary[]', async () => {
    await seedPublishedMenus();

    const res = await request.get('/api/public/menus');

    expect(res.status).toBe(200);
    const menus = expectContract(z.array(MenuSummary), res.body);
    expect(menus.map((menu) => menu.slug).sort()).toEqual(['aperitifs', 'summer']);
  });

  it('GET /api/public/menus/:slug answers PublicMenu, for a guest and for the admin', async () => {
    await seedPublishedMenus();

    for (const slug of ['summer', 'aperitifs']) {
      const guest = await request.get(`/api/public/menus/${slug}`);
      const admin = await request.get(`/api/public/menus/${slug}`).set(authHeader());

      expect([guest.status, admin.status]).toEqual([200, 200]);
      expectContract(PublicMenu, guest.body);
      expectContract(PublicMenu, admin.body);
    }
  });

  it('GET /api/public/menus/:slug lists the cocktail with its recipe and the bottle', async () => {
    await seedPublishedMenus();

    const summer = expectContract(PublicMenu, (await request.get('/api/public/menus/summer')).body);
    const aperitifs = expectContract(
      PublicMenu,
      (await request.get('/api/public/menus/aperitifs')).body,
    );

    expect(summer.sections).toHaveLength(1);
    expect(summer.cocktails[0]?.cocktail.ingredients).toHaveLength(3);
    expect(aperitifs.bottles[0]?.bottle.name).toBe('Havana Club 3');
  });

  it('GET /api/public/cocktails/:id answers PublicCocktail, without private fields for a guest', async () => {
    const { cocktail } = await seedPublishedMenus();

    const guest = await request.get(`/api/public/cocktails/${cocktail.id}`);
    const admin = await request.get(`/api/public/cocktails/${cocktail.id}`).set(authHeader());

    const guestCocktail = expectContract(PublicCocktail, guest.body);
    const adminCocktail = expectContract(PublicCocktail, admin.body);
    expect(guestCocktail).not.toHaveProperty('notes');
    expect(guestCocktail.ingredients.every((line) => !('preferredBottles' in line))).toBe(true);
    expect(adminCocktail).toHaveProperty('notes');
    expect(adminCocktail.ingredients[1]?.preferredBottles).toHaveLength(1);
  });

  it('GET /api/public/settings answers SiteSettings', async () => {
    const res = await request.get('/api/public/settings');

    expect(res.status).toBe(200);
    expectContract(SiteSettings, res.body);
  });

  it('GET and PUT /api/settings answer AdminSiteSettings', async () => {
    const read = await request.get('/api/settings').set(authHeader());
    const saved = await request
      .put('/api/settings')
      .set(authHeader())
      .send({ embedOrigins: ['https://www.mon-bar.fr'] });

    expect([read.status, saved.status]).toEqual([200, 200]);
    expectContract(AdminSiteSettings, read.body);
    expect(expectContract(AdminSiteSettings, saved.body).embedOrigins).toEqual([
      'https://www.mon-bar.fr',
    ]);
  });

  it('PUT /api/settings/code-mode answers AdminSiteSettings', async () => {
    const res = await request
      .put('/api/settings/code-mode')
      .set(authHeader())
      .send({ enabled: true });

    expect(res.status).toBe(200);
    expect(expectContract(AdminSiteSettings, res.body).codeModeEnabled).toBe(true);
  });

  it('GET /api/public/units answers Unit[]', async () => {
    await seedRecipe();

    const res = await request.get('/api/public/units');

    expect(res.status).toBe(200);
    expect(expectContract(z.array(Unit), res.body).length).toBeGreaterThan(0);
  });
});

describe('response contracts of the cocktail routes', () => {
  it('GET /api/cocktails answers Cocktail, GET /api/cocktails/:id CocktailDetail', async () => {
    const { cocktail } = await seedRecipe();
    const menu = await seedMenu({ name: 'Evening', isPublic: true });
    await addCocktailToMenu(menu.id, cocktail.id, { isHidden: true });

    const list = await request.get('/api/cocktails').set(authHeader());
    const one = await request.get(`/api/cocktails/${cocktail.id}`).set(authHeader());

    expect([list.status, one.status]).toEqual([200, 200]);
    expectContract(z.array(Cocktail), list.body);
    const parsed = expectContract(CocktailDetail, one.body);
    expect(parsed.ingredients.map((line) => line.sourceType)).toEqual([
      'BOTTLE',
      'CATEGORY',
      'INGREDIENT',
    ]);
    expect(parsed.menus).toEqual([
      { id: menu.id, name: 'Evening', isPublic: true, isHidden: true },
    ]);
  });

  it('POST and PUT /api/cocktails answer Cocktail', async () => {
    const { bottle, unit } = await seedRecipe();
    const body = {
      name: 'Mojito',
      description: 'Fresh',
      notes: 'Muddle gently',
      tags: ['summer'],
      ingredients: [{ sourceType: 'BOTTLE', bottleId: bottle.id, quantity: 5, unitId: unit.id }],
      instructions: [{ text: 'Muddle' }],
    };

    const created = await request.post('/api/cocktails').set(authHeader()).send(body);
    const updated = await request
      .put(`/api/cocktails/${created.body.id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(created.body.id),
        ...body,
        name: 'Virgin Mojito',
      });

    expect([created.status, updated.status]).toEqual([201, 200]);
    expectContract(Cocktail, created.body);
    expectContract(Cocktail, updated.body);

    const renamed = await request
      .put(`/api/cocktails/${created.body.id}`)
      .set(authHeader())
      .send({ name: 'Mojito' });
    expect(expectContract(UpdatedCocktail, renamed.body).recipeVersion).toBeUndefined();
  });

  it('POST /api/cocktails/:id/image answers CocktailRow', async () => {
    const { cocktail } = await seedRecipe();

    const res = await request
      .post(`/api/cocktails/${cocktail.id}/image`)
      .set(authHeader())
      .attach('image', await testImage(), { filename: 'photo.png', contentType: 'image/png' });

    expect(res.status).toBe(200);
    expect(expectContract(CocktailRow, res.body).imagePath).toMatch(/\.webp$/);
  });

  it('GET /api/cocktails/:id/deletion-impact answers DeletionImpact', async () => {
    const { cocktail } = await seedPublishedMenus();

    const res = await request
      .get(`/api/cocktails/${cocktail.id}/deletion-impact`)
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(DeletionImpact, res.body).menus).toHaveLength(1);
  });

  it('DELETE /api/cocktails/:id answers DeletionResponse, with the menus it leaves', async () => {
    const { cocktail } = await seedPublishedMenus();

    const res = await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(DeletionResponse, res.body).impact.menus).toHaveLength(1);
  });
});

describe('response contracts of the bottle routes', () => {
  it('GET /api/bottles and GET /api/bottles/:id answer Bottle', async () => {
    const { bottle } = await seedRecipe();

    const list = await request.get('/api/bottles').set(authHeader());
    const one = await request.get(`/api/bottles/${bottle.id}`).set(authHeader());

    expect([list.status, one.status]).toEqual([200, 200]);
    expectContract(z.array(Bottle), list.body);
    expect(expectContract(Bottle, one.body).category.nameTranslations).toEqual({
      fr: 'Rhum',
      en: 'Rum',
    });
  });

  it('POST /api/bottles answers Bottle, or Bottle[] for a quantity above 1', async () => {
    const { category } = await seedRecipe();
    const body = { name: 'Plantation 3 Stars', categoryId: category.id, capacityMl: 700 };

    const one = await request.post('/api/bottles').set(authHeader()).send(body);
    const several = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ ...body, quantity: 2, openedAt: '2026-10-11' });

    expect([one.status, several.status]).toEqual([201, 201]);
    expectContract(Bottle, one.body);
    expect(expectContract(z.array(Bottle), several.body)).toHaveLength(2);
  });

  it('PUT /api/bottles/:id answers Bottle', async () => {
    const { bottle } = await seedRecipe();

    const res = await request
      .put(`/api/bottles/${bottle.id}`)
      .set(authHeader())
      .send({ remainingPercent: 40 });

    expect(res.status).toBe(200);
    expectContract(Bottle, res.body);
  });

  it('GET /api/bottles/:id/deletion-impact answers DeletionImpact', async () => {
    const { bottle } = await seedPublishedMenus();

    const res = await request.get(`/api/bottles/${bottle.id}/deletion-impact`).set(authHeader());

    expect(res.status).toBe(200);
    const impact = expectContract(DeletionImpact, res.body);
    expect(impact.cocktails).toHaveLength(1);
    expect(impact.menus).toHaveLength(1);
  });

  it('DELETE /api/bottles/:id answers SourceDeletionResponse, with the impact of a forced deletion', async () => {
    const { bottle } = await seedRecipe();

    const res = await request.delete(`/api/bottles/${bottle.id}?force=true`).set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(SourceDeletionResponse, res.body).impact.cocktails).toHaveLength(1);
  });
});

describe('response contracts of the auth routes', () => {
  it('POST /api/auth/login answers LoginResponse, GET /api/auth/me answers User', async () => {
    const login = await request
      .post('/api/auth/login')
      .send({ email: 'admin@test.local', password: 'testpass123' });
    const me = await request.get('/api/auth/me').set(authHeader());

    expect([login.status, me.status]).toEqual([200, 200]);
    expectContract(LoginResponse, login.body);
    expectContract(User, me.body);
  });

  it('POST /api/auth/logout-all answers MessageResponse', async () => {
    const res = await request.post('/api/auth/logout-all').set(authHeader());

    expect(res.status).toBe(200);
    expectContract(MessageResponse, res.body);
  });
});

describe('response contracts of the API token routes', () => {
  it('POST answers CreatedApiToken, GET ApiToken[], DELETE MessageResponse', async () => {
    const created = await request
      .post('/api/api-tokens')
      .set(authHeader())
      .send({ name: 'MCP', scope: 'READ_ONLY', expiresInDays: 30 });
    const { token, id } = expectContract(CreatedApiToken, created.body);
    // Used once, so that the list fills lastUsedAt
    await request.get('/api/units').set('Authorization', `Bearer ${token}`);
    await seedApiToken({ name: 'Never used' });

    const list = await request.get('/api/api-tokens').set(authHeader());
    const revoked = await request.delete(`/api/api-tokens/${id}`).set(authHeader());

    expect([created.status, list.status, revoked.status]).toEqual([201, 200, 200]);
    const tokens = expectContract(z.array(ApiToken), list.body);
    expect(tokens.map((listed) => listed.lastUsedAt === null)).toEqual(
      expect.arrayContaining([true, false]),
    );
    expectContract(MessageResponse, revoked.body);
  });
});

describe('response contracts of the category type routes', () => {
  it('GET /api/category-types answers CategoryTypeListItem[]', async () => {
    await prisma.categoryType.update({
      where: { name: 'SPIRIT' },
      data: { nameTranslations: TRANSLATIONS },
    });
    await seedCategory({ type: 'SPIRIT' });

    const res = await request.get('/api/category-types').set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(z.array(CategoryTypeListItem), res.body)).toHaveLength(3);
  });

  it('POST and PUT /api/category-types answer CategoryType, by path and by query', async () => {
    const created = await request
      .post('/api/category-types')
      .set(authHeader())
      .send({ name: 'Bitter', nameTranslations: { fr: 'Amer' } });
    const byPath = await request
      .put('/api/category-types/BITTER')
      .set(authHeader())
      .send({ color: 'red' });
    const byQuery = await request
      .put('/api/category-types?name=BITTER')
      .set(authHeader())
      .send({ nameTranslations: null });

    expect([created.status, byPath.status, byQuery.status]).toEqual([201, 200, 200]);
    expectContract(CategoryType, created.body);
    expectContract(CategoryType, byPath.body);
    expectContract(CategoryType, byQuery.body);
  });

  it('DELETE /api/category-types answers MessageResponse, by path and by query', async () => {
    await prisma.categoryType.createMany({ data: [{ name: 'BITTER' }, { name: 'WINE' }] });

    const byPath = await request.delete('/api/category-types/BITTER').set(authHeader());
    const byQuery = await request.delete('/api/category-types?name=WINE').set(authHeader());

    expect([byPath.status, byQuery.status]).toEqual([200, 200]);
    expectContract(MessageResponse, byPath.body);
    expectContract(MessageResponse, byQuery.body);
  });
});

describe('response contracts of the category routes', () => {
  it('GET /api/categories answers CategoryListItem[], GET /api/categories/:id CategoryDetail', async () => {
    const { category } = await seedRecipe();

    const list = await request.get('/api/categories').set(authHeader());
    const one = await request.get(`/api/categories/${category.id}`).set(authHeader());

    expect([list.status, one.status]).toEqual([200, 200]);
    const [listed] = expectContract(z.array(CategoryListItem), list.body);
    expect([listed?._count.bottles, listed?.usableBottleCount]).toEqual([1, 1]);
    expect(expectContract(CategoryDetail, one.body).bottles).toHaveLength(1);
  });

  it('POST and PUT /api/categories answer Category', async () => {
    const created = await request
      .post('/api/categories')
      .set(authHeader())
      .send({ name: 'Gin', type: 'SPIRIT', nameTranslations: { en: 'Gin' } });
    const updated = await request
      .put(`/api/categories/${created.body.id}`)
      .set(authHeader())
      .send({ desiredStock: 2 });

    expect([created.status, updated.status]).toEqual([201, 200]);
    expectContract(Category, created.body);
    expectContract(Category, updated.body);
  });

  it('DELETE /api/categories/:id answers SourceDeletionResponse, with the bottles deleted', async () => {
    const { category } = await seedRecipe();

    const res = await request.delete(`/api/categories/${category.id}?force=true`).set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(SourceDeletionResponse, res.body).impact.bottles).toHaveLength(1);
  });

  it('GET /api/shortages answers Shortage[]', async () => {
    const category = await seedCategory({ nameTranslations: TRANSLATIONS, desiredStock: 2 });
    const bottle = await seedBottle({ categoryId: category.id, remainingPercent: 50 });
    await seedFullCocktail({ ingredients: [{ sourceType: 'BOTTLE', bottleId: bottle.id }] });

    const res = await request.get('/api/shortages').set(authHeader());

    expect(res.status).toBe(200);
    const [shortage] = expectContract(z.array(Shortage), res.body);
    expect(shortage?.cocktails).toHaveLength(1);
  });
});

describe('response contracts of the ingredient routes', () => {
  it('GET /api/ingredients answers IngredientListItem, GET /api/ingredients/:id Ingredient', async () => {
    const { ingredient } = await seedRecipe();
    await seedIngredient({ name: 'Mint', nameTranslations: JSON.stringify({ fr: 'Menthe' }) });

    const list = await request.get('/api/ingredients').set(authHeader());
    const one = await request.get(`/api/ingredients/${ingredient.id}`).set(authHeader());

    expect([list.status, one.status]).toEqual([200, 200]);
    expect(expectContract(z.array(IngredientListItem), list.body)).toHaveLength(2);
    expectContract(Ingredient, one.body);
  });

  it('POST and PUT /api/ingredients answer Ingredient', async () => {
    const created = await request
      .post('/api/ingredients')
      .set(authHeader())
      .send({ name: 'Mint', icon: '🌿' });
    const updated = await request
      .put(`/api/ingredients/${created.body.id}`)
      .set(authHeader())
      .send({ isAvailable: false });

    expect([created.status, updated.status]).toEqual([201, 200]);
    expectContract(Ingredient, created.body);
    expectContract(Ingredient, updated.body);
  });

  it('POST /api/ingredients/bulk-availability answers BulkAvailabilityResponse', async () => {
    await seedRecipe();

    const res = await request
      .post('/api/ingredients/bulk-availability')
      .set(authHeader())
      .send({ available: false });

    expect(res.status).toBe(200);
    expect(expectContract(BulkAvailabilityResponse, res.body).updated).toBe(1);
  });

  it('GET /api/ingredients/availability-impact answers IngredientAvailabilityImpact', async () => {
    await seedRecipe();

    const res = await request
      .get('/api/ingredients/availability-impact?available=false')
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(IngredientAvailabilityImpact, res.body).ingredientIds).toHaveLength(1);
  });

  it('DELETE /api/ingredients/:id answers SourceDeletionResponse', async () => {
    const { ingredient } = await seedRecipe();

    const res = await request
      .delete(`/api/ingredients/${ingredient.id}?force=true`)
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(SourceDeletionResponse, res.body).impact.cocktails).toHaveLength(1);
  });
});

describe('response contracts of the unit routes', () => {
  it('GET /api/units answers UnitListItem, GET /api/units/:id Unit', async () => {
    const { unit } = await seedRecipe();

    const list = await request.get('/api/units').set(authHeader());
    const one = await request.get(`/api/units/${unit.id}`).set(authHeader());

    expect([list.status, one.status]).toEqual([200, 200]);
    const listed = expectContract(z.array(UnitListItem), list.body);
    expect(listed.find(({ id }) => id === unit.id)?.cocktails).toHaveLength(1);
    expectContract(Unit, one.body);
  });

  it('POST, PUT and DELETE /api/units answer Unit, then MessageResponse', async () => {
    const created = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Piece', abbreviation: 'pc', conversionFactorToMl: null });
    const updated = await request
      .put(`/api/units/${created.body.id}`)
      .set(authHeader())
      .send({ nameTranslations: { fr: 'Pièce' } });
    const deleted = await request.delete(`/api/units/${created.body.id}`).set(authHeader());

    expect([created.status, updated.status, deleted.status]).toEqual([201, 200, 200]);
    expectContract(Unit, created.body);
    expectContract(Unit, updated.body);
    expectContract(MessageResponse, deleted.body);
  });
});

describe('response contracts of the admin menu routes', () => {
  it('GET /api/menus answers MenuOverview[], GET /api/menus/:id MenuDetail', async () => {
    const { menu, aperitifs } = await seedPublishedMenus();

    const list = await request.get('/api/menus').set(authHeader());
    const cocktails = await request.get(`/api/menus/${menu.id}`).set(authHeader());
    const bottles = await request.get(`/api/menus/${aperitifs.id}`).set(authHeader());

    expect([list.status, cocktails.status, bottles.status]).toEqual([200, 200, 200]);
    expect(expectContract(z.array(MenuOverview), list.body)).toHaveLength(3);
    const detail = expectContract(MenuDetail, cocktails.body);
    expect(detail.cocktails[0]?.cocktail.ingredients).toHaveLength(3);
    expect(expectContract(MenuDetail, bottles.body).bottles).toHaveLength(1);
  });

  it('POST /api/menus answers CreatedMenu, PUT /api/menus/:id UpdatedMenu', async () => {
    const { cocktail, bottle } = await seedRecipe();
    const created = await request
      .post('/api/menus')
      .set(authHeader())
      .send({ name: 'Summer', slug: 'summer', description: 'Long drinks' });
    const personalBottles = await seedMenu({ type: 'APEROS' });

    const cocktails = await request
      .put(`/api/menus/${created.body.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(created.body.id),
        cocktails: [{ cocktailId: cocktail.id }],
      });
    const bottles = await request
      .put(`/api/menus/${personalBottles.id}`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(personalBottles.id),
        bottles: [{ bottleId: bottle.id }],
      });

    expect([created.status, cocktails.status, bottles.status]).toEqual([201, 200, 200]);
    expectContract(CreatedMenu, created.body);
    expect(expectContract(UpdatedMenu, cocktails.body).cocktails).toHaveLength(1);
    expect(expectContract(UpdatedMenu, bottles.body).bottles).toHaveLength(1);
  });

  it('DELETE /api/menus/:id answers MessageResponse', async () => {
    const menu = await seedMenu();

    const res = await request.delete(`/api/menus/${menu.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expectContract(MessageResponse, res.body);
  });
});

describe('response contracts of the menu section routes', () => {
  it('GET answers MenuSection[], POST and PUT MenuSectionWrite', async () => {
    const menu = await seedMenu();
    await seedMenuSection(menu.id);

    const created = await request
      .post(`/api/menu-sections/menu/${menu.id}/sections`)
      .set(authHeader())
      .send({ name: 'Classics' });
    const updated = await request
      .put(`/api/menu-sections/sections/${created.body.id}`)
      .set(authHeader())
      .send({ name: 'Signatures' });
    const list = await request.get(`/api/menu-sections/menu/${menu.id}/sections`).set(authHeader());

    expect([created.status, updated.status, list.status]).toEqual([201, 200, 200]);
    expectContract(MenuSectionWrite, created.body);
    expectContract(MenuSectionWrite, updated.body);
    expect(expectContract(z.array(MenuSection), list.body)).toHaveLength(2);
  });

  it('the reorder and the deletion answer CompositionMessageResponse', async () => {
    const menu = await seedMenu();
    const first = await seedMenuSection(menu.id, { position: 0 });
    const second = await seedMenuSection(menu.id, { position: 1 });

    const reordered = await request
      .post(`/api/menu-sections/menu/${menu.id}/sections/reorder`)
      .set(authHeader())
      .send({
        compositionVersion: await compositionVersion(menu.id),
        sectionIds: [second.id, first.id],
      });
    const deleted = await request
      .delete(`/api/menu-sections/sections/${first.id}`)
      .set(authHeader());

    expect([reordered.status, deleted.status]).toEqual([200, 200]);
    expectContract(CompositionMessageResponse, reordered.body);
    expectContract(CompositionMessageResponse, deleted.body);
  });
});

describe('response contracts of the menu bottle routes', () => {
  /** A personal aperitifs menu with a section, and two aperitifs of the same category. */
  async function seedBottleMenu() {
    const { bottle, category } = await seedRecipe();
    const other = await seedBottle({ name: 'Diplomatico', categoryId: category.id, isApero: true });
    const menu = await seedMenu({ type: 'APEROS' });
    const section = await seedMenuSection(menu.id);
    return { bottle, other, menu, section };
  }

  it('GET /menu/:menuId answers MenuBottle[], POST and PUT MenuBottleWrite', async () => {
    const { bottle, menu, section } = await seedBottleMenu();

    const created = await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: menu.id, bottleId: bottle.id, menuSectionId: section.id });
    const updated = await request
      .put(`/api/menu-bottles/${created.body.id}`)
      .set(authHeader())
      .send({ isHidden: true });
    const list = await request.get(`/api/menu-bottles/menu/${menu.id}`).set(authHeader());

    expect([created.status, updated.status, list.status]).toEqual([201, 200, 200]);
    expectContract(MenuBottleWrite, created.body);
    expectContract(MenuBottleWrite, updated.body);
    expect(expectContract(z.array(MenuBottle), list.body)).toHaveLength(1);
  });

  it('the group changes, the reorder and the deletions answer CompositionMessageResponse', async () => {
    const { bottle, other, menu } = await seedBottleMenu();
    const added = await request
      .post(`/api/menu-bottles/menu/${menu.id}/entries`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id, other.id] });
    const entries = await prisma.menuBottle.findMany({ where: { menuId: menu.id } });
    const ids = entries.map((entry) => entry.id);

    const responses = [
      added,
      await request
        .put(`/api/menu-bottles/menu/${menu.id}/entries`)
        .set(authHeader())
        .send({ ids, isHidden: true }),
      await request
        .post(`/api/menu-bottles/menu/${menu.id}/reorder`)
        .set(authHeader())
        .send({ compositionVersion: await compositionVersion(menu.id), ids: [...ids].reverse() }),
      await request
        .post(`/api/menu-bottles/menu/${menu.id}/entries/remove`)
        .set(authHeader())
        .send({ ids: [ids[0]] }),
      await request.delete(`/api/menu-bottles/${ids[1]}`).set(authHeader()),
    ];

    expect(responses.map((res) => res.status)).toEqual([201, 200, 200, 200, 200]);
    for (const res of responses) expectContract(CompositionMessageResponse, res.body);
  });

  it('the exclusions of a system menu answer MenuBottleExclusion[] and CompositionMessageResponse', async () => {
    const { bottle, other } = await seedBottleMenu();
    const aperitifs = await findSystemMenu('aperitifs');
    await addBottleToMenu(aperitifs.id, bottle.id);
    await addBottleToMenu(aperitifs.id, other.id, { position: 1 });
    const exclusionsUrl = `/api/menu-bottles/menu/${aperitifs.id}/exclusions`;

    const excluded = await request
      .post(exclusionsUrl)
      .set(authHeader())
      .send({ bottleIds: [bottle.id, other.id] });
    const list = await request.get(exclusionsUrl).set(authHeader());
    const restoredMany = await request
      .post(`${exclusionsUrl}/restore`)
      .set(authHeader())
      .send({ bottleIds: [bottle.id] });
    const restoredOne = await request.delete(`${exclusionsUrl}/${other.id}`).set(authHeader());

    const statuses = [excluded.status, list.status, restoredMany.status, restoredOne.status];
    expect(statuses).toEqual([200, 200, 200, 200]);
    expect(expectContract(z.array(MenuBottleExclusion), list.body)).toHaveLength(2);
    expectContract(CompositionMessageResponse, excluded.body);
    expectContract(CompositionMessageResponse, restoredMany.body);
    expectContract(CompositionMessageResponse, restoredOne.body);
  });

  it('POST /menu/:menuId/sync answers MenuSyncResponse', async () => {
    await seedRecipe();
    const aperitifs = await findSystemMenu('aperitifs');

    const res = await request.post(`/api/menu-bottles/menu/${aperitifs.id}/sync`).set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(MenuSyncResponse, res.body).added).toBe(1);
  });
});

describe('response contracts of the availability routes', () => {
  it('POST /api/availability/evening answers EveningSimulation', async () => {
    const { cocktail } = await seedRecipe();
    const response = await request
      .post('/api/availability/evening')
      .set(authHeader())
      .send({ recipes: [{ cocktailId: cocktail.id, glasses: 2 }] });
    expect(response.status).toBe(200);
    const result = expectContract(EveningSimulation, response.body);
    expect(result.volumes).toHaveLength(2);
    expect(result.checks).toHaveLength(1);
  });

  it('GET /api/availability/cocktails answers CocktailAvailabilities, /:id CocktailAvailability', async () => {
    const { cocktail, ingredient } = await seedRecipe();
    await prisma.ingredient.update({ where: { id: ingredient.id }, data: { isAvailable: false } });
    // A line whose source was deleted
    await seedFullCocktail({ name: 'Orphan', ingredients: [{ sourceType: 'BOTTLE' }] });

    const all = await request.get('/api/availability/cocktails').set(authHeader());
    const one = await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader());

    expect([all.status, one.status]).toEqual([200, 200]);
    expect(Object.keys(expectContract(CocktailAvailabilities, all.body))).toHaveLength(2);
    const lines = expectContract(CocktailAvailability, one.body).ingredients;
    expect(lines.map((line) => line.sourceType)).toEqual(['BOTTLE', 'CATEGORY', 'INGREDIENT']);
  });
});

describe('response contracts of the profile route', () => {
  it('PUT /api/settings/profile answers ProfileResponse, with a token after a new password', async () => {
    const email = await request
      .put('/api/settings/profile')
      .set(authHeader())
      .send({ email: 'bar@test.local', currentPassword: 'testpass123' });
    const password = await request
      .put('/api/settings/profile')
      .set(authHeader())
      .send({ currentPassword: 'testpass123', newPassword: 'a-new-long-password' });

    expect([email.status, password.status]).toEqual([200, 200]);
    expect(expectContract(ProfileResponse, email.body)).not.toHaveProperty('token');
    expect(expectContract(ProfileResponse, password.body).token).toEqual(expect.any(String));
  });
});

describe('response contracts of the cocktail exports and imports', () => {
  it('the exports of one cocktail answer CocktailExportFormat, for the admin and for a guest', async () => {
    const { cocktail } = await seedPublishedMenus();
    const admin = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    const guest = await request.get(`/api/public/cocktails/${cocktail.id}/export`);

    expect([admin.status, guest.status]).toEqual([200, 200]);
    const adminExport = expectContract(CocktailExportFormat, admin.body);
    const guestExport = expectContract(CocktailExportFormat, guest.body);
    expect(adminExport.cocktail.ingredients[1]?.preferredBottles).toHaveLength(1);
    expect(guestExport.cocktail).not.toHaveProperty('notes');
  });

  it('the exports of a recipe with a line without source answer MissingExportSources', async () => {
    const { cocktail } = await seedPublishedMenus();
    await prisma.cocktailIngredient.updateMany({
      where: { cocktailId: cocktail.id, sourceType: 'INGREDIENT' },
      data: { ingredientId: null },
    });

    const single = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    const batch = await request
      .post('/api/cocktails/export')
      .set(authHeader())
      .send({ ids: [cocktail.id] });

    for (const res of [single, batch]) {
      expect(res.status).toBe(409);
      expectContract(MissingExportSources, res.body.details);
    }
  });

  it('POST /api/cocktails/export answers CocktailExportFile[]', async () => {
    const { cocktail } = await seedRecipe();

    const res = await request
      .post('/api/cocktails/export')
      .set(authHeader())
      .send({ ids: [cocktail.id] });

    expect(res.status).toBe(200);
    expect(expectContract(z.array(CocktailExportFile), res.body)).toHaveLength(1);
  });

  it('POST /api/cocktails/import/preview answers ImportPreviewResponse', async () => {
    const { cocktail } = await seedRecipe();
    // A second category equal to the file's name ignoring case makes it ambiguous
    await seedCategory({ name: 'RUM' });
    const exported = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    const recipe = expectContract(CocktailExportFormat, exported.body);
    const [firstLine] = recipe.cocktail.ingredients;
    recipe.cocktail.ingredients.push({
      ...firstLine!,
      sourceType: 'CATEGORY',
      sourceName: 'rum',
      sourceDetail: { type: 'SPIRIT', nameTranslations: null },
      unit: { ...firstLine!.unit, abbreviation: 'dash' },
    });

    const res = await request.post('/api/cocktails/import/preview').set(authHeader()).send(recipe);

    expect(res.status).toBe(200);
    const preview = expectContract(ImportPreviewResponse, res.body);
    expect(preview.units.map((unit) => unit.status)).toEqual(['matched', 'missing']);
    expect(preview.categories.map((category) => category.status)).toContain('ambiguous');
    expect(preview.bottles).toMatchObject([
      { ref: { key: '0', line: 0 }, status: 'ambiguous' },
      { ref: { key: '1/0', line: 1, preferredIndex: 0 }, status: 'ambiguous' },
    ]);
  });

  it('POST /api/cocktails/import/confirm answers Cocktail', async () => {
    const { unit, category, bottle, ingredient, cocktail } = await seedRecipe();
    const exported = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    const useExisting = (key: string, existingId: number) => ({
      [key]: { action: 'use_existing', existingId },
    });
    const resolutions = {
      units: useExisting(unit.abbreviation, unit.id),
      categories: useExisting('rum', category.id),
      bottleOccurrences: {
        '0': { action: 'use_existing', existingId: bottle.id, explicit: true },
        '1/0': { action: 'use_existing', existingId: bottle.id, explicit: true },
      },
      ingredients: useExisting('lime', ingredient.id),
    };

    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({ recipe: exported.body, resolutions });

    expect(res.status).toBe(201);
    expectContract(Cocktail, res.body);
  });
});

describe('response contracts of the bottle exports and imports', () => {
  /** A bottle file with a translated category, a duplicate, a row left out and two values to check. */
  function bottleFile(): Buffer {
    const rum = { name: 'Rum', type: 'SPIRIT', desiredStock: 1, minimumPercent: 30 };
    return Buffer.from(
      JSON.stringify({
        version: 1,
        categories: [
          { ...rum, nameTranslations: { fr: 'Rhum', de: 'Rum' } },
          { ...rum, name: 'Vermouth', nameTranslations: { fr: 42 } },
        ],
        bottles: [
          { name: 'Havana Club 3', categoryName: 'Rum', capacityMl: 700 },
          { name: 'Two\nlines', categoryName: 'Vermouth', capacityMl: 750, openedAt: '2026-10-11' },
          { name: 'No capacity', categoryName: 'Rum' },
        ],
      }),
    );
  }

  it('POST /api/bottles/import/preview answers BottleImportPreviewResponse', async () => {
    await seedRecipe();

    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', bottleFile(), 'bottles.json');

    expect(res.status).toBe(200);
    const preview = expectContract(BottleImportPreviewResponse, res.body);
    expect(preview.categories.map((category) => category.status)).toEqual(['matched', 'missing']);
    expect(preview.bottles[0]?.potentialDuplicates).toHaveLength(1);
    expect([preview.errors.length, preview.warnings.length]).toEqual([1, 2]);
  });

  it('POST /api/bottles/import/preview lists the categories a name matches ignoring case', async () => {
    await seedCategory({ name: 'RUM' });
    await seedCategory({ name: 'rUm' });

    const res = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', bottleFile(), 'bottles.json');

    const preview = expectContract(BottleImportPreviewResponse, res.body);
    expect(preview.categories[0]?.ambiguousMatches).toHaveLength(2);
  });

  it('POST /api/bottles/import/confirm answers BottleImportConfirmResponse', async () => {
    const { category } = await seedRecipe();
    const preview = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', bottleFile(), 'bottles.json');

    const res = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({
        payload: preview.body.payload,
        resolutions: {
          categories: {
            Rum: { action: 'use_existing', existingId: category.id },
            Vermouth: { action: 'create', data: {} },
          },
        },
      });

    expect(res.status).toBe(201);
    expect(expectContract(BottleImportConfirmResponse, res.body).created.bottles).toBe(2);
  });

  it('GET /api/bottles/export?format=json answers BottlesExport', async () => {
    await seedRecipe();

    const res = await request.get('/api/bottles/export?format=json').set(authHeader());

    expect(res.status).toBe(200);
    expect(expectContract(BottlesExport, res.body).bottles).toHaveLength(1);
  });

  it('POST /api/bottles/export answers BottlesExport', async () => {
    const { id } = await seedBottle();
    const list = await request.get('/api/bottles').set(authHeader());

    const res = await request
      .post('/api/bottles/export')
      .set(authHeader())
      .send({ ids: [id], stockVersion: list.headers['x-stock-version'] });

    expect(res.status).toBe(200);
    expect(expectContract(BottlesExport, res.body).bottles).toHaveLength(1);
  });
});

describe('response contract of the health route', () => {
  it('GET /api/health answers HealthResponse, when the database answers and when it fails', async () => {
    const ok = await request.get('/api/health');
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('SQLITE_CANTOPEN'));
    const unavailable = await request.get('/api/health');

    expect([ok.status, unavailable.status]).toEqual([200, 503]);
    expectContract(HealthResponse, ok.body);
    expectContract(HealthResponse, unavailable.body);
  });
});
