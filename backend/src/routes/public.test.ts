import { type ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setTimeout } from 'timers/promises';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  getAuthToken,
  prisma,
  seedCocktail,
  seedCocktailUsing,
  seedCategory,
  seedBottle,
  seedUnit,
  seedIngredient,
  seedMenu,
  lineOfSource,
} from '../test/helpers';
import type { CocktailExportFile } from '../services/cocktail/cocktailExport';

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

const PRIVATE_BOTTLE_FIELDS = ['purchasePrice', 'openedAt', 'remainingPercent'];

/** The fields of a recipe line of GET /api/public/cocktails/:id these tests read. */
interface PublicRecipeLine {
  sourceType: string;
  unit: { abbreviation: string };
  bottle: { name: string; category: { name: string } } | null;
  category: { name: string } | null;
  ingredient: { name: string } | null;
}

/** A recipe line of GET /api/public/cocktails/:id for the admin, with its preferred bottles. */
interface AdminRecipeLine {
  sourceType: string;
  preferredBottles: { bottle: { name: string } }[];
}

/** The names a GET /api/public/menus/:slug body lists, as these tests read them. */
interface PublicMenuNames {
  cocktails: { cocktail: { name: string } }[];
  bottles: { bottle: { name: string } }[];
}

/** Put a cocktail in a menu, creating the menu on first use. */
async function addCocktailToMenu(
  cocktailId: number,
  options: { slug?: string; isPublic?: boolean; isHidden?: boolean } = {},
) {
  const slug = options.slug ?? 'public-menu';
  const menu = await prisma.menu.upsert({
    where: { slug },
    update: {},
    create: { name: slug, slug, type: 'COCKTAILS', isPublic: options.isPublic ?? true },
  });
  await prisma.menuCocktail.create({
    data: { menuId: menu.id, cocktailId, isHidden: options.isHidden ?? false },
  });
  return menu;
}

function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

function expiredAdminToken(): string {
  return getAuthToken(1, { expiresInSeconds: -60 });
}

/** Cocktail with a note, a private bottle and a CATEGORY ingredient with a preferred bottle. */
async function seedPrivateCocktail() {
  const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
  const category = await seedCategory({ name: 'Rum', type: 'SPIRIT' });
  const bottle = await seedBottle({
    name: 'Havana Club',
    categoryId: category.id,
    purchasePrice: 42,
  });
  await prisma.bottle.update({ where: { id: bottle.id }, data: { openedAt: new Date() } });

  const cocktail = await prisma.cocktail.create({
    data: { name: 'Secret Daiquiri', notes: 'Use the good rum', tags: '' },
  });
  await prisma.cocktailIngredient.create({
    data: {
      cocktailId: cocktail.id,
      sourceType: 'BOTTLE',
      bottleId: bottle.id,
      quantity: 5,
      unitId: unit.id,
      position: 0,
    },
  });
  const categoryIngredient = await prisma.cocktailIngredient.create({
    data: {
      cocktailId: cocktail.id,
      sourceType: 'CATEGORY',
      categoryId: category.id,
      quantity: 1,
      unitId: unit.id,
      position: 1,
    },
  });
  await prisma.cocktailPreferredBottle.create({
    data: { cocktailIngredientId: categoryIngredient.id, bottleId: bottle.id },
  });
  return { cocktail, bottle };
}

function withoutPreferredBottles(line: Record<string, unknown>): Record<string, unknown> {
  const publicLine = { ...line };
  delete publicLine.preferredBottles;
  return publicLine;
}

function expectNoPrivateBottleFields(body: unknown) {
  const json = JSON.stringify(body);
  for (const field of PRIVATE_BOTTLE_FIELDS) {
    expect(json).not.toContain(field);
  }
}

describe('GET /api/public/menus', () => {
  it('should return empty array when no menus are public', async () => {
    const res = await request.get('/api/public/menus');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('should return only public menus', async () => {
    await prisma.menu.create({
      data: { name: 'Public Menu', slug: 'public-menu', type: 'COCKTAILS', isPublic: true },
    });
    const res = await request.get('/api/public/menus');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].name).toBe('Public Menu');
  });

  it('should not count hidden cocktails, hidden bottles or empty bottles', async () => {
    const visible = await seedCocktail({ name: 'Visible' });
    const hidden = await seedCocktail({ name: 'Hidden' });
    const menu = await addCocktailToMenu(visible.id);
    await addCocktailToMenu(hidden.id, { isHidden: true });

    const fullBottle = await seedBottle({ name: 'Full' });
    const hiddenBottle = await seedBottle({ name: 'Hidden bottle' });
    const emptyBottle = await seedBottle({ name: 'Empty', remainingPercent: 0 });
    await prisma.menuBottle.createMany({
      data: [
        { menuId: menu.id, bottleId: fullBottle.id },
        { menuId: menu.id, bottleId: hiddenBottle.id, isHidden: true },
        { menuId: menu.id, bottleId: emptyBottle.id },
      ],
    });

    const res = await request.get('/api/public/menus');
    expect(res.status).toBe(200);
    expect(res.body[0]._count).toEqual({ cocktails: 1, bottles: 1 });
  });
});

describe('GET /api/public/menus/:slug', () => {
  it('should return 404 for non-existent menu', async () => {
    const res = await request.get('/api/public/menus/nonexistent');
    expect(res.status).toBe(404);
  });

  it('should return 404 for non-public menu without auth', async () => {
    // aperitifs is seeded as isPublic: false
    const res = await request.get('/api/public/menus/aperitifs');
    expect(res.status).toBe(404);
  });

  it('should allow admin preview of non-public menu', async () => {
    const res = await request.get('/api/public/menus/aperitifs').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.slug).toBe('aperitifs');
  });

  it('should return 404 for non-public menu with an unverified token', async () => {
    const res = await request.get('/api/public/menus/aperitifs').set(bearer('x'));
    expect(res.status).toBe(404);
  });

  it('should return 404 for non-public menu with a non-Bearer authorization header', async () => {
    const res = await request.get('/api/public/menus/aperitifs').set({ Authorization: 'x' });
    expect(res.status).toBe(404);
  });

  it('should return 404 for non-public menu with a token signed by another secret', async () => {
    const forged = getAuthToken(1, { secret: 'another-secret' });
    const res = await request.get('/api/public/menus/aperitifs').set(bearer(forged));
    expect(res.status).toBe(404);
  });

  it('should return 404 for non-public menu with an expired admin token', async () => {
    const res = await request.get('/api/public/menus/aperitifs').set(bearer(expiredAdminToken()));
    expect(res.status).toBe(404);
  });

  it('should serve a public menu to a guest holding an expired token', async () => {
    await prisma.menu.create({
      data: { name: 'Open Menu', slug: 'open-menu', type: 'COCKTAILS', isPublic: true },
    });
    const res = await request.get('/api/public/menus/open-menu').set(bearer(expiredAdminToken()));
    expect(res.status).toBe(200);
  });

  it('should return public menu with sections, cocktails, bottles', async () => {
    await prisma.menu.create({
      data: { name: 'Open Menu', slug: 'open-menu', type: 'COCKTAILS', isPublic: true },
    });
    const res = await request.get('/api/public/menus/open-menu');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('sections');
    expect(res.body).toHaveProperty('cocktails');
    expect(res.body).toHaveProperty('bottles');
  });

  it('should never return hidden cocktails or bottles, for guests and admins', async () => {
    const visible = await seedCocktail({ name: 'Visible' });
    const hidden = await seedCocktail({ name: 'Hidden' });
    const menu = await addCocktailToMenu(visible.id, { slug: 'mixed' });
    await addCocktailToMenu(hidden.id, { slug: 'mixed', isHidden: true });

    const visibleBottle = await seedBottle({ name: 'Visible bottle' });
    const hiddenBottle = await seedBottle({ name: 'Hidden bottle' });
    await prisma.menuBottle.createMany({
      data: [
        { menuId: menu.id, bottleId: visibleBottle.id },
        { menuId: menu.id, bottleId: hiddenBottle.id, isHidden: true },
      ],
    });

    for (const headers of [{}, authHeader()]) {
      const res = await request.get('/api/public/menus/mixed').set(headers);
      expect(res.status).toBe(200);
      const { cocktails, bottles }: PublicMenuNames = res.body;
      expect(cocktails.map((mc) => mc.cocktail.name)).toEqual(['Visible']);
      expect(bottles.map((mb) => mb.bottle.name)).toEqual(['Visible bottle']);
    }
  });

  it('should not expose inventory fields of bottles', async () => {
    const { cocktail, bottle } = await seedPrivateCocktail();
    const menu = await addCocktailToMenu(cocktail.id);
    await prisma.menuBottle.create({ data: { menuId: menu.id, bottleId: bottle.id } });

    for (const headers of [{}, authHeader()]) {
      const res = await request.get('/api/public/menus/public-menu').set(headers);
      expect(res.status).toBe(200);
      expect(res.body.bottles).toHaveLength(1);
      expectNoPrivateBottleFields(res.body);
    }
  });

  it('should return cocktail notes to the admin only', async () => {
    const { cocktail } = await seedPrivateCocktail();
    await addCocktailToMenu(cocktail.id);

    const guest = await request.get('/api/public/menus/public-menu');
    expect(guest.body.cocktails[0].cocktail).not.toHaveProperty('notes');

    const admin = await request.get('/api/public/menus/public-menu').set(authHeader());
    expect(admin.body.cocktails[0].cocktail.notes).toBe('Use the good rum');
  });
});

describe('GET /api/public/settings', () => {
  it('should return site settings without auth', async () => {
    const res = await request.get('/api/public/settings');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('siteName');
    expect(res.body).toHaveProperty('siteIcon');
  });

  // Two supertest requests do not interleave, so this also passed with the former lookup-then-create:
  // settingsService.test.ts is what proves the race is gone. This one checks the route answers.
  it('should create the default settings once when two first requests arrive together', async () => {
    await prisma.siteSettings.deleteMany();
    const responses = await Promise.all([
      request.get('/api/public/settings'),
      request.get('/api/public/settings'),
    ]);
    expect(responses.map((res) => res.status)).toEqual([200, 200]);
    expect(responses[0].body).toEqual({ siteName: 'Carta Cocktail', siteIcon: '' });
    expect(await prisma.siteSettings.count()).toBe(1);
  });
});

// Asked by nginx on each load of a /menu/ page (frontend/nginx.conf.template)
describe('GET /api/public/embed-origins', () => {
  const setStoredOrigins = (embedOrigins: string) =>
    prisma.siteSettings.update({ where: { id: 1 }, data: { embedOrigins } });

  it('sends an empty header when no site may embed the menu', async () => {
    const res = await request.get('/api/public/embed-origins');
    expect(res.status).toBe(204);
    expect(res.headers['x-embed-origins']).toBe('');
  });

  it('sends the allowed origins without auth, separated by a space', async () => {
    await setStoredOrigins('https://www.mon-bar.fr https://bar.example:8443');
    const res = await request.get('/api/public/embed-origins');
    expect(res.status).toBe(204);
    expect(res.headers['x-embed-origins']).toBe('https://www.mon-bar.fr https://bar.example:8443');
  });

  it('never sends a stored value that would change the meaning of the CSP', async () => {
    await setStoredOrigins("https://ok.example 'unsafe-inline'; * https://other.example/path");
    const res = await request.get('/api/public/embed-origins');
    expect(res.headers['x-embed-origins']).toBe('https://ok.example');
  });
});

describe('GET /api/public/units', () => {
  it('should return units without auth', async () => {
    await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
    await seedUnit({ name: 'Millilitre', abbreviation: 'ml' });
    const res = await request.get('/api/public/units');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].name).toBe('Centilitre');
    expect(res.body[1].name).toBe('Millilitre');
  });

  it('should return nameTranslations as an object', async () => {
    await seedUnit({
      name: 'Centilitre',
      abbreviation: 'cl',
      nameTranslations: JSON.stringify({ fr: 'Centilitre', en: 'Centiliter' }),
    });
    const res = await request.get('/api/public/units');
    expect(res.status).toBe(200);
    expect(res.body[0].nameTranslations).toEqual({ fr: 'Centilitre', en: 'Centiliter' });
  });

  it('should return empty array when no units exist', async () => {
    const res = await request.get('/api/public/units');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('GET /api/public/cocktails/:id', () => {
  it('should return 404 for non-existent cocktail', async () => {
    const res = await request.get('/api/public/cocktails/9999');
    expect(res.status).toBe(404);
  });

  it('should return 404 for a non-numeric id', async () => {
    const res = await request.get('/api/public/cocktails/abc').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return a cocktail visible in a public menu', async () => {
    const cocktail = await seedCocktail({ name: 'Public Mojito' });
    await addCocktailToMenu(cocktail.id);
    const res = await request.get(`/api/public/cocktails/${cocktail.id}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Public Mojito');
  });

  it('should hide a cocktail that is in no menu from guests, not from the admin', async () => {
    const cocktail = await seedCocktail({ name: 'Draft' });

    const guest = await request.get(`/api/public/cocktails/${cocktail.id}`);
    expect(guest.status).toBe(404);

    const admin = await request.get(`/api/public/cocktails/${cocktail.id}`).set(authHeader());
    expect(admin.status).toBe(200);
    expect(admin.body.name).toBe('Draft');
  });

  it('should treat an expired admin token as a guest on an off-menu cocktail', async () => {
    const cocktail = await seedCocktail({ name: 'Draft' });

    const detail = await request
      .get(`/api/public/cocktails/${cocktail.id}`)
      .set(bearer(expiredAdminToken()));
    expect(detail.status).toBe(404);

    const exported = await request
      .get(`/api/public/cocktails/${cocktail.id}/export`)
      .set(bearer(expiredAdminToken()));
    expect(exported.status).toBe(404);
  });

  it('should return 404 to guests when the cocktail is hidden in its only public menu', async () => {
    const cocktail = await seedCocktail({ name: 'Hidden' });
    await addCocktailToMenu(cocktail.id, { isHidden: true });
    const res = await request.get(`/api/public/cocktails/${cocktail.id}`);
    expect(res.status).toBe(404);
  });

  it('should return 404 to guests when the cocktail is only in an unpublished menu', async () => {
    const cocktail = await seedCocktail({ name: 'Unpublished' });
    await addCocktailToMenu(cocktail.id, { slug: 'draft-menu', isPublic: false });
    const res = await request.get(`/api/public/cocktails/${cocktail.id}`);
    expect(res.status).toBe(404);
  });

  it('should return notes and preferred bottles to the admin only, without inventory fields', async () => {
    const { cocktail } = await seedPrivateCocktail();
    await addCocktailToMenu(cocktail.id);

    const guest = await request.get(`/api/public/cocktails/${cocktail.id}`);
    expect(guest.status).toBe(200);
    expect(guest.body).not.toHaveProperty('notes');
    for (const ingredient of guest.body.ingredients) {
      expect(ingredient).not.toHaveProperty('preferredBottles');
    }
    expectNoPrivateBottleFields(guest.body);

    const admin = await request.get(`/api/public/cocktails/${cocktail.id}`).set(authHeader());
    expect(admin.status).toBe(200);
    expect(admin.body.notes).toBe('Use the good rum');
    const adminLines: AdminRecipeLine[] = admin.body.ingredients;
    const categoryIngredient = lineOfSource(adminLines, 'CATEGORY');
    expect(categoryIngredient.preferredBottles[0].bottle.name).toBe('Havana Club');
    expectNoPrivateBottleFields(admin.body);
  });
});

describe('GET /api/public/cocktails/:id/export', () => {
  it('should return 404 for non-existent cocktail', async () => {
    const res = await request.get('/api/public/cocktails/9999/export');
    expect(res.status).toBe(404);
  });

  it('should return 404 for a non-numeric id', async () => {
    const res = await request.get('/api/public/cocktails/abc/export').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return export payload with version=1', async () => {
    const cocktail = await seedCocktail({ name: 'Export Public' });
    await addCocktailToMenu(cocktail.id);
    const res = await request.get(`/api/public/cocktails/${cocktail.id}/export`);
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(1);
    expect(res.body.cocktail.name).toBe('Export Public');
    expect(res.headers['content-disposition']).toContain('cocktail-export-public.json');
  });

  it('should refuse to export a cocktail outside public menus to guests, not to the admin', async () => {
    const cocktail = await seedCocktail({ name: 'Draft' });
    await addCocktailToMenu(cocktail.id, { isHidden: true });

    const guest = await request.get(`/api/public/cocktails/${cocktail.id}/export`);
    expect(guest.status).toBe(404);

    const admin = await request
      .get(`/api/public/cocktails/${cocktail.id}/export`)
      .set(authHeader());
    expect(admin.status).toBe(200);
  });

  it('should leave notes and preferred bottles out of a guest export', async () => {
    const { cocktail } = await seedPrivateCocktail();
    await addCocktailToMenu(cocktail.id);

    const res = await request.get(`/api/public/cocktails/${cocktail.id}/export`);
    expect(res.status).toBe(200);
    expect(res.body.cocktail).not.toHaveProperty('notes');
    for (const ingredient of res.body.cocktail.ingredients) {
      expect(ingredient).not.toHaveProperty('preferredBottles');
    }
    expectNoPrivateBottleFields(res.body);
  });

  it('should match the admin export, notes and preferred bottles aside', async () => {
    const { cocktail } = await seedPrivateCocktail();
    await addCocktailToMenu(cocktail.id);

    const guest = await request.get(`/api/public/cocktails/${cocktail.id}/export`);
    const adminPublic = await request
      .get(`/api/public/cocktails/${cocktail.id}/export`)
      .set(authHeader());
    const admin = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());

    expect(adminPublic.body.cocktail).toEqual(admin.body.cocktail);
    const { notes, ingredients, ...adminRest } = admin.body.cocktail;
    expect(notes).toBe('Use the good rum');
    expect(ingredients[1].preferredBottles).toEqual([{ name: 'Havana Club', categoryName: 'Rum' }]);
    expect(guest.body.cocktail).toEqual({
      ...adminRest,
      ingredients: ingredients.map(withoutPreferredBottles),
    });
    expect(guest.headers['content-disposition']).toBe(admin.headers['content-disposition']);
  });
});

describe('GET /api/public/cocktails/:id/export - line without source (C-73)', () => {
  async function seedOrphanCocktail() {
    const { cocktail } = await seedPrivateCocktail();
    // As a category deleted before v1.8.0 left its line
    await prisma.cocktailIngredient.updateMany({
      where: { cocktailId: cocktail.id, sourceType: 'CATEGORY' },
      data: { categoryId: null },
    });
    return cocktail;
  }

  const exportPublic = (id: number) => request.get(`/api/public/cocktails/${id}/export`);

  it('should refuse a guest without naming the recipe, its lines or its notes', async () => {
    const cocktail = await seedOrphanCocktail();
    await addCocktailToMenu(cocktail.id);

    const english = await exportPublic(cocktail.id);
    const french = await exportPublic(cocktail.id).set('Accept-Language', 'fr');

    expect([english.status, french.status]).toEqual([409, 409]);
    expect(english.body).toEqual({ error: 'This recipe cannot be exported at the moment.' });
    expect(french.body).toEqual({
      error: 'Cette recette ne peut pas être exportée pour le moment.',
    });
  });

  it('should give a guest the same answer for a line of an unknown source type', async () => {
    const cocktail = await seedOrphanCocktail();
    await addCocktailToMenu(cocktail.id);
    await prisma.cocktailIngredient.updateMany({
      where: { cocktailId: cocktail.id, sourceType: 'CATEGORY' },
      data: { sourceType: 'GARNISH' },
    });

    const res = await exportPublic(cocktail.id);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'This recipe cannot be exported at the moment.' });
  });

  it('should still answer 404 to a guest for a cocktail outside public menus', async () => {
    const cocktail = await seedOrphanCocktail();
    await addCocktailToMenu(cocktail.id, { isHidden: true });

    expect((await exportPublic(cocktail.id)).status).toBe(404);
  });

  it('should name the line to the admin, without the private fields', async () => {
    const cocktail = await seedOrphanCocktail();

    const res = await exportPublic(cocktail.id).set(authHeader());

    expect(res.status).toBe(409);
    expect(res.body.details).toEqual({
      cocktails: [
        {
          id: cocktail.id,
          name: 'Secret Daiquiri',
          lines: [{ line: 1, sourceType: 'CATEGORY', quantity: 1, unitAbbreviation: 'cl' }],
        },
      ],
    });
  });

  it('should leave the private fields out of a guest export once repaired', async () => {
    const cocktail = await seedOrphanCocktail();
    await addCocktailToMenu(cocktail.id);
    const rum = await prisma.category.findFirstOrThrow({ where: { name: 'Rum' } });
    await prisma.cocktailIngredient.updateMany({
      where: { cocktailId: cocktail.id, sourceType: 'CATEGORY' },
      data: { categoryId: rum.id },
    });

    const res = await exportPublic(cocktail.id);

    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/notes|preferredBottles|good rum/);
    const preview = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send(res.body);
    expect(preview.status).toBe(200);
  });
});

describe('GET /api/public/cocktails/:id/export - all 3 source types', () => {
  it('should map BOTTLE, CATEGORY, and INGREDIENT source types correctly for the admin', async () => {
    const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
    const category = await seedCategory({
      name: 'Rum',
      type: 'SPIRIT',
      desiredStock: 2,
      nameTranslations: JSON.stringify({ en: 'Rum', fr: 'Rhum' }),
    });
    const bottle = await seedBottle({
      name: 'Havana Club 3 ans',
      categoryId: category.id,
    });
    const ingredient = await seedIngredient({
      name: 'Fresh Lime Juice',
      icon: 'lime',
      nameTranslations: JSON.stringify({ en: 'Fresh Lime Juice', fr: 'Jus de citron vert' }),
    });

    const cocktail = await prisma.cocktail.create({
      data: {
        name: 'Rich Mojito',
        description: 'A classic mojito',
        notes: 'Shake well',
        tags: 'classic,fruity',
      },
    });

    // BOTTLE ingredient at position 0
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'BOTTLE',
        bottleId: bottle.id,
        quantity: 5,
        unitId: unit.id,
        position: 0,
      },
    });

    // CATEGORY ingredient at position 1 (with a preferred bottle)
    const categoryIng = await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'CATEGORY',
        categoryId: category.id,
        quantity: 2,
        unitId: unit.id,
        position: 1,
      },
    });

    // Preferred bottle on the CATEGORY ingredient
    await prisma.cocktailPreferredBottle.create({
      data: {
        cocktailIngredientId: categoryIng.id,
        bottleId: bottle.id,
      },
    });

    // INGREDIENT ingredient at position 2
    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'INGREDIENT',
        ingredientId: ingredient.id,
        quantity: 3,
        unitId: unit.id,
        position: 2,
      },
    });

    // Add an instruction
    await prisma.cocktailInstruction.create({
      data: { cocktailId: cocktail.id, stepNumber: 1, text: 'Muddle the lime.' },
    });

    // Admin export: the only one that carries notes and preferred bottles
    const res = await request.get(`/api/public/cocktails/${cocktail.id}/export`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(1);

    const c: CocktailExportFile['payload']['cocktail'] = res.body.cocktail;
    expect(c.name).toBe('Rich Mojito');
    expect(c.description).toBe('A classic mojito');
    expect(c.notes).toBe('Shake well');
    // Tags parsed from comma-separated string
    expect(c.tags).toEqual(['classic', 'fruity']);

    // Instructions mapped
    expect(c.instructions).toHaveLength(1);
    expect(c.instructions[0].stepNumber).toBe(1);
    expect(c.instructions[0].text).toBe('Muddle the lime.');

    // Find the BOTTLE ingredient
    const bottleIngResult = lineOfSource(c.ingredients, 'BOTTLE');
    expect(bottleIngResult.sourceName).toBe('Havana Club 3 ans');
    expect(bottleIngResult.sourceDetail.categoryName).toBe('Rum');
    expect(bottleIngResult.sourceDetail.categoryType).toBe('SPIRIT');

    // Find the CATEGORY ingredient
    const categoryIngResult = lineOfSource(c.ingredients, 'CATEGORY');
    expect(categoryIngResult.sourceName).toBe('Rum');
    expect(categoryIngResult.sourceDetail.type).toBe('SPIRIT');
    // Desired stock is inventory data: never exported
    expect(categoryIngResult.sourceDetail).not.toHaveProperty('desiredStock');
    // Preferred bottles mapped
    expect(categoryIngResult.preferredBottles).toHaveLength(1);
    expect(categoryIngResult.preferredBottles?.[0].name).toBe('Havana Club 3 ans');
    expect(categoryIngResult.preferredBottles?.[0].categoryName).toBe('Rum');

    // Find the INGREDIENT ingredient
    const ingredientIngResult = lineOfSource(c.ingredients, 'INGREDIENT');
    expect(ingredientIngResult.sourceName).toBe('Fresh Lime Juice');
    expect(ingredientIngResult.sourceDetail.icon).toBe('lime');
  });
});

describe('GET /api/public/cocktails/:id - rich data with all source types', () => {
  it('should return cocktail with BOTTLE, CATEGORY, and INGREDIENT ingredients', async () => {
    const unit = await seedUnit({ name: 'Millilitre', abbreviation: 'ml' });
    const category = await seedCategory({ name: 'Gin', type: 'SPIRIT' });
    const bottle = await seedBottle({ name: 'Hendricks', categoryId: category.id });
    const ingredient = await seedIngredient({ name: 'Tonic Water', icon: 'tonic' });

    const cocktail = await prisma.cocktail.create({
      data: { name: 'Gin Tonic Deluxe', tags: '' },
    });
    await addCocktailToMenu(cocktail.id);

    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'BOTTLE',
        bottleId: bottle.id,
        quantity: 5,
        unitId: unit.id,
        position: 0,
      },
    });

    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'CATEGORY',
        categoryId: category.id,
        quantity: 1,
        unitId: unit.id,
        position: 1,
      },
    });

    await prisma.cocktailIngredient.create({
      data: {
        cocktailId: cocktail.id,
        sourceType: 'INGREDIENT',
        ingredientId: ingredient.id,
        quantity: 15,
        unitId: unit.id,
        position: 2,
      },
    });

    const res = await request.get(`/api/public/cocktails/${cocktail.id}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Gin Tonic Deluxe');

    const ingredients: PublicRecipeLine[] = res.body.ingredients;
    expect(ingredients).toHaveLength(3);

    const bottleIng = lineOfSource(ingredients, 'BOTTLE');
    expect(bottleIng.bottle?.name).toBe('Hendricks');
    expect(bottleIng.bottle?.category.name).toBe('Gin');

    const categoryIng = lineOfSource(ingredients, 'CATEGORY');
    expect(categoryIng.category?.name).toBe('Gin');

    const ingredientIng = lineOfSource(ingredients, 'INGREDIENT');
    expect(ingredientIng.ingredient?.name).toBe('Tonic Water');
    expect(ingredientIng.unit.abbreviation).toBe('ml');
  });
});

describe('GET /api/public/menus/:slug - menu with cocktails and bottles', () => {
  it('should return public menu with cocktails and bottles populated', async () => {
    const category = await seedCategory({ name: 'Whisky', type: 'SPIRIT' });
    const bottle = await seedBottle({
      name: 'Laphroaig 10',
      categoryId: category.id,
      isApero: true,
      alcoholPercentage: 40,
      location: 'B57',
    });
    const cocktail = await prisma.cocktail.create({
      data: { name: 'Scotch Sour', tags: '' },
    });
    await prisma.cocktailInstruction.create({
      data: { cocktailId: cocktail.id, stepNumber: 1, text: 'Shake with ice' },
    });

    const menu = await prisma.menu.create({
      data: { name: 'Whisky Bar', slug: 'whisky-bar', type: 'COCKTAILS', isPublic: true },
    });

    await prisma.menuCocktail.create({
      data: { menuId: menu.id, cocktailId: cocktail.id, position: 0 },
    });

    await prisma.menuBottle.create({
      data: { menuId: menu.id, bottleId: bottle.id, position: 0 },
    });

    const res = await request.get('/api/public/menus/whisky-bar');
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Whisky Bar');
    expect(res.body.cocktails).toHaveLength(1);
    expect(res.body.cocktails[0].cocktail.name).toBe('Scotch Sour');
    expect(res.body.cocktails[0].cocktail.instructions[0].text).toBe('Shake with ice');
    expect(res.body.bottles).toHaveLength(1);
    expect(res.body.bottles[0].bottle.name).toBe('Laphroaig 10');
    expect(res.body.bottles[0].bottle.category.name).toBe('Whisky');
    expect(res.body.bottles[0].bottle.alcoholPercentage).toBe(40);
    // The storage location stays public: the bottle menu displays it to guests
    expect(res.body.bottles[0].bottle.location).toBe('B57');
    expect(res.body.bottles[0].bottle.capacityMl).toBe(700);
    expect(res.body.bottles[0].bottle.categoryId).toBe(category.id);
  });
});

describe('GET /api/public/menus/:slug - bottle menus', () => {
  async function createBottle(name: string, remainingPercent: number) {
    const category = (await prisma.category.findFirst()) ?? (await seedCategory());
    const res = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ name, categoryId: category.id, capacityMl: 700, remainingPercent, isApero: true });
    return res.body as { id: number };
  }

  async function publicBottleNames(slug: string): Promise<string[]> {
    const res = await request.get(`/api/public/menus/${slug}`);
    expect(res.status).toBe(200);
    return res.body.bottles.map((mb: { bottle: { name: string } }) => mb.bottle.name);
  }

  it('should never show an empty checked bottle, in the system menu or a personal one', async () => {
    await prisma.menu.update({ where: { slug: 'aperitifs' }, data: { isPublic: true } });
    const personal = await seedMenu({ slug: 'summer', type: 'APEROS', isPublic: true });
    await createBottle('Aperol', 100);
    const empty = await createBottle('Campari', 0);
    await request
      .post('/api/menu-bottles')
      .set(authHeader())
      .send({ menuId: personal.id, bottleId: empty.id });

    expect(await publicBottleNames('aperitifs')).toEqual(['Aperol']);
    expect(await publicBottleNames('summer')).toEqual([]);
    // Still listed, hidden from guests only while empty
    expect(await prisma.menuBottle.count({ where: { bottleId: empty.id } })).toBe(2);
  });

  it('should not show a bottle excluded from the system menu', async () => {
    const aperitifs = await prisma.menu.update({
      where: { slug: 'aperitifs' },
      data: { isPublic: true },
    });
    await createBottle('Aperol', 100);
    const excluded = await createBottle('Lillet', 100);
    const entry = await prisma.menuBottle.findFirstOrThrow({
      where: { menuId: aperitifs.id, bottleId: excluded.id },
    });
    await request.delete(`/api/menu-bottles/${entry.id}`).set(authHeader());

    await request.post(`/api/menu-bottles/menu/${aperitifs.id}/sync`).set(authHeader());

    expect(await publicBottleNames('aperitifs')).toEqual(['Aperol']);
  });
});

describe('public availability (manual switch and stock)', () => {
  /** One more recipe line: no key at all makes an orphan line, as a source deleted before v1.8.0 left it. */
  type OtherLine = { sourceType: string; ingredientId?: number };

  /**
   * A cocktail in the public menu whose recipe takes 4 cl of a bottle filled at
   * `remainingPercent`, then one unit of each of `otherLines`.
   */
  async function seedMenuCocktail(
    isAvailable: boolean,
    remainingPercent: number,
    otherLines: OtherLine[] = [],
  ) {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const bottle = await seedBottle({ name: 'Rum', capacityMl: 700, remainingPercent });
    const lines = [
      { sourceType: 'BOTTLE', bottleId: bottle.id, unitId: unit.id, quantity: 4 },
      ...otherLines.map((otherLine) => ({ ...otherLine, unitId: unit.id, quantity: 1 })),
    ];
    const cocktail = await prisma.cocktail.create({
      data: { name: 'Daiquiri', isAvailable, ingredients: { create: lines } },
    });
    await addCocktailToMenu(cocktail.id);
    return cocktail;
  }

  /** The cocktail as the menu serves it, then as its detail page gets it. */
  async function fetchPublicCocktail(cocktailId: number) {
    const menu = await request.get('/api/public/menus/public-menu');
    const detail = await request.get(`/api/public/cocktails/${cocktailId}`);
    expect(menu.status).toBe(200);
    expect(detail.status).toBe(200);
    return [menu.body.cocktails[0].cocktail, detail.body];
  }

  it('should mark a cocktail available when switched on and in stock', async () => {
    const cocktail = await seedMenuCocktail(true, 100);

    for (const served of await fetchPublicCocktail(cocktail.id)) {
      expect(served).toMatchObject({ isAvailable: true, available: true });
    }
  });

  it('should mark a cocktail switched on but out of stock unavailable', async () => {
    const cocktail = await seedMenuCocktail(true, 0);

    for (const served of await fetchPublicCocktail(cocktail.id)) {
      expect(served).toMatchObject({ isAvailable: true, available: false });
    }
  });

  it('should mark a cocktail in stock but switched off unavailable', async () => {
    const cocktail = await seedMenuCocktail(false, 100);

    for (const served of await fetchPublicCocktail(cocktail.id)) {
      expect(served).toMatchObject({ isAvailable: false, available: false });
    }
  });

  it('should mark a cocktail available when switched on and in stock despite an orphan line', async () => {
    const cocktail = await seedMenuCocktail(true, 100, [{ sourceType: 'CATEGORY' }]);

    for (const served of await fetchPublicCocktail(cocktail.id)) {
      expect(served).toMatchObject({ isAvailable: true, available: true });
    }
  });

  it('should mark a cocktail with an empty recipe unavailable (U18)', async () => {
    const cocktail = await prisma.cocktail.create({ data: { name: 'Draft' } });
    await addCocktailToMenu(cocktail.id);

    for (const served of await fetchPublicCocktail(cocktail.id)) {
      expect(served).toMatchObject({ isAvailable: true, available: false });
    }
  });

  it('should still mark a cocktail with a switched-off ingredient unavailable', async () => {
    const mint = await seedIngredient({ name: 'Mint', isAvailable: false });
    const cocktail = await seedMenuCocktail(true, 100, [
      { sourceType: 'INGREDIENT', ingredientId: mint.id },
    ]);

    for (const served of await fetchPublicCocktail(cocktail.id)) {
      expect(served).toMatchObject({ isAvailable: true, available: false });
    }
  });

  it('should add up what a recipe takes from a bottle and from its category (C-77)', async () => {
    const unit = await seedUnit({ abbreviation: 'ml', conversionFactorToMl: 1 });
    const rums = await seedCategory({ name: 'Rum' });
    const bottle = await seedBottle({ categoryId: rums.id, capacityMl: 50 });
    const cocktail = await seedCocktailUsing('Rum punch', unit.id, [
      { sourceType: 'BOTTLE', bottleId: bottle.id, quantity: 30 },
      { sourceType: 'CATEGORY', categoryId: rums.id, quantity: 30 },
    ]);
    await addCocktailToMenu(cocktail.id);
    const expectAvailable = async (available: boolean) => {
      for (const served of await fetchPublicCocktail(cocktail.id)) {
        expect(served).toMatchObject({ isAvailable: true, available });
      }
    };

    await expectAvailable(false);
    await prisma.bottle.update({ where: { id: bottle.id }, data: { capacityMl: 60 } });
    await expectAvailable(true);
  });

  it('should serve the same bytes whatever the bottles outside the recipes (C-79)', async () => {
    await seedMenuCocktail(true, 100);
    const fetchMenu = async () => (await request.get('/api/public/menus/public-menu')).text;
    const initial = await fetchMenu();
    expect(JSON.parse(initial).cocktails[0].cocktail.available).toBe(true);

    const other = await seedCategory({ name: 'Outside the recipes' });
    for (const name of ['Other 1', 'Other 2']) await seedBottle({ name, categoryId: other.id });
    expect(await fetchMenu()).toBe(initial);

    await prisma.bottle.deleteMany({ where: { categoryId: other.id } });
    expect(await fetchMenu()).toBe(initial);

    // The comparison sees the useful stock
    await prisma.bottle.updateMany({ data: { remainingPercent: 0 } });
    expect(JSON.parse(await fetchMenu()).cocktails[0].cocktail.available).toBe(false);
  });
});

// Runs the real tool: its own suite (scripts/performance/test) has no backend dependency
describe('scripts/performance on a tiny menu (C-79)', () => {
  const root = fs.realpathSync(path.resolve(__dirname, '../../..'));
  const tool = path.join(root, 'scripts/performance/run.mjs');
  // The tool gives its worker 10 s, then its children 10 s
  const STOP_TIMEOUT_MS = 25_000;
  const KILL_TIMEOUT_MS = 5_000;
  const workFolders = path.join(root, 'build/performance');

  interface ToolRun {
    child: ChildProcess;
    stdout: string;
    stderr: string;
    /** Exit code and signal, once stderr is closed: the worker and its children share it. */
    closed: Promise<unknown[]>;
  }

  let runs: ToolRun[] = [];
  /** Report and foreign TMPDIR of the test: no database goes there. */
  let outside: string;

  beforeEach(() => {
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'carta.'));
  });

  // Runs after a failure or a timeout too. The test may still be going on: what it uses is kept in
  // constants before the first wait, so that a late cleanup never reaches the next test (D-58).
  afterEach(
    async () => {
      const [ownRuns, ownFolder] = [runs, outside];
      runs = [];
      try {
        await Promise.all(ownRuns.map(stopTool));
        fs.rmSync(ownFolder, { recursive: true });
      } catch (error) {
        // A process may still use it: say where it is instead of removing it
        if (error instanceof Error) error.message += `\nTest folder kept: ${ownFolder}`;
        throw error;
      }
    },
    STOP_TIMEOUT_MS + 2 * KILL_TIMEOUT_MS,
  );

  function startTool(cwd: string, ...args: string[]): ToolRun {
    const child = spawn(process.execPath, [tool, ...args], {
      cwd,
      env: { ...process.env, TMPDIR: outside },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const closed = new Promise<unknown[]>((resolve) => {
      child.once('close', (...result) => resolve(result));
      child.once('error', (error) => resolve([error.message]));
    });
    const run: ToolRun = { child, stdout: '', stderr: '', closed };
    child.stdout.on('data', (chunk) => (run.stdout += chunk));
    child.stderr.on('data', (chunk) => (run.stderr += chunk));
    runs.push(run);
    return run;
  }

  const workerPid = (run: ToolRun) => Number(/^Worker process: (\d+)$/m.exec(run.stderr)?.[1]);
  const workFolder = (run: ToolRun) => /^Working folder.*: (.+)\n/m.exec(run.stderr)?.[1] ?? '';

  const closesWithin = (run: ToolRun, timeoutMs: number): Promise<boolean> =>
    Promise.race([run.closed.then(() => true), setTimeout(timeoutMs, false, { ref: false })]);

  /** Stops the tool, then its worker, and removes the folder they leave once both are gone. */
  async function stopTool(run: ToolRun): Promise<void> {
    run.child.kill('SIGTERM');
    if (!(await closesWithin(run, STOP_TIMEOUT_MS))) {
      // Its worker then stops by itself
      run.child.kill('SIGKILL');
      if (!(await closesWithin(run, KILL_TIMEOUT_MS))) {
        throw new Error(`Still running, folder kept:\n${run.stderr}`);
      }
    }
    const folder = workFolder(run);
    if (!folder) return;
    // Read from the output, whatever the test has checked: only a folder of the tool may go
    const isOwn =
      path.dirname(folder) === workFolders && /^carta\.\w{6}$/.test(path.basename(folder));
    if (!isOwn || run.stderr.includes('Folder kept')) {
      throw new Error(`Folder not removed:\n${run.stderr}`);
    }
    fs.rmSync(folder, { recursive: true, force: true });
  }

  /** A run long enough to be interrupted, short enough to end by itself, once it has a database. */
  async function startLongRun(cwd: string): Promise<{ run: ToolRun; folder: string }> {
    const run = startTool(cwd, '--recipes', '10', '--bottles', '0', '--samples', '5000');
    const hasDatabase = () => fs.existsSync(path.join(workFolder(run), '0/performance.db'));
    await expect.poll(hasDatabase, { timeout: 20_000 }).toBe(true);
    const folder = workFolder(run);
    expect(path.dirname(folder)).toBe(workFolders);
    return { run, folder };
  }

  it('should report the same response at every step, then remove its files', async () => {
    const json = path.join(outside, 'report.json');
    const sizes = ['--recipes', '1,10', '--bottles', '0,5', '--warmup', '0', '--samples', '1'];
    const run = startTool(root, ...sizes, '--json', json);

    expect(await run.closed, run.stderr).toEqual([0, null]);
    expect(run.stdout).toContain('| 10 | 0 (back) |');
    const { results } = JSON.parse(fs.readFileSync(json, 'utf8'));
    for (const { recipes, response, images, measures } of results) {
      expect(response.recipes).toBe(recipes);
      expect(images.photos).toBe(recipes);
      const [initial, more, back] = measures;
      // Only the bottles read change, and they come back to the first number
      expect(more.reads.Bottle.rows).toBe(initial.reads.Bottle.rows + 5);
      expect(more.reads).toEqual({ ...initial.reads, Bottle: more.reads.Bottle });
      expect(back.reads).toEqual(initial.reads);
    }
    // Ten recipes meet every reason to be unavailable
    expect(results[1].response.available).toBe(6);
    expect(fs.existsSync(workFolder(run))).toBe(false);
    expect(fs.readdirSync(outside)).toEqual(['report.json']);
  }, 60_000);

  it('should remove its files when interrupted', async () => {
    const { run, folder } = await startLongRun(path.join(root, 'backend'));
    run.child.kill('SIGINT');

    expect(await run.closed, run.stderr).toEqual([130, null]);
    expect(fs.existsSync(folder)).toBe(false);
    expect(fs.readdirSync(outside)).toEqual([]);
  }, 60_000);

  it('should stop its worker when killed, and leave only its folder', async () => {
    const { run, folder } = await startLongRun(root);
    run.child.kill('SIGKILL');

    expect(await run.closed, run.stderr).toEqual([null, 'SIGKILL']);
    expect(run.stderr).toContain('Launcher gone: the worker stops');
    // stderr can close a moment before the system reaps the worker
    const workerIsGone = () => expect(() => process.kill(workerPid(run), 0)).toThrow('ESRCH');
    await vi.waitFor(workerIsGone, { timeout: KILL_TIMEOUT_MS });
    // The only case where the folder is removed by hand: afterEach does it here
    expect(fs.existsSync(folder)).toBe(true);
  }, 60_000);
});
