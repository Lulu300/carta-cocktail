import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import type { z } from 'zod';
import { config } from '../config';
import { createPrismaClient } from '../lib/prisma';
import type { SourceType } from '../validation/cocktails';
import {
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedCategory,
  seedUnit,
  seedBottle,
  seedIngredient,
  seedCocktail,
  seedApiToken,
  seedFullCocktail,
  seedMenu,
  addCocktailToMenu,
  lineOfSource,
  recipeVersion,
} from '../test/helpers';
import type { CocktailIngredient } from '../generated/prisma/client';
import type { CocktailExportFile } from '../services/cocktail/cocktailExport';
import { MAX_IMAGE_BYTES } from '../services/cocktail/cocktailImage';
import {
  backfillImageVariants,
  derivedVariantNames,
  matchesStoredVariant,
} from '../services/cocktail/imageVariants';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import { referencedPhotos } from '../services/photoInventory';
import { gate } from '../test/gate';
import { jpegOfSize, testImage, uploadedFile, writeStoredPhoto } from '../test/images';
import { setupRestoreTests } from '../test/restore';
import { resetRateLimits } from '../middleware/rateLimit';
import { isSuiteUploadDir, removeSuiteUploadDir } from '../test/uploadDir';
import { foldSpelling, volumeFolds } from '../test/volume';
import { MAX_EXPORT_BATCH, SOURCE_TYPES } from '../validation/cocktails';
import { ImportPreviewResponse, type MissingExportSources } from '../validation/cocktailImport';

setupRestoreTests();

describe('GET /api/cocktails', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/cocktails');
    expect(res.status).toBe(401);
  });

  it('should return all cocktails', async () => {
    await seedCocktail({ name: 'Mojito' });
    await seedCocktail({ name: 'Daiquiri' });

    const res = await request.get('/api/cocktails').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    // Sorted by name
    expect(res.body[0].name).toBe('Daiquiri');
    expect(res.body[1].name).toBe('Mojito');
  });
});

describe('GET /api/cocktails/:id', () => {
  it('should return 404 for non-existent cocktail', async () => {
    const res = await request.get('/api/cocktails/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return cocktail with ingredients and instructions', async () => {
    const cocktail = await seedFullCocktail({ name: 'Test Cocktail' });

    const res = await request.get(`/api/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Test Cocktail');
    expect(res.body.ingredients).toHaveLength(1);
    expect(res.body.instructions).toHaveLength(1);
    expect(res.body.menus).toEqual([]);
  });

  it('lists the menus that show the cocktail, by name, hidden or not (U22)', async () => {
    const cocktail = await seedFullCocktail({ name: 'Last Word' });
    const evening = await seedMenu({ name: 'Evening menu', isPublic: true });
    const draft = await seedMenu({ name: 'Draft' });
    await addCocktailToMenu(evening.id, cocktail.id, { isHidden: true });
    await addCocktailToMenu(draft.id, cocktail.id);

    const res = await request.get(`/api/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.body.menus).toEqual([
      { id: draft.id, name: 'Draft', isPublic: false, isHidden: false },
      { id: evening.id, name: 'Evening menu', isPublic: true, isHidden: true },
    ]);
  });
});

describe('POST /api/cocktails', () => {
  it('should return 400 if name is missing', async () => {
    const res = await request.post('/api/cocktails').set(authHeader()).send({});
    expect(res.status).toBe(400);
  });

  it('should create a simple cocktail with no ingredients', async () => {
    const res = await request.post('/api/cocktails').set(authHeader()).send({ name: 'Simple' });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Simple');
    expect(res.body.ingredients).toHaveLength(0);
  });

  it('should create with BOTTLE source ingredient', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id });

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Bottle Cocktail',
        ingredients: [{ quantity: 4, unitId: unit.id, sourceType: 'BOTTLE', bottleId: bottle.id }],
      });
    expect(res.status).toBe(201);
    expect(res.body.ingredients[0].sourceType).toBe('BOTTLE');
    expect(res.body.ingredients[0].bottleId).toBe(bottle.id);
  });

  it('should create with CATEGORY source ingredient', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory();

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Category Cocktail',
        ingredients: [{ quantity: 4, unitId: unit.id, sourceType: 'CATEGORY', categoryId: cat.id }],
      });
    expect(res.status).toBe(201);
    expect(res.body.ingredients[0].sourceType).toBe('CATEGORY');
    expect(res.body.ingredients[0].categoryId).toBe(cat.id);
  });

  it('should create with INGREDIENT source', async () => {
    const unit = await seedUnit();
    const ing = await seedIngredient({ name: 'Lime Juice' });

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Ing Cocktail',
        ingredients: [
          { quantity: 1, unitId: unit.id, sourceType: 'INGREDIENT', ingredientId: ing.id },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.ingredients[0].sourceType).toBe('INGREDIENT');
  });

  it('should create with instructions', async () => {
    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Steps',
        instructions: [{ text: 'Muddle' }, { text: 'Shake' }, { text: 'Strain' }],
      });
    expect(res.status).toBe(201);
    expect(res.body.instructions).toHaveLength(3);
    expect(res.body.instructions[0].stepNumber).toBe(1);
    expect(res.body.instructions[2].stepNumber).toBe(3);
  });

  it('should return 400 for a BOTTLE line without bottleId', async () => {
    const unit = await seedUnit();

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Broken',
        ingredients: [{ quantity: 4, unitId: unit.id, sourceType: 'BOTTLE' }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({
      path: 'body.ingredients.0.bottleId',
      code: 'custom',
    });
    expect(await prisma.cocktail.count()).toBe(0);
  });

  it('should return 400 for an unknown sourceType', async () => {
    const unit = await seedUnit();

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Broken',
        ingredients: [{ quantity: 4, unitId: unit.id, sourceType: 'GARNISH' }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.ingredients.0.sourceType');
  });

  it('should return 400 for a line with a quantity of 0', async () => {
    const unit = await seedUnit();
    const bottle = await seedBottle();

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Broken',
        ingredients: [{ quantity: 0, unitId: unit.id, sourceType: 'BOTTLE', bottleId: bottle.id }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({
      path: 'body.ingredients.0.quantity',
      code: 'too_small',
    });
    expect(await prisma.cocktail.count()).toBe(0);
  });

  it('should return 400 for an instruction with an empty text', async () => {
    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({ name: 'Steps', instructions: [{ text: '' }] });
    expect(res.status).toBe(400);
    expect(await prisma.cocktail.count()).toBe(0);
  });

  it('should accept instructions sent as plain strings', async () => {
    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({ name: 'Steps', instructions: ['Muddle', { text: 'Shake' }] });
    expect(res.status).toBe(201);
    expect(res.body.instructions.map((i: { text: string }) => i.text)).toEqual(['Muddle', 'Shake']);
  });

  it('should handle tags as array', async () => {
    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({ name: 'Tagged', tags: ['classic', 'fruity'] });
    expect(res.status).toBe(201);
    expect(res.body.tags).toBe('classic,fruity');
  });

  it('should return 400 unknownReference with the line and the field for a unit that does not exist', async () => {
    const lime = await seedIngredient({ name: 'Lime' });

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Broken',
        ingredients: [
          { quantity: 1, unitId: 99999, sourceType: 'INGREDIENT', ingredientId: lime.id },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/does not exist/);
    expect(res.body.details).toEqual([{ line: 0, field: 'unitId', id: 99999 }]);
    expect(await prisma.cocktail.count()).toBe(0);
  });

  // Each case builds the source of the second line from an existing category id
  it.each([
    ['bottleId', () => ({ sourceType: 'BOTTLE', bottleId: 99999 })],
    ['categoryId', () => ({ sourceType: 'CATEGORY', categoryId: 99999 })],
    ['ingredientId', () => ({ sourceType: 'INGREDIENT', ingredientId: 99999 })],
    [
      'preferredBottleIds',
      (categoryId: number) => ({ sourceType: 'CATEGORY', categoryId, preferredBottleIds: [99999] }),
    ],
  ])('should return 400 unknownReference for a %s that does not exist', async (field, sourceOf) => {
    const unit = await seedUnit();
    const category = await seedCategory();

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Broken',
        ingredients: [
          { quantity: 1, unitId: unit.id, sourceType: 'CATEGORY', categoryId: category.id },
          { quantity: 1, unitId: unit.id, ...sourceOf(category.id) },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ line: 1, field, id: 99999 }]);
    expect(await prisma.cocktail.count()).toBe(0);
  });
});

describe('PUT /api/cocktails/:id', () => {
  it('should update cocktail name', async () => {
    const cocktail = await seedCocktail({ name: 'Old' });
    const res = await request
      .put(`/api/cocktails/${cocktail.id}`)
      .set(authHeader())
      .send({ name: 'New' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('New');
  });

  it('should replace all ingredients when provided', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id });

    const createRes = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Replace Test',
        ingredients: [{ quantity: 2, unitId: unit.id, sourceType: 'BOTTLE', bottleId: bottle.id }],
      });

    const res = await request
      .put(`/api/cocktails/${createRes.body.id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(createRes.body.id),
        ingredients: [{ quantity: 3, unitId: unit.id, sourceType: 'CATEGORY', categoryId: cat.id }],
      });
    expect(res.status).toBe(200);
    expect(res.body.ingredients).toHaveLength(1);
    expect(res.body.ingredients[0].sourceType).toBe('CATEGORY');
  });

  // Full recipe: a BOTTLE ingredient, a CATEGORY ingredient with a preferred bottle,
  // two instructions and two tags.
  async function createFullCocktail() {
    const unit = await seedUnit();
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id });
    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Full Recipe',
        tags: ['rhum', 'frais'],
        ingredients: [
          { quantity: 4, unitId: unit.id, sourceType: 'BOTTLE', bottleId: bottle.id },
          {
            quantity: 2,
            unitId: unit.id,
            sourceType: 'CATEGORY',
            categoryId: cat.id,
            preferredBottleIds: [bottle.id],
          },
        ],
        instructions: [{ text: 'Shake' }, { text: 'Strain' }],
      });
    expect(res.status).toBe(201);
    return { id: res.body.id as number, unit };
  }

  /** The fields of a GET /api/cocktails/:id body that expectRecipeIntact reads. */
  interface RecipeBody {
    ingredients: { sourceType: string; preferredBottles: unknown[] }[];
    instructions: { text: string }[];
  }

  function expectRecipeIntact(body: RecipeBody) {
    expect(body.ingredients).toHaveLength(2);
    expect(body.ingredients[0].sourceType).toBe('BOTTLE');
    expect(body.ingredients[1].preferredBottles).toHaveLength(1);
    expect(body.instructions.map((i) => i.text)).toEqual(['Shake', 'Strain']);
  }

  it('should keep ingredients, instructions, tags and preferred bottles on a partial update', async () => {
    const { id } = await createFullCocktail();

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({ isAvailable: false });

    expect(res.status).toBe(200);
    expect(res.body.isAvailable).toBe(false);
    expect(res.body.tags).toBe('rhum,frais');
    expectRecipeIntact(res.body);
  });

  it('should keep tags when only the name is updated', async () => {
    const { id } = await createFullCocktail();

    const res = await request.put(`/api/cocktails/${id}`).set(authHeader()).send({ name: 'X' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('X');
    expect(res.body.tags).toBe('rhum,frais');
  });

  it('should clear tags when an empty array is sent', async () => {
    const { id } = await createFullCocktail();

    const res = await request.put(`/api/cocktails/${id}`).set(authHeader()).send({ tags: [] });

    expect(res.status).toBe(200);
    expect(res.body.tags).toBe('');
  });

  it('should clear tags when null is sent', async () => {
    const { id } = await createFullCocktail();

    const res = await request.put(`/api/cocktails/${id}`).set(authHeader()).send({ tags: null });

    expect(res.status).toBe(200);
    expect(res.body.tags).toBe('');
  });

  it('should clear ingredients but keep instructions when ingredients is an empty array', async () => {
    const { id } = await createFullCocktail();

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({ recipeVersion: await recipeVersion(id), ingredients: [] });

    expect(res.status).toBe(200);
    expect(res.body.ingredients).toHaveLength(0);
    expect(res.body.instructions).toHaveLength(2);
    expect(await prisma.cocktailPreferredBottle.count()).toBe(0);
  });

  it('should return 400 and leave the recipe untouched when a unit does not exist', async () => {
    const { id } = await createFullCocktail();
    const lime = await seedIngredient({ name: 'Lime' });

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(id),
        name: 'Should Not Be Saved',
        ingredients: [
          { quantity: 1, unitId: 99999, sourceType: 'INGREDIENT', ingredientId: lime.id },
        ],
        instructions: [{ text: 'Replaced' }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ line: 0, field: 'unitId', id: 99999 }]);

    const after = await request.get(`/api/cocktails/${id}`).set(authHeader());
    expect(after.body.name).toBe('Full Recipe');
    expectRecipeIntact(after.body);
  });

  it('should return 400 and leave the recipe untouched when a preferred bottle does not exist', async () => {
    const { id, unit } = await createFullCocktail();
    const cat = await seedCategory({ name: 'Other' });

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(id),
        ingredients: [
          {
            quantity: 1,
            unitId: unit.id,
            sourceType: 'CATEGORY',
            categoryId: cat.id,
            preferredBottleIds: [99999],
          },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ line: 0, field: 'preferredBottleIds', id: 99999 }]);

    const after = await request.get(`/api/cocktails/${id}`).set(authHeader());
    expectRecipeIntact(after.body);
  });

  it('should return 404 for a non-existent cocktail', async () => {
    const res = await request.put('/api/cocktails/99999').set(authHeader()).send({ name: 'X' });
    expect(res.status).toBe(404);
  });

  it('should return 404 for a non-existent cocktail even when a line names a missing unit', async () => {
    const lime = await seedIngredient({ name: 'Lime' });

    const res = await request
      .put('/api/cocktails/99999')
      .set(authHeader())
      .send({
        ingredients: [
          { quantity: 1, unitId: 99999, sourceType: 'INGREDIENT', ingredientId: lime.id },
        ],
      });
    expect(res.status).toBe(404);
  });

  it('should return 400 and leave the recipe untouched for a BOTTLE line without bottleId', async () => {
    const { id, unit } = await createFullCocktail();

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(id),
        ingredients: [{ quantity: 1, unitId: unit.id, sourceType: 'BOTTLE', bottleId: null }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({
      path: 'body.ingredients.0.bottleId',
      code: 'custom',
    });

    const after = await request.get(`/api/cocktails/${id}`).set(authHeader());
    expectRecipeIntact(after.body);
  });

  it('should return 400 for an instruction with an empty text', async () => {
    const { id } = await createFullCocktail();

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({ recipeVersion: await recipeVersion(id), instructions: [{ text: '' }] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.instructions.0');

    const after = await request.get(`/api/cocktails/${id}`).set(authHeader());
    expectRecipeIntact(after.body);
  });

  it('should return 400 and leave the recipe untouched for a non-string instruction', async () => {
    const { id } = await createFullCocktail();

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({ recipeVersion: await recipeVersion(id), instructions: [{ text: 42 }] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.instructions.0');

    const after = await request.get(`/api/cocktails/${id}`).set(authHeader());
    expectRecipeIntact(after.body);
  });
});

// Recipes stored before v1.9.0 can hold lines whose source was deleted (key set to NULL
// until v1.7.0) or with a quantity of 0 (a cleared field). The form sends them back as they are.
describe('PUT /api/cocktails/:id - recipe defects already stored', () => {
  type StoredLine = {
    sourceType: SourceType;
    quantity: number;
    bottleId?: number;
    categoryId?: number;
    ingredientId?: number;
  };

  async function seedLegacyCocktail(line: StoredLine) {
    const unit = await seedUnit();
    const cocktail = await prisma.cocktail.create({
      data: {
        name: 'Legacy',
        ingredients: { create: [{ ...line, unitId: unit.id, position: 0 }] },
      },
    });
    return { id: cocktail.id, unitId: unit.id };
  }

  // The recipe lines as CocktailFormPage loads them and sends them back on save
  async function formLines(id: number) {
    const res = await request.get(`/api/cocktails/${id}`).set(authHeader());
    const lines: CocktailIngredient[] = res.body.ingredients;
    return lines.map((ing) => ({
      sourceType: ing.sourceType,
      bottleId: ing.sourceType === 'BOTTLE' ? ing.bottleId : null,
      categoryId: ing.sourceType === 'CATEGORY' ? ing.categoryId : null,
      ingredientId: ing.sourceType === 'INGREDIENT' ? ing.ingredientId : null,
      quantity: ing.quantity,
      unitId: ing.unitId,
      preferredBottleIds: ing.sourceType === 'CATEGORY' ? [] : undefined,
    }));
  }

  async function storedLines(id: number) {
    return prisma.cocktailIngredient.findMany({
      where: { cocktailId: id },
      orderBy: { position: 'asc' },
    });
  }

  it.each(SOURCE_TYPES)(
    'should rename a cocktail whose %s line lost its source and keep the line',
    async (sourceType) => {
      const { id } = await seedLegacyCocktail({ sourceType, quantity: 2 });

      const ingredients = await formLines(id);
      const res = await request
        .put(`/api/cocktails/${id}`)
        .set(authHeader())
        .send({ recipeVersion: await recipeVersion(id), name: 'Renamed', ingredients });
      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Renamed');
      expect(await storedLines(id)).toMatchObject([
        { sourceType, bottleId: null, categoryId: null, ingredientId: null, quantity: 2 },
      ]);
    },
  );

  it('should rename a cocktail with a quantity-0 line and keep the line', async () => {
    const bottle = await seedBottle();
    const { id } = await seedLegacyCocktail({
      sourceType: 'BOTTLE',
      bottleId: bottle.id,
      quantity: 0,
    });

    const ingredients = await formLines(id);
    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({ recipeVersion: await recipeVersion(id), name: 'Renamed', ingredients });
    expect(res.status).toBe(200);
    expect(await storedLines(id)).toMatchObject([{ bottleId: bottle.id, quantity: 0 }]);
  });

  it('should return 400 and keep the recipe when a new line lost its source', async () => {
    const { id, unitId } = await seedLegacyCocktail({ sourceType: 'BOTTLE', quantity: 2 });
    const newLine = { sourceType: 'BOTTLE', bottleId: null, quantity: 1, unitId };

    const ingredients = [...(await formLines(id)), newLine];
    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({ recipeVersion: await recipeVersion(id), ingredients });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      {
        path: 'body.ingredients.1.bottleId',
        code: 'custom',
        message: 'Required when sourceType is BOTTLE',
      },
    ]);
    expect(await storedLines(id)).toHaveLength(1);
  });

  it('should return 400 and keep the recipe when a new line has a quantity of 0', async () => {
    const bottle = await seedBottle();
    const { id, unitId } = await seedLegacyCocktail({
      sourceType: 'BOTTLE',
      bottleId: bottle.id,
      quantity: 0,
    });
    const newLine = { sourceType: 'BOTTLE', bottleId: bottle.id, quantity: 0, unitId };

    const ingredients = [...(await formLines(id)), newLine];
    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({ recipeVersion: await recipeVersion(id), ingredients });
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveLength(1);
    expect(res.body.details[0]).toMatchObject({
      path: 'body.ingredients.1.quantity',
      code: 'too_small',
    });
    expect(await storedLines(id)).toHaveLength(1);
  });

  it('should return 400 for a line without source on a cocktail that has no stored defect', async () => {
    const bottle = await seedBottle();
    const { id, unitId } = await seedLegacyCocktail({
      sourceType: 'BOTTLE',
      bottleId: bottle.id,
      quantity: 2,
    });

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(id),
        ingredients: [{ sourceType: 'INGREDIENT', ingredientId: null, quantity: 1, unitId }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({
      path: 'body.ingredients.0.ingredientId',
      code: 'custom',
    });
    expect(await storedLines(id)).toMatchObject([{ bottleId: bottle.id }]);
  });

  it('should return 400 for a quantity of 0 on a cocktail that has no stored defect', async () => {
    const bottle = await seedBottle();
    const { id, unitId } = await seedLegacyCocktail({
      sourceType: 'BOTTLE',
      bottleId: bottle.id,
      quantity: 2,
    });

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(id),
        ingredients: [{ sourceType: 'BOTTLE', bottleId: bottle.id, quantity: 0, unitId }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({
      path: 'body.ingredients.0.quantity',
      code: 'too_small',
    });
    expect(await storedLines(id)).toMatchObject([{ quantity: 2 }]);
  });

  it('should still return 400 for a negative quantity on a cocktail with a quantity-0 line', async () => {
    const bottle = await seedBottle();
    const { id, unitId } = await seedLegacyCocktail({
      sourceType: 'BOTTLE',
      bottleId: bottle.id,
      quantity: 0,
    });

    const res = await request
      .put(`/api/cocktails/${id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(id),
        ingredients: [{ sourceType: 'BOTTLE', bottleId: bottle.id, quantity: -1, unitId }],
      });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.ingredients.0.quantity');
  });
});

describe('DELETE /api/cocktails/:id', () => {
  it('should delete a cocktail', async () => {
    const cocktail = await seedCocktail();
    const res = await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.impact).toEqual({ cocktails: [], bottles: [], menus: [] });
    const check = await prisma.cocktail.findUnique({ where: { id: cocktail.id } });
    expect(check).toBeNull();
  });

  it('should name the menus it removes the cocktail from, published ones included', async () => {
    const cocktail = await seedCocktail({ name: 'Negroni' });
    const winter = await seedMenu({ name: 'Winter menu', isPublic: true });
    const terrace = await seedMenu({ name: 'Terrace' });
    await addCocktailToMenu(winter.id, cocktail.id);
    await addCocktailToMenu(terrace.id, cocktail.id);

    const res = await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ deleted: true, message: 'Cocktail deleted successfully' });
    expect(res.body.impact.menus).toEqual([
      { id: terrace.id, name: 'Terrace', isPublic: false },
      { id: winter.id, name: 'Winter menu', isPublic: true },
    ]);
    expect(await prisma.menuCocktail.count()).toBe(0);
  });

  it('should return 404 for an unknown cocktail', async () => {
    const res = await request.delete('/api/cocktails/99999').set(authHeader());
    expect(res.status).toBe(404);
  });
});

describe('GET /api/cocktails/:id/deletion-impact', () => {
  it('should list the menus of the cocktail and delete nothing', async () => {
    const cocktail = await seedCocktail({ name: 'Negroni' });
    const menu = await seedMenu({ name: 'Winter menu', isPublic: true });
    await addCocktailToMenu(menu.id, cocktail.id);

    const res = await request
      .get(`/api/cocktails/${cocktail.id}/deletion-impact`)
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      cocktails: [],
      bottles: [],
      menus: [{ id: menu.id, name: 'Winter menu', isPublic: true }],
    });
    expect(await prisma.cocktail.count()).toBe(1);
    expect(await prisma.menuCocktail.count()).toBe(1);
  });

  it('should return 404 for an unknown cocktail', async () => {
    const res = await request.get('/api/cocktails/99999/deletion-impact').set(authHeader());
    expect(res.status).toBe(404);
  });
});

describe('GET /api/cocktails/:id/export', () => {
  it('should return 404 for non-existent cocktail', async () => {
    const res = await request.get('/api/cocktails/9999/export').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return export payload with version=1', async () => {
    const cocktail = await seedCocktail({ name: 'Export Test' });
    const res = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(1);
    expect(res.body.cocktail.name).toBe('Export Test');
    expect(res.headers['content-disposition']).toContain('cocktail-export-test.json');
  });
});

describe('POST /api/cocktails/export', () => {
  function exportBatch(body: unknown) {
    return request
      .post('/api/cocktails/export')
      .set(authHeader())
      .send(body as object);
  }

  /** The single export of a cocktail, as the batch must repeat it. */
  async function singleExport(id: number) {
    const res = await request.get(`/api/cocktails/${id}/export`).set(authHeader());
    const filename = /filename="?([^";]+)"?/.exec(res.headers['content-disposition'])?.[1];
    return { filename, data: res.body };
  }

  /** `exportedAt` is the time of each request: the rest of the file must match. */
  function withoutExportTime(file: { filename?: string; data: Record<string, unknown> }) {
    return { ...file, data: { ...file.data, exportedAt: undefined } };
  }

  it('should return 401 without auth', async () => {
    const res = await request.post('/api/cocktails/export').send({ ids: [1] });
    expect(res.status).toBe(401);
  });

  it('should return the files of the single export, in the order of the ids', async () => {
    const rum = await seedCategory({ name: 'Rum', type: 'SPIRIT' });
    const havana = await seedBottle({ name: 'Havana 3 Ans', categoryId: rum.id });
    const daiquiri = await seedFullCocktail({
      name: 'Daiquiri',
      tags: 'classic,sour',
      ingredients: [
        { sourceType: 'CATEGORY', categoryId: rum.id, preferredBottleIds: [havana.id] },
      ],
    });
    const mojito = await seedFullCocktail({ name: 'Mojito' });
    const pinaColada = await seedCocktail({ name: 'Piña Colada' });
    const ids = [pinaColada.id, daiquiri.id, mojito.id];

    const res = await exportBatch({ ids });

    expect(res.status).toBe(200);
    const expected = await Promise.all(ids.map(singleExport));
    expect(res.body.map(withoutExportTime)).toEqual(expected.map(withoutExportTime));
    expect(res.body[0].filename).toBe('cocktail-pina-colada.json');
    // Private fields included, as in the admin's single export
    const daiquiriLines: CocktailExportFile['payload']['cocktail']['ingredients'] =
      res.body[1].data.cocktail.ingredients;
    expect(lineOfSource(daiquiriLines, 'CATEGORY').preferredBottles).toEqual([
      { name: 'Havana 3 Ans', categoryName: 'Rum' },
    ]);
  });

  it('should give cocktails with the same name the same file name, as the single export does', async () => {
    const first = await seedCocktail({ name: 'Mojito' });
    const second = await seedCocktail({ name: 'Mojito' });

    const res = await exportBatch({ ids: [first.id, second.id] });

    expect(res.status).toBe(200);
    expect(res.body.map((file: { filename: string }) => file.filename)).toEqual([
      'cocktail-mojito.json',
      'cocktail-mojito.json',
    ]);
  });

  it('should return 404 when one of the cocktails does not exist', async () => {
    const mojito = await seedCocktail({ name: 'Mojito' });

    const res = await exportBatch({ ids: [mojito.id, 9999] });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Resource not found');
  });

  it(`should accept ${MAX_EXPORT_BATCH} ids and refuse one more`, async () => {
    const unknownIds = Array.from({ length: MAX_EXPORT_BATCH + 1 }, (_, index) => 10_000 + index);

    expect((await exportBatch({ ids: unknownIds.slice(0, MAX_EXPORT_BATCH) })).status).toBe(404);
    const tooMany = await exportBatch({ ids: unknownIds });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.details[0].path).toBe('body.ids');
  });

  it.each([
    ['no ids', {}],
    ['an empty list', { ids: [] }],
    ['an id that is not a positive integer', { ids: [1, 0] }],
    ['an id sent as a string', { ids: ['1'] }],
    ['ids that are not a list', { ids: 1 }],
  ])('should return 400 for %s', async (_case, body) => {
    const res = await exportBatch(body);
    expect(res.status).toBe(400);
  });
});

// The source of a line could be deleted before v1.8.0: its key was set to NULL
describe('exports of a recipe with a line whose source was deleted (C-73)', () => {
  /** Private notes, a preferred bottle and translations around one CATEGORY line without source. */
  async function seedOrphanRecipe() {
    const unit = await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 10 });
    const rum = await seedCategory({ name: 'Rum', nameTranslations: '{"fr":"Rhum","en":"Rum"}' });
    const havana = await seedBottle({ name: 'Havana 3 Ans', categoryId: rum.id });
    const lime = await seedIngredient({ name: 'Lime', icon: '🍋' });
    const cocktail = await seedFullCocktail({
      name: 'Daiquiri',
      tags: 'classic,sour',
      unitId: unit.id,
      ingredients: [
        { sourceType: 'BOTTLE', bottleId: havana.id, quantity: 1.5 },
        { sourceType: 'CATEGORY', quantity: 4 },
        { sourceType: 'INGREDIENT', ingredientId: lime.id, quantity: 2 },
      ],
      instructions: ['Shake', 'Strain'],
    });
    await prisma.cocktail.update({
      where: { id: cocktail.id },
      data: { description: 'Sour and fresh', notes: 'Use the good rum' },
    });
    return { cocktail, unit, rum, havana, lime };
  }

  const exportOne = (id: number, language = 'en') =>
    request.get(`/api/cocktails/${id}/export`).set(authHeader()).set('Accept-Language', language);

  it.each(SOURCE_TYPES)('should refuse the export and name the %s line', async (sourceType) => {
    const bottle = await seedBottle();
    const unit = await seedUnit({ abbreviation: 'dash' });
    const cocktail = await seedFullCocktail({
      name: 'Legacy',
      unitId: unit.id,
      ingredients: [
        { sourceType: 'BOTTLE', bottleId: bottle.id },
        { sourceType, quantity: 0.5 },
      ],
    });

    const res = await exportOne(cocktail.id);

    expect(res.status).toBe(409);
    expect(res.headers['content-disposition']).toBeUndefined();
    const details: MissingExportSources = {
      cocktails: [
        {
          id: cocktail.id,
          name: 'Legacy',
          lines: [{ line: 1, sourceType, quantity: 0.5, unitAbbreviation: 'dash' }],
        },
      ],
    };
    expect(res.body.details).toEqual(details);
  });

  it('should say how to repair the recipe, in the language of the request', async () => {
    const { cocktail } = await seedOrphanRecipe();

    expect((await exportOne(cocktail.id)).body.error).toMatch(/choose a source for these lines/);
    expect((await exportOne(cocktail.id, 'fr')).body.error).toMatch(
      /choisissez une source pour ces lignes/,
    );
  });

  it('should refuse a line of an unknown source type', async () => {
    const { cocktail } = await seedOrphanRecipe();
    await prisma.cocktailIngredient.updateMany({
      where: { cocktailId: cocktail.id, position: 1 },
      data: { sourceType: 'GARNISH' },
    });

    const res = await exportOne(cocktail.id);

    expect(res.status).toBe(409);
    expect(res.body.details.cocktails[0].lines).toMatchObject([{ line: 1, sourceType: 'GARNISH' }]);
  });

  // The recipe form makes the admin choose one of these two: the API takes no unknown type back
  it.each(['corrected', 'removed'])(
    'should export a recipe once its line of an unknown source type is %s',
    async (repair) => {
      const { cocktail, unit, rum, lime } = await seedOrphanRecipe();
      await prisma.cocktailIngredient.updateMany({
        where: { cocktailId: cocktail.id, position: 1 },
        data: { sourceType: 'GARNISH' },
      });
      const url = `/api/cocktails/${cocktail.id}`;
      const availability = async () =>
        (await request.get(`/api/availability/cocktails/${cocktail.id}`).set(authHeader())).body;
      const before = await availability();
      const save = async (lines: object[]) =>
        request
          .put(url)
          .set(authHeader())
          .send({
            recipeVersion: await recipeVersion(cocktail.id),
            ingredients: lines.map((line) => ({ ...line, unitId: unit.id })),
          });
      const limeLine = { sourceType: 'INGREDIENT', ingredientId: lime.id, quantity: 2 };

      expect((await save([limeLine, { sourceType: 'GARNISH', quantity: 4 }])).status).toBe(400);
      expect((await exportOne(cocktail.id)).status).toBe(409);
      // Neither refusal changed the recipe nor what guests can order
      expect(await availability()).toEqual(before);

      const corrected = { sourceType: 'CATEGORY', categoryId: rum.id, quantity: 4 };
      const saved = await save(repair === 'corrected' ? [corrected, limeLine] : [limeLine]);
      expect(saved.status).toBe(200);
      expect(saved.body.notes).toBe('Use the good rum');

      const exported = await exportOne(cocktail.id);
      expect(exported.status).toBe(200);
      const preview = await request
        .post('/api/cocktails/import/preview')
        .set(authHeader())
        .send(exported.body);
      expect(preview.status).toBe(200);
    },
  );

  it('should name every recipe to repair in a batch, in the order of the ids', async () => {
    const { cocktail, havana } = await seedOrphanRecipe();
    const valid = await seedFullCocktail({
      ingredients: [{ sourceType: 'BOTTLE', bottleId: havana.id }],
    });
    const other = await seedFullCocktail({
      name: 'Mojito',
      ingredients: [{ sourceType: 'INGREDIENT' }, { sourceType: 'BOTTLE' }],
    });
    const exportBatch = (ids: number[]) =>
      request.post('/api/cocktails/export').set(authHeader()).send({ ids });

    const res = await exportBatch([other.id, valid.id, cocktail.id]);

    expect(res.status).toBe(409);
    expect(res.body.details.cocktails).toMatchObject([
      { id: other.id, name: 'Mojito', lines: [{ line: 0 }, { line: 1 }] },
      { id: cocktail.id, name: 'Daiquiri', lines: [{ line: 1 }] },
    ]);
    // Without them, the others are exported
    expect((await exportBatch([valid.id])).status).toBe(200);
  });

  it('should read a repaired recipe back without any change', async () => {
    const { cocktail, unit, rum, havana, lime } = await seedOrphanRecipe();
    expect((await exportOne(cocktail.id)).status).toBe(409);

    // The admin picks the category again in the recipe form, which sends every line
    const line = { unitId: unit.id, bottleId: null, categoryId: null, ingredientId: null };
    const repaired = await request
      .put(`/api/cocktails/${cocktail.id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(cocktail.id),
        ingredients: [
          { ...line, sourceType: 'BOTTLE', bottleId: havana.id, quantity: 1.5 },
          {
            ...line,
            sourceType: 'CATEGORY',
            categoryId: rum.id,
            quantity: 4,
            preferredBottleIds: [havana.id],
          },
          { ...line, sourceType: 'INGREDIENT', ingredientId: lime.id, quantity: 2 },
        ],
      });
    expect(repaired.status).toBe(200);

    const exported = await exportOne(cocktail.id);
    expect(exported.status).toBe(200);
    expect(exported.body).toMatchObject({
      version: 1,
      cocktail: {
        notes: 'Use the good rum',
        ingredients: [
          { sourceName: 'Havana 3 Ans' },
          { sourceName: 'Rum', preferredBottles: [{ name: 'Havana 3 Ans', categoryName: 'Rum' }] },
          { sourceName: 'Lime' },
        ],
      },
    });

    const previewed = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send(exported.body);
    expect(previewed.status).toBe(200);
    const preview = ImportPreviewResponse.parse(previewed.body);
    // Every reference finds its row, as the wizard confirms it without any choice to make
    const matches = <Ref>(
      refs: { ref: Ref; existingMatch: { id: number } | null }[],
      keyOf: (ref: Ref) => string,
    ) =>
      Object.fromEntries(
        refs.map(({ ref, existingMatch }) => [
          keyOf(ref),
          { action: 'use_existing', existingId: existingMatch!.id },
        ]),
      );
    const imported = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: exported.body,
        resolutions: {
          units: matches(preview.units, (ref) => ref.abbreviation),
          categories: matches(preview.categories, (ref) => ref.name),
          bottleOccurrences: Object.fromEntries(
            preview.bottles.map(({ ref }) => [
              ref.key,
              { action: 'use_existing', existingId: havana.id, explicit: true },
            ]),
          ),
          ingredients: matches(preview.ingredients, (ref) => ref.name),
        },
      });
    expect(imported.status).toBe(201);
    expect(imported.body.id).not.toBe(cocktail.id);

    const readBack = await exportOne(imported.body.id);
    expect(readBack.body.cocktail).toEqual(exported.body.cocktail);
  });
});

describe('POST /api/cocktails/import/preview', () => {
  it('should return 400 for invalid version', async () => {
    const res = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send({ version: 2, cocktail: { name: 'Test' } });
    expect(res.status).toBe(400);
  });

  it('should return 400 for missing cocktail name', async () => {
    const res = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send({ version: 1, cocktail: {} });
    expect(res.status).toBe(400);
  });

  it('should detect if cocktail name already exists', async () => {
    await seedCocktail({ name: 'Existing' });
    const res = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send({ version: 1, cocktail: { name: 'Existing', ingredients: [], instructions: [] } });
    expect(res.status).toBe(200);
    expect(res.body.cocktail.alreadyExists).toBe(true);
  });

  it('should identify matched and missing entities', async () => {
    await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });

    const res = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send({
        version: 1,
        cocktail: {
          name: 'New Import',
          ingredients: [
            {
              sourceType: 'CATEGORY',
              sourceName: 'Rum',
              sourceDetail: { type: 'SPIRIT' },
              quantity: 4,
              unit: { name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 },
              position: 0,
              preferredBottles: [],
            },
          ],
          instructions: [],
        },
      });
    expect(res.status).toBe(200);
    expect(res.body.cocktail.alreadyExists).toBe(false);
    // cl should be matched, Rum category should be missing
    expect(res.body.units[0].status).toBe('matched');
    expect(res.body.categories[0].status).toBe('missing');
  });
});

function confirmRecipe(recipe: object, resolutions: object, language = 'en') {
  return request
    .post('/api/cocktails/import/confirm')
    .set(authHeader())
    .set('Accept-Language', language)
    .send({ recipe, resolutions });
}

describe('recipe import with ingredient choices', () => {
  const file = (quantities: number[]) => ({
    version: 1,
    cocktail: {
      name: 'Old file',
      ingredients: quantities.map((quantity, index) => ({
        sourceType: 'INGREDIENT',
        sourceName: `Ingredient ${index}`,
        quantity,
        unit: { abbreviation: 'cl' },
      })),
      instructions: [],
    },
  });

  const resolutionsFor = (unitId: number, count: number) => ({
    units: { cl: { action: 'use_existing', existingId: unitId } },
    ingredients: Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `ingredient ${index}`,
        { action: 'create', data: {} },
      ]),
    ),
  });

  describe.each(['fr', 'en'])('validation details in %s', (language) => {
    it.each([
      [19, 19],
      [20, 20],
      [21, 20],
    ])('for %i issues, reports the first %i in order without writing', async (count, reported) => {
      const unit = await seedUnit();
      const ingredient = await seedIngredient({ name: 'Lime' });
      const cocktail = await seedCocktail();
      const recipe = file(Array(count).fill(1));
      recipe.cocktail.name = '';
      // The first ingredient can be created. Each remaining choice adds one issue.
      const { units, ingredients } = resolutionsFor(unit.id, 1);
      const keys = Array.from({ length: count - 1 }, (_, index) => `ingredient ${index + 1}`);
      const invalid = Object.fromEntries(
        keys.map((key) => [key, { action: 'use_existing', existingId: 0 }]),
      );
      const paths = [
        'body.recipe.cocktail.name',
        ...keys.map((key) => `body.resolutions.ingredients.${key}.existingId`),
      ];

      const res = await confirmRecipe(
        recipe,
        { units, ingredients: { ...ingredients, ...invalid } },
        language,
      );
      expect(res.status).toBe(400);
      expect(await prisma.cocktail.findMany()).toEqual([cocktail]);
      expect(await prisma.ingredient.findMany()).toEqual([ingredient]);
      expect(await prisma.unit.findMany()).toEqual([unit]);
      expect(res.body.error).toBe(language === 'fr' ? 'Erreur de validation' : 'Validation error');
      expect(res.body.details).toEqual(
        paths
          .slice(0, reported)
          .map((path) => ({ path, code: 'too_small', message: expect.any(String) })),
      );
    });
  });

  it('still rejects an invalid ingredient choice after 20 valid ones', async () => {
    const unit = await seedUnit();
    const { units, ingredients } = resolutionsFor(unit.id, 20);
    const refused = await confirmRecipe(file(Array(21).fill(1)), {
      units,
      ingredients: { ...ingredients, 'ingredient 20': { action: 'use_existing', existingId: 0 } },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.details).toMatchObject([
      { path: 'body.resolutions.ingredients.ingredient 20.existingId', code: 'too_small' },
    ]);
    expect(await prisma.cocktail.count()).toBe(0);
    expect(await prisma.ingredient.count()).toBe(0);
  });

  it('keeps all 21 negative quantity errors and applies every choice once corrected', async () => {
    const unit = await seedUnit();
    const quantities = Array.from({ length: 21 }, (_, index) => index + 1);
    const resolutions = resolutionsFor(unit.id, quantities.length);
    const refused = await confirmRecipe(file(quantities.map((quantity) => -quantity)), resolutions);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe(
      'The recipe cannot be imported: correct the negative quantities first.',
    );
    expect(refused.body.details).toMatchObject(
      quantities.map((_, index) => ({
        path: `body.recipe.cocktail.ingredients.${index}.quantity`,
        code: 'too_small',
      })),
    );
    expect(await prisma.cocktail.count()).toBe(0);
    expect(await prisma.ingredient.count()).toBe(0);

    const imported = await confirmRecipe(file(quantities), resolutions);
    expect(imported.status).toBe(201);
    const lines = await prisma.cocktailIngredient.findMany({
      orderBy: { position: 'asc' },
      include: { ingredient: true },
    });
    expect(lines).toMatchObject(
      quantities.map((quantity, index) => ({
        quantity,
        unitId: unit.id,
        ingredient: { name: `Ingredient ${index}` },
      })),
    );
  });

  it('should name the row, then import and edit the corrected recipe', async () => {
    const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
    const resolutions = resolutionsFor(unit.id, 2);

    const preview = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send(file([0, -1]));
    expect(preview.status).toBe(200);
    expect(ImportPreviewResponse.parse(preview.body).negativeQuantities).toEqual([
      { line: 1, sourceName: 'Ingredient 1', quantity: -1, unitAbbreviation: 'cl' },
    ]);

    const refused = await confirmRecipe(file([0, -1]), resolutions, 'fr');
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe(
      'La recette ne peut pas être importée : corrigez d’abord les quantités négatives.',
    );
    expect(refused.body.details).toMatchObject([
      { path: 'body.recipe.cocktail.ingredients.1.quantity', code: 'too_small' },
    ]);
    expect(await prisma.cocktail.count()).toBe(0);
    expect(await prisma.ingredient.count()).toBe(0);

    const imported = await confirmRecipe(file([0, 0.5]), resolutions, 'fr');
    expect(imported.status).toBe(201);
    const lines = await prisma.cocktailIngredient.findMany({ orderBy: { position: 'asc' } });
    expect(lines.map((line) => line.quantity)).toEqual([0, 0.5]);

    const edited = await request
      .put(`/api/cocktails/${imported.body.id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(imported.body.id),
        name: 'Edited',
        ingredients: lines.map(({ sourceType, ingredientId, unitId, quantity }) => ({
          sourceType,
          ingredientId,
          unitId,
          quantity,
        })),
      });
    expect(edited.status).toBe(200);
    const stored = await prisma.cocktailIngredient.findMany({ orderBy: { position: 'asc' } });
    expect(stored.map((line) => line.quantity)).toEqual([0, 0.5]);
  });
});

describe('GET /api/cocktails/:id/export - rich data with all source types', () => {
  it('should export BOTTLE, CATEGORY, and INGREDIENT ingredients with tags, description, notes, preferredBottles', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory({ name: 'Rum', type: 'SPIRIT' });
    const bottle = await seedBottle({ name: 'Havana 3 Ans', categoryId: cat.id });
    const ing = await seedIngredient({ name: 'Lime Juice' });

    // Create cocktail via API so all relations are created properly
    const createRes = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Rich Export',
        description: 'A great cocktail',
        notes: 'Shake hard',
        tags: ['classic', 'fruity'],
        ingredients: [
          { quantity: 4, unitId: unit.id, sourceType: 'BOTTLE', bottleId: bottle.id },
          {
            quantity: 2,
            unitId: unit.id,
            sourceType: 'CATEGORY',
            categoryId: cat.id,
            preferredBottleIds: [bottle.id],
          },
          { quantity: 1, unitId: unit.id, sourceType: 'INGREDIENT', ingredientId: ing.id },
        ],
        instructions: [{ text: 'Shake' }],
      });
    expect(createRes.status).toBe(201);

    const res = await request.get(`/api/cocktails/${createRes.body.id}/export`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(1);
    expect(res.body.cocktail.description).toBe('A great cocktail');
    expect(res.body.cocktail.notes).toBe('Shake hard');
    expect(res.body.cocktail.tags).toEqual(['classic', 'fruity']);

    const ings: CocktailExportFile['payload']['cocktail']['ingredients'] =
      res.body.cocktail.ingredients;
    expect(ings).toHaveLength(3);

    // BOTTLE branch
    const bottleIng = lineOfSource(ings, 'BOTTLE');
    expect(bottleIng.sourceName).toBe('Havana 3 Ans');
    expect(bottleIng.sourceDetail.categoryName).toBe('Rum');
    expect(bottleIng.sourceDetail.categoryType).toBe('SPIRIT');

    // CATEGORY branch
    const catIng = lineOfSource(ings, 'CATEGORY');
    expect(catIng.sourceName).toBe('Rum');
    expect(catIng.sourceDetail.type).toBe('SPIRIT');
    expect(catIng.preferredBottles).toHaveLength(1);
    expect(catIng.preferredBottles?.[0].name).toBe('Havana 3 Ans');

    // INGREDIENT branch
    const ingIng = lineOfSource(ings, 'INGREDIENT');
    expect(ingIng.sourceName).toBe('Lime Juice');
    expect(ingIng.sourceDetail).toHaveProperty('icon');
  });
});

describe('version 1 bottle identity through export and import', () => {
  const use = (existingId: number) => ({ action: 'use_existing', existingId });

  async function exportAndPreview(id: number) {
    const exported = await request.get(`/api/cocktails/${id}/export`).set(authHeader());
    expect(exported.status).toBe(200);
    expect(exported.body.version).toBe(1);
    const result = await request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .send(exported.body);
    expect(result.status).toBe(200);
    const preview = ImportPreviewResponse.parse(result.body);
    return {
      bottles: preview.bottles,
      confirm: (resolutions: object) =>
        request
          .post('/api/cocktails/import/confirm')
          .set(authHeader())
          .send({
            recipe: exported.body,
            resolutions: {
              units: Object.fromEntries(
                preview.units.map(({ ref, existingMatch }) => [
                  ref.abbreviation,
                  use(existingMatch!.id),
                ]),
              ),
              categories: Object.fromEntries(
                preview.categories.map(({ ref, existingMatch }) => [
                  ref.name,
                  use(existingMatch!.id),
                ]),
              ),
              ...resolutions,
            },
          }),
    };
  }

  it.each(['Maison', 'MAISON'])(
    'preserves the two stocks of Maison and %s across categories',
    async (name) => {
      const rum = await seedCategory({ name: 'Rum' });
      const syrup = await seedCategory({ name: 'Syrup', type: 'SYRUP' });
      const first = await seedBottle({ name: 'Maison', categoryId: rum.id });
      const second = await seedBottle({ name, categoryId: syrup.id });
      const source = await seedFullCocktail({
        ingredients: [
          { sourceType: 'BOTTLE', bottleId: first.id },
          { sourceType: 'BOTTLE', bottleId: second.id },
        ],
      });
      const { bottles, confirm } = await exportAndPreview(source.id);
      expect(bottles).toMatchObject([
        { status: 'matched', ref: { categoryName: 'Rum' }, existingMatch: { id: first.id } },
        { status: 'matched', ref: { categoryName: 'Syrup' }, existingMatch: { id: second.id } },
      ]);

      const legacy = await confirm({ bottles: { maison: use(first.id) } });
      expect(legacy.status).toBe(400);
      expect(legacy.body.error).toMatch(/ambiguous/i);
      expect(await prisma.cocktail.count()).toBe(1);

      const bottleOccurrences = Object.fromEntries(
        bottles.map(({ ref, existingMatch }) => [ref.key, use(existingMatch!.id)]),
      );
      const created = await confirm({ bottleOccurrences });
      expect(created.status).toBe(201);
      const saved = await request.get(`/api/cocktails/${created.body.id}`).set(authHeader());
      expect(saved.body.ingredients).toMatchObject([
        { bottleId: first.id },
        { bottleId: second.id },
      ]);
    },
  );

  it.each(['direct', 'reverse', 'category', 'preferred spelling'])(
    'refuses a v1 file that needs both Rum and RUM under one resolution key (%s)',
    async (scenario) => {
      const rum = await seedCategory({ name: 'Rum' });
      const upper = await seedCategory({ name: 'RUM' });
      const first = await seedBottle({ name: 'First', categoryId: rum.id });
      const wrong = await seedBottle({ name: 'Maison', categoryId: rum.id });
      const right = await seedBottle({ name: 'Maison', categoryId: upper.id });
      const unit = await seedUnit();
      const direct = { sourceType: 'BOTTLE' as const, bottleId: first.id };
      const maison = { sourceType: 'BOTTLE' as const, bottleId: right.id };
      const category = {
        sourceType: 'CATEGORY' as const,
        categoryId: rum.id,
        preferredBottleIds: [first.id],
      };
      const ingredients = {
        direct: [direct, maison],
        reverse: [maison, direct],
        category: [maison, category],
        'preferred spelling': [{ ...category, preferredBottleIds: [right.id] }],
      }[scenario]!;
      const source = await seedFullCocktail({ unitId: unit.id, ingredients });
      const exported = await request.get(`/api/cocktails/${source.id}/export`).set(authHeader());
      expect(exported.status).toBe(200);
      const preview = await request
        .post('/api/cocktails/import/preview')
        .set(authHeader())
        .set('Accept-Language', 'fr')
        .send(exported.body);
      expect(preview.status).toBe(400);
      expect(preview.body.error).toContain('catégories de stock distinctes');

      // Replaying the formerly accepted ids must not bypass the preview refusal.
      const bottleOccurrences = Object.fromEntries(
        ingredients.map((line, index) => {
          const key = line.sourceType === 'CATEGORY' ? `${index}/0` : String(index);
          const id = line === direct || line === category ? first.id : wrong.id;
          return [key, { ...use(id), explicit: true }];
        }),
      );
      const result = await request
        .post('/api/cocktails/import/confirm')
        .set(authHeader())
        .send({
          recipe: exported.body,
          resolutions: {
            units: {
              [unit.abbreviation]: {
                action: 'create',
                data: { name: 'New unit', abbreviation: 'new' },
              },
            },
            categories: { rum: use(rum.id) },
            bottleOccurrences,
          },
        });
      expect(result.status).toBe(400);
      expect(result.body.error).toContain('distinct stock categories');
      expect(await prisma.unit.count()).toBe(1);
      expect(await prisma.cocktail.count()).toBe(1);
      expect(await prisma.cocktailIngredient.count()).toBe(ingredients.length);
    },
  );

  it('lets the admin reuse one bottle and choose two different preferences on the same line', async () => {
    const rum = await seedCategory({ name: 'Rum' });
    const first = await seedBottle({ name: 'Maison', categoryId: rum.id });
    const second = await seedBottle({ name: 'Maison', categoryId: rum.id });
    const source = await seedFullCocktail({
      ingredients: [
        { sourceType: 'BOTTLE', bottleId: second.id },
        { sourceType: 'BOTTLE', bottleId: second.id },
        { sourceType: 'CATEGORY', categoryId: rum.id, preferredBottleIds: [first.id, second.id] },
      ],
    });
    const { bottles, confirm } = await exportAndPreview(source.id);
    expect(bottles.map(({ ref }) => ref.key)).toEqual(['0', '1', '2/0', '2/1']);
    for (const bottle of bottles) {
      expect(bottle).toMatchObject({
        status: 'ambiguous',
        existingMatch: null,
        ambiguousMatches: [{ id: first.id }, { id: second.id }],
      });
    }

    const chosen = { ...use(second.id), explicit: true };
    const bottleOccurrences = Object.fromEntries(bottles.map(({ ref }) => [ref.key, chosen]));
    const duplicate = await confirm({ bottleOccurrences });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error).toMatch(/different preferred bottles/i);
    expect(await prisma.cocktail.count()).toBe(1);
    expect(await prisma.cocktailIngredient.count()).toBe(3);

    bottleOccurrences['2/0'] = { ...use(first.id), explicit: true };
    const created = await confirm({ bottleOccurrences });
    expect(created.status).toBe(201);
    const saved = await request.get(`/api/cocktails/${created.body.id}`).set(authHeader());
    expect(saved.body.ingredients).toMatchObject([
      { bottleId: second.id },
      { bottleId: second.id },
      { categoryId: rum.id, preferredBottles: [{ bottleId: first.id }, { bottleId: second.id }] },
    ]);
  });
});

describe('POST /api/cocktails/import/confirm', () => {
  it('should return 400 for invalid payload', async () => {
    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({ recipe: { version: 2, cocktail: { name: 'X' } }, resolutions: {} });
    expect(res.status).toBe(400);
  });

  it('should create cocktail with use_existing resolutions', async () => {
    const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
    const cat = await seedCategory({ name: 'Rum', type: 'SPIRIT' });

    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Import Confirm Test',
            description: 'Imported',
            notes: 'Good',
            tags: ['tropical'],
            ingredients: [
              {
                sourceType: 'CATEGORY',
                sourceName: 'Rum',
                sourceDetail: { type: 'SPIRIT', desiredStock: 1 },
                quantity: 4,
                unit: { name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 },
                position: 0,
                preferredBottles: [],
              },
            ],
            instructions: [{ text: 'Mix it', stepNumber: 1 }],
          },
        },
        resolutions: {
          units: {
            cl: { action: 'use_existing', existingId: unit.id },
          },
          categories: {
            rum: { action: 'use_existing', existingId: cat.id },
          },
          bottles: {},
          ingredients: {},
        },
      });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Import Confirm Test');
    expect(res.body.description).toBe('Imported');
    expect(res.body.tags).toBe('tropical');
    expect(res.body.ingredients).toHaveLength(1);
    expect(res.body.ingredients[0].sourceType).toBe('CATEGORY');
    expect(res.body.ingredients[0].categoryId).toBe(cat.id);
    expect(res.body.instructions).toHaveLength(1);
  });

  it('should create cocktail with create resolutions (new unit + new category with auto categoryType)', async () => {
    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Full Create Import',
            description: null,
            notes: null,
            tags: [],
            ingredients: [
              {
                sourceType: 'CATEGORY',
                sourceName: 'Tequila',
                sourceDetail: { type: 'CUSTOM_AGAVE', desiredStock: 2 },
                quantity: 5,
                unit: { name: 'Millilitre', abbreviation: 'ml', conversionFactorToMl: 1 },
                position: 0,
                preferredBottles: [],
              },
            ],
            instructions: [],
          },
        },
        resolutions: {
          units: {
            ml: {
              action: 'create',
              data: {
                name: 'Millilitre',
                abbreviation: 'ml',
                conversionFactorToMl: 1,
                nameTranslations: null,
              },
            },
          },
          categories: {
            tequila: {
              action: 'create',
              data: {
                name: 'Tequila',
                type: 'CUSTOM_AGAVE',
                desiredStock: 2,
                nameTranslations: null,
              },
            },
          },
          bottles: {},
          ingredients: {},
        },
      });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Full Create Import');
    expect(res.body.ingredients[0].sourceType).toBe('CATEGORY');

    // Verify auto-created categoryType
    const { prisma: testPrisma } = await import('../test/helpers');
    const catType = await testPrisma.categoryType.findUnique({ where: { name: 'CUSTOM_AGAVE' } });
    expect(catType).not.toBeNull();
    expect(catType!.color).toBe('gray');
  });

  it('should ignore id, createdAt and purchasePrice slipped into resolution data', async () => {
    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Mass Assignment',
            ingredients: [
              {
                sourceType: 'BOTTLE',
                sourceName: 'Havana',
                sourceDetail: { categoryName: 'Rum', categoryType: 'SPIRIT' },
                quantity: 4,
                unit: { name: 'u', abbreviation: 'u2' },
              },
            ],
          },
        },
        resolutions: {
          units: {
            u2: { action: 'create', data: { id: 999, name: 'u', abbreviation: 'u2' } },
          },
          categories: {
            rum: {
              action: 'create',
              data: { id: 998, name: 'Rum', createdAt: '2000-01-01T00:00:00.000Z' },
            },
          },
          bottles: {
            havana: {
              action: 'create',
              data: {
                id: 997,
                name: 'Havana',
                categoryName: 'Rum',
                capacityMl: 700,
                purchasePrice: 1234,
              },
            },
          },
          ingredients: {},
        },
      });

    expect(res.status).toBe(201);
    const unit = await prisma.unit.findUniqueOrThrow({ where: { abbreviation: 'u2' } });
    expect(unit.id).not.toBe(999);
    const category = await prisma.category.findUniqueOrThrow({ where: { name: 'Rum' } });
    expect(category.id).not.toBe(998);
    expect(category.type).toBe('SPIRIT');
    expect(category.createdAt.getFullYear()).not.toBe(2000);
    const bottle = await prisma.bottle.findFirstOrThrow({ where: { name: 'Havana' } });
    expect(bottle.id).not.toBe(997);
    expect(bottle.purchasePrice).toBeNull();
    expect(res.body.ingredients[0].bottleId).toBe(bottle.id);
  });

  it('should fall back on the names of the file when the admin clears them in the wizard', async () => {
    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Blank Names',
            ingredients: [
              {
                sourceType: 'BOTTLE',
                sourceName: 'Havana Club',
                sourceDetail: { categoryName: 'Rhum Ambré', categoryType: 'SPIRIT' },
                quantity: 4,
                unit: { name: 'Centilitre', abbreviation: 'cL' },
              },
              {
                sourceType: 'INGREDIENT',
                sourceName: 'Citron Vert',
                quantity: 1,
                unit: { name: 'Centilitre', abbreviation: 'cL' },
              },
            ],
          },
        },
        resolutions: {
          units: { cl: { action: 'create', data: { name: '', abbreviation: '  ' } } },
          categories: { 'rhum ambré': { action: 'create', data: { name: ' ', type: 'SPIRIT' } } },
          bottles: {
            'havana club': {
              action: 'create',
              data: { name: '', categoryName: 'Rhum Ambré', capacityMl: 700 },
            },
          },
          ingredients: { 'citron vert': { action: 'create', data: { name: '' } } },
        },
      });

    expect(res.status).toBe(201);
    const unit = await prisma.unit.findUniqueOrThrow({ where: { abbreviation: 'cL' } });
    expect(unit.name).toBe('Centilitre');
    expect(await prisma.category.findUnique({ where: { name: 'Rhum Ambré' } })).not.toBeNull();
    expect(await prisma.bottle.findFirst({ where: { name: 'Havana Club' } })).not.toBeNull();
    expect(await prisma.ingredient.findUnique({ where: { name: 'Citron Vert' } })).not.toBeNull();
  });

  it('should name a unit after its abbreviation when neither the admin nor the file gives a name', async () => {
    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Hand Made',
            ingredients: [
              {
                sourceType: 'CATEGORY',
                sourceName: 'Rum',
                quantity: 4,
                unit: { abbreviation: 'Dash' },
              },
            ],
          },
        },
        resolutions: {
          units: { dash: { action: 'create', data: { name: '' } } },
          categories: { rum: { action: 'create', data: { name: 'Rum' } } },
        },
      });

    expect(res.status).toBe(201);
    const unit = await prisma.unit.findUniqueOrThrow({ where: { abbreviation: 'Dash' } });
    expect(unit.name).toBe('Dash');
    expect(res.body.ingredients[0].unitId).toBe(unit.id);
  });

  it('should return 400 importUnresolved naming the unit when it is not resolved', async () => {
    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'No Unit',
            ingredients: [
              {
                sourceType: 'INGREDIENT',
                sourceName: 'Lime',
                quantity: 1,
                unit: { abbreviation: 'cl' },
              },
            ],
          },
        },
        resolutions: { ingredients: { lime: { action: 'create', data: { name: 'Lime' } } } },
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/cannot be imported/);
    expect(res.body.details).toEqual([{ line: 0, kind: 'unit', name: 'cl' }]);
    expect(await prisma.cocktail.count()).toBe(0);
    expect(await prisma.ingredient.count()).toBe(0);
  });

  it('should return 400 for a created bottle with remainingPercent above 100', async () => {
    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: { version: 1, cocktail: { name: 'Bounds' } },
        resolutions: {
          bottles: {
            havana: {
              action: 'create',
              data: { name: 'Havana', categoryName: 'Rum', capacityMl: 700, remainingPercent: 150 },
            },
          },
        },
      });

    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.resolutions.bottles.havana.data.remainingPercent');
    expect(await prisma.cocktail.count()).toBe(0);
  });

  it('should create cocktail with INGREDIENT resolution via create', async () => {
    const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });

    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Ingredient Import',
            description: null,
            notes: null,
            tags: [],
            ingredients: [
              {
                sourceType: 'INGREDIENT',
                sourceName: 'Fresh Mint',
                sourceDetail: { icon: null, nameTranslations: null },
                quantity: 3,
                unit: { name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 },
                position: 0,
                preferredBottles: [],
              },
            ],
            instructions: [],
          },
        },
        resolutions: {
          units: {
            cl: { action: 'use_existing', existingId: unit.id },
          },
          categories: {},
          bottles: {},
          ingredients: {
            'fresh mint': {
              action: 'create',
              data: { name: 'Fresh Mint', icon: null, nameTranslations: null },
            },
          },
        },
      });

    expect(res.status).toBe(201);
    expect(res.body.ingredients[0].sourceType).toBe('INGREDIENT');
    expect(res.body.ingredients[0].ingredient.name).toBe('Fresh Mint');
  });
  // A category needs a type, even when a type has the empty name: the category form refuses it too
  it('should return 400 for a category to create under the empty name, and create nothing', async () => {
    await prisma.categoryType.create({ data: { name: '', color: 'red' } });

    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Mezcal Sour',
            ingredients: [{ sourceType: 'CATEGORY', sourceName: 'Mezcal', quantity: 2 }],
          },
        },
        resolutions: {
          categories: { mezcal: { action: 'create', data: { name: 'Mezcal', type: '' } } },
        },
      });

    expect(res.status).toBe(400);
    expect(res.body.details).toMatchObject([
      { path: 'body.resolutions.categories.mezcal.data.type', code: 'too_small' },
    ]);
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.cocktail.count()).toBe(0);
  });
});

describe('POST /api/cocktails - with preferredBottleIds', () => {
  it('should create ingredient with preferredBottles array', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id });

    const res = await request
      .post('/api/cocktails')
      .set(authHeader())
      .send({
        name: 'Preferred Bottles Test',
        ingredients: [
          {
            quantity: 3,
            unitId: unit.id,
            sourceType: 'CATEGORY',
            categoryId: cat.id,
            preferredBottleIds: [bottle.id],
          },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.ingredients[0].preferredBottles).toHaveLength(1);
    expect(res.body.ingredients[0].preferredBottles[0].bottleId).toBe(bottle.id);
  });
});

describe('PUT /api/cocktails/:id - full data update', () => {
  it('should update with tags as string, isAvailable false, and preferredBottleIds', async () => {
    const unit = await seedUnit();
    const cat = await seedCategory();
    const bottle = await seedBottle({ categoryId: cat.id });
    const cocktail = await seedCocktail({ name: 'Update Target' });

    const res = await request
      .put(`/api/cocktails/${cocktail.id}`)
      .set(authHeader())
      .send({
        recipeVersion: await recipeVersion(cocktail.id),
        name: 'Updated Name',
        description: 'Updated desc',
        notes: 'Updated notes',
        tags: 'sour,citrus',
        isAvailable: false,
        ingredients: [
          {
            quantity: 2,
            unitId: unit.id,
            sourceType: 'CATEGORY',
            categoryId: cat.id,
            preferredBottleIds: [bottle.id],
          },
        ],
        instructions: [{ text: 'Step 1' }, { text: 'Step 2' }],
      });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Updated Name');
    expect(res.body.description).toBe('Updated desc');
    expect(res.body.notes).toBe('Updated notes');
    expect(res.body.tags).toBe('sour,citrus');
    expect(res.body.isAvailable).toBe(false);
    expect(res.body.ingredients).toHaveLength(1);
    expect(res.body.ingredients[0].preferredBottles).toHaveLength(1);
    expect(res.body.instructions).toHaveLength(2);
    expect(res.body.instructions[1].stepNumber).toBe(2);
  });
});

describe('DELETE /api/cocktails/:id - with imagePath set', () => {
  it('should delete cocktail that has imagePath without error (file absent branch)', async () => {
    const cocktail = await seedCocktail({ name: 'Image Cocktail' });

    // Manually set imagePath so the delete branch is exercised (file won't exist on disk)
    await prisma.cocktail.update({
      where: { id: cocktail.id },
      data: { imagePath: 'nonexistent-image-12345.jpg' },
    });

    const res = await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader());
    expect(res.status).toBe(200);

    const check = await prisma.cocktail.findUnique({ where: { id: cocktail.id } });
    expect(check).toBeNull();
  });
});

// The service tests cover the rule (C-19): this one checks the message the admin reads
describe('POST /api/cocktails/import/confirm - unit that several units hold ignoring case', () => {
  it('should answer 409 with a message naming the abbreviation and the units, and write nothing', async () => {
    await seedUnit({ abbreviation: 'CL' });
    await seedUnit({ abbreviation: 'Cl' });

    const res = await request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .set('Accept-Language', 'en')
      .send({
        recipe: {
          version: 1,
          cocktail: {
            name: 'Daiquiri',
            ingredients: [
              {
                sourceType: 'INGREDIENT',
                sourceName: 'Lime',
                quantity: 2,
                unit: { abbreviation: 'cl' },
              },
            ],
          },
        },
        resolutions: {
          units: { cl: { action: 'create', data: { name: 'Centilitre', abbreviation: 'cl' } } },
          ingredients: { lime: { action: 'create', data: { name: 'Lime' } } },
        },
      });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      'Several units match the abbreviation "cl" when case is ignored, and none exactly: CL, Cl. ' +
        'Use one of them, or change their abbreviations so that they differ by more than case',
    );
    expect(await prisma.unit.count()).toBe(2);
    expect(await prisma.cocktail.count()).toBe(0);
    expect(await prisma.ingredient.count()).toBe(0);
  });
});

describe('POST /api/cocktails/:id/image - upload replacing existing', () => {
  it('should return 400 when no file is uploaded', async () => {
    const cocktail = await seedCocktail({ name: 'No Image Cocktail' });
    const res = await request.post(`/api/cocktails/${cocktail.id}/image`).set(authHeader());
    expect(res.status).toBe(400);
  });

  it('should upload image and cover existing imagePath replacement branch', async () => {
    const cocktail = await seedCocktail({ name: 'Replace Image Cocktail' });

    // Set a fake existing imagePath (file won't exist on disk, branch still runs)
    await prisma.cocktail.update({
      where: { id: cocktail.id },
      data: { imagePath: 'old-image-99999.jpg' },
    });

    const res = await request
      .post(`/api/cocktails/${cocktail.id}/image`)
      .set(authHeader())
      .attach('image', await testImage({ format: 'png' }), {
        filename: 'test.png',
        contentType: 'image/png',
      });

    expect(res.status).toBe(200);
    expect(res.body.imagePath).toBeDefined();
    expect(res.body.imagePath).not.toBe('old-image-99999.jpg');
    // The upload must land in the temporary test folder, never in <repo>/uploads
    expect(isSuiteUploadDir(config.uploadDir)).toBe(true);
    expect(fs.existsSync(path.join(config.uploadDir, res.body.imagePath))).toBe(true);
  });

  it('should delete the previous photo and its copies from disk when a new one is uploaded', async () => {
    const cocktail = await seedCocktail({ name: 'Old File Cocktail' });
    const previous = await uploadImage(cocktail.id, 'old.png', 'image/png');
    expect(uploadedFiles()).toEqual(storedFiles(previous.body.imagePath));

    const res = await uploadImage(cocktail.id, 'new.png', 'image/png');

    expect(res.status).toBe(200);
    // Only the new photo and its copies are left
    expect(uploadedFiles()).toEqual(storedFiles(res.body.imagePath));
  });
});

describe('GET /api/cocktails/:id/export - file name', () => {
  it('should keep the base letter of accented names', async () => {
    const cocktail = await seedCocktail({ name: 'Piña Colada' });
    const res = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename=cocktail-pina-colada.json',
    );
  });

  it('should name a cocktail without latin letters after its id', async () => {
    const cocktail = await seedCocktail({ name: 'モヒート' });
    const res = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    expect(res.headers['content-disposition']).toContain(`cocktail-${cocktail.id}.json`);
  });
});

function emptyUploadDir(): void {
  removeSuiteUploadDir(config.uploadDir);
}

function uploadedFiles(): string[] {
  return fs.existsSync(config.uploadDir) ? fs.readdirSync(config.uploadDir).sort() : [];
}

/** The photo an upload stores and its smaller copies, sorted as uploadedFiles() lists them. */
function storedFiles(imagePath: string): string[] {
  return [imagePath, ...derivedVariantNames(imagePath)].sort();
}

async function uploadImage(id: number, filename: string, contentType: string, content?: Buffer) {
  return request
    .post(`/api/cocktails/${id}/image`)
    .set(authHeader())
    .attach('image', content ?? (await testImage()), { filename, contentType });
}

describe('POST /api/cocktails/:id/image - file checks', () => {
  it('should return 404 and keep no file for a cocktail that does not exist', async () => {
    const before = uploadedFiles();

    const res = await uploadImage(99999, 'photo.png', 'image/png');

    expect(res.status).toBe(404);
    expect(uploadedFiles()).toEqual(before);
  });

  it.each([
    ['an extension that only contains an accepted one', 'photo.xjpg', 'image/jpeg'],
    ['an extension that does not match the MIME type', 'photo.png', 'image/jpeg'],
    ['a MIME type that only starts like an accepted one', 'photo.png', 'image/png-whatever'],
    ['a file that is not an image', 'notes.txt', 'text/plain'],
  ])('should return 400 for %s', async (_case, filename, contentType) => {
    const cocktail = await seedCocktail();
    const before = uploadedFiles();

    const res = await uploadImage(cocktail.id, filename, contentType);

    expect(res.status).toBe(400);
    expect(uploadedFiles()).toEqual(before);
  });

  it.each([
    ['one byte under the limit', MAX_IMAGE_BYTES - 1],
    ['exactly the limit', MAX_IMAGE_BYTES],
  ])('should accept a photo of %s', async (_case, size) => {
    const cocktail = await seedCocktail();

    const res = await uploadImage(cocktail.id, 'photo.jpg', 'image/jpeg', await jpegOfSize(size));

    expect(res.status).toBe(200);
    expect(uploadedFiles()).toEqual(storedFiles(res.body.imagePath));
  });

  it('should answer 400 and keep no file for a file that is not a readable image', async () => {
    const cocktail = await seedCocktail();

    const res = await uploadImage(
      cocktail.id,
      'photo.png',
      'image/png',
      Buffer.from('fake-png-data'),
    );

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The photo cannot be read: send a JPEG, PNG or WebP image');
    expect(uploadedFiles()).toEqual([]);
  });

  it('should answer 413 and keep no file for a photo one byte over the limit', async () => {
    const cocktail = await seedCocktail();
    const before = uploadedFiles();

    const res = await uploadImage(
      cocktail.id,
      'photo.jpg',
      'image/jpeg',
      Buffer.alloc(MAX_IMAGE_BYTES + 1),
    );

    expect(res.status).toBe(413);
    expect(uploadedFiles()).toEqual(before);
    expect(
      (await prisma.cocktail.findUniqueOrThrow({ where: { id: cocktail.id } })).imagePath,
    ).toBeNull();
  });

  it('should store the photo as WebP under a random name, with its smaller copies', async () => {
    const cocktail = await seedCocktail();

    const res = await uploadImage(cocktail.id, '../My Photo.JPEG', 'image/jpeg');

    expect(res.status).toBe(200);
    expect(res.body.imagePath).toMatch(/^[0-9a-f-]{36}\.webp$/);
    expect(uploadedFiles()).toEqual(storedFiles(res.body.imagePath));
  });
});

describe('POST /api/cocktails/:id/image - failed update', () => {
  it('should delete the uploaded file and keep the previous photo when the update fails', async () => {
    const cocktail = await seedCocktail();
    const previous = await uploadImage(cocktail.id, 'old.png', 'image/png');
    const filesBefore = uploadedFiles();
    // Makes the update itself fail, as a locked database would
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_cocktail_update BEFORE UPDATE ON "Cocktail" BEGIN SELECT RAISE(ABORT, 'refused'); END`,
    );
    try {
      const res = await uploadImage(cocktail.id, 'new.png', 'image/png');
      expect(res.status).not.toBe(200);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER refuse_cocktail_update');
    }
    expect(uploadedFiles()).toEqual(filesBefore);
    const stored = await prisma.cocktail.findUniqueOrThrow({ where: { id: cocktail.id } });
    expect(stored.imagePath).toBe(previous.body.imagePath);
    expect(fs.existsSync(path.join(config.uploadDir, previous.body.imagePath))).toBe(true);
  });
});

describe('DELETE /api/cocktails/:id - image file', () => {
  it('should return 404 for a cocktail that does not exist', async () => {
    const res = await request.delete('/api/cocktails/99999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should delete the photo and its smaller copies with the cocktail', async () => {
    const cocktail = await seedCocktail();
    const upload = await uploadImage(
      cocktail.id,
      'photo.webp',
      'image/webp',
      await testImage({ format: 'webp' }),
    );
    expect(uploadedFiles()).toEqual(storedFiles(upload.body.imagePath));

    const res = await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader());

    expect(res.status).toBe(200);
    expect(await prisma.cocktail.findUnique({ where: { id: cocktail.id } })).toBeNull();
    expect(uploadedFiles()).toEqual([]);
  });

  it('should keep the image file when the cocktail cannot be deleted', async () => {
    const cocktail = await seedCocktail();
    const upload = await uploadImage(cocktail.id, 'photo.png', 'image/png');
    const imageFile = path.join(config.uploadDir, upload.body.imagePath);
    // Makes the deletion itself fail, as a locked database would
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_cocktail_delete BEFORE DELETE ON "Cocktail" BEGIN SELECT RAISE(ABORT, 'refused'); END`,
    );
    try {
      const res = await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader());
      expect(res.status).not.toBe(200);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER refuse_cocktail_delete');
    }
    expect(await prisma.cocktail.findUnique({ where: { id: cocktail.id } })).not.toBeNull();
    expect(fs.existsSync(imageFile)).toBe(true);
  });

  it('should never delete a file outside the upload folder', async () => {
    const witness = path.join(path.dirname(config.uploadDir), `carta-witness-${process.pid}.txt`);
    fs.writeFileSync(witness, 'keep me');
    try {
      const cocktail = await seedCocktail();
      await prisma.cocktail.update({
        where: { id: cocktail.id },
        data: { imagePath: `../${path.basename(witness)}` },
      });

      const res = await request.delete(`/api/cocktails/${cocktail.id}`).set(authHeader());

      expect(res.status).toBe(200);
      expect(fs.existsSync(witness)).toBe(true);
    } finally {
      fs.rmSync(witness, { force: true });
    }
  });
});

describe('photos of the other recipes when one is deleted or gets a new photo (C-117)', () => {
  type Operation = 'deletion' | 'replacement';
  const OPERATIONS: Operation[] = ['deletion', 'replacement'];
  type Recipe = { id: number; imagePath: string | null };

  /** The operation through its route, which answers 200 whatever becomes of the old files. */
  async function changePhoto(operation: Operation, id: number) {
    const res =
      operation === 'deletion'
        ? await request.delete(`/api/cocktails/${id}`).set(authHeader())
        : await uploadImage(id, 'new.jpg', 'image/jpeg');
    expect(res.status).toBe(200);
    return operation === 'deletion' ? null : { imagePath: res.body.imagePath as string };
  }

  async function run(operation: Operation, { id }: Recipe): Promise<string[]> {
    const updated = await changePhoto(operation, id);
    expect(
      await prisma.cocktail.findUnique({ where: { id }, select: { imagePath: true } }),
    ).toEqual(updated);
    return updated ? storedFiles(updated.imagePath) : [];
  }

  /** One recipe per name, written to the database by hand, each photo with its own pixels. */
  async function storePhotos(names: string[]): Promise<Recipe[]> {
    const recipes: Recipe[] = [];
    for (const [index, imagePath] of names.entries()) {
      if (names.indexOf(imagePath) === index)
        await writeStoredPhoto(imagePath, await testImage({ width: 40 + index }));
      recipes.push(await seedCocktail({ name: `Recipe ${index}`, imagePath }));
    }
    return recipes;
  }

  const readPhoto = (name: string) => fs.readFileSync(uploadedFile(name));

  const recipes = () =>
    prisma.cocktail.findMany({ select: { id: true, imagePath: true }, orderBy: { id: 'asc' } });

  /** Backfill can add missing copies and re-encode modern ones. Originals must match byte for byte. */
  async function expectRoundTrip(files: string[]) {
    expect(uploadedFiles()).toEqual([...files].sort());
    const before = await recipes();
    const names = before.map(({ imagePath }) => imagePath!);
    const photos = names.map(readPhoto);
    await withBackupArchive(new AbortController().signal, async (zipPath) => {
      await prisma.cocktail.deleteMany();
      emptyUploadDir();
      fs.mkdirSync(config.uploadDir);
      expect((await restoreBackup(zipPath)).skippedFiles).toBe(0);
    });
    await backfillImageVariants(prisma);
    expect(await recipes()).toEqual(before);
    expect(names.map(readPhoto)).toEqual(photos);
    expect(uploadedFiles()).toEqual([...new Set([...files, ...names.flatMap(storedFiles)])].sort());
  }

  async function expectKept({ id, imagePath }: Recipe, photo: Buffer, files: string[]) {
    expect(await recipes()).toContainEqual({ id, imagePath });
    expect(readPhoto(imagePath!)).toEqual(photo);
    await expectRoundTrip(files);
  }

  const forEachOperation = <Case extends unknown[]>(cases: Case[]) =>
    OPERATIONS.flatMap((operation) =>
      cases.map((values): [Operation, ...Case] => [operation, ...values]),
    );

  describe('uploaded by the application', () => {
    it.each(OPERATIONS)('a %s removes the photo and its copies only', async (operation) => {
      const [first, second] = [await seedCocktail(), await seedCocktail()];
      await uploadImage(first.id, 'first.jpg', 'image/jpeg');
      const { imagePath } = (await uploadImage(second.id, 'second.png', 'image/png')).body;
      const photo = readPhoto(imagePath);
      const copies = derivedVariantNames(imagePath).map(readPhoto);

      const added = await run(operation, first);

      expect(derivedVariantNames(imagePath).map(readPhoto)).toEqual(copies);
      await expectKept({ id: second.id, imagePath }, photo, [...storedFiles(imagePath), ...added]);
    });

    it('removes a failed upload even when the references cannot be read', async () => {
      const [recipe] = await storePhotos(['old.jpg']);
      const before = uploadedFiles();
      vi.spyOn(prisma.cocktail, 'findMany').mockRejectedValue(new Error('database is locked'));

      expect((await uploadImage(recipe.id + 1, 'new.jpg', 'image/jpeg')).status).toBe(404);

      expect(uploadedFiles()).toEqual(before);
    });
  });

  describe('named by hand in the database', () => {
    const NFC = 'caf\u00e9';
    const NFD = 'cafe\u0301';

    /** The photo handled, then the photo of another recipe that has the name of one of its copies. */
    const NAMESAKES: [string, string][] = [
      ['old.jpg', 'old-960.webp'],
      ['old.jpg', 'old-480.webp'],
      ['old.jpg', 'old-og.jpg'],
    ];
    const OTHER_CASE = NAMESAKES.map(([photo, other]): [string, string] => [
      photo,
      other.toUpperCase(),
    ]);
    const OTHER_FORM: [string, string] = [`${NFC}.jpg`, `${NFD}-480.webp`];

    it.each(
      forEachOperation([
        ['old-480.webp#ancienne.jpg'],
        ['old-480.webp?v=1.jpg'],
        ['old%2D480.webp'],
      ]),
    )('a %s keeps both the literal photo and the one served for %s', async (operation, name) => {
      const [recipe, other] = await storePhotos(['old.jpg', name]);
      await backfillImageVariants(prisma);
      const before = uploadedFiles();
      const contents = before.map(readPhoto);
      const literal = readPhoto(name);
      const served = readPhoto('old-480.webp');
      expect(served).not.toEqual(literal);
      const url = new URL(`/uploads/${name}`, 'http://localhost');
      const getPhoto = () => request.get(url.pathname + url.search).expect(200);
      expect((await getPhoto()).body).toEqual(served);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const added = await run(operation, recipe);

      expect((await getPhoto()).body).toEqual(served);
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/^\[uploads\] Kept old\.jpg .*ambiguous/i),
      );
      expect(before.map(readPhoto)).toEqual(contents);
      await expectKept(other, literal, [...before, ...added]);
      expect((await getPhoto()).body).toEqual(served);
    });

    it.each(OPERATIONS)(
      'a %s preserves the served bytes when an alias outlives a UUID copy',
      async (operation) => {
        const source = '12121212-1212-4212-8212-121212121212.webp';
        const copy = derivedVariantNames(source)[1];
        const literal = `${copy}#ancienne.jpg`;
        const [, recipe, other] = await storePhotos([source, copy, literal]);
        await backfillImageVariants(prisma);
        const files = uploadedFiles();
        const served = readPhoto(copy);
        const photo = readPhoto(literal);
        expect(served).not.toEqual(photo);
        expect(served).not.toEqual(readPhoto(source));
        const get = () => request.get(`/uploads/${copy}`).expect(200);
        expect((await get()).body).toEqual(served);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        const added = await run(operation, recipe);

        expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ambiguous/i));
        expect((await get()).body).toEqual(served);
        await withBackupArchive(new AbortController().signal, async (file) => {
          expect(new AdmZip(file).getEntry(`uploads/${copy}`)?.getData()).toEqual(served);
        });
        await expectKept(other, photo, [...files, ...added]);
        expect((await get()).body).toEqual(served);
      },
    );

    it.each(forEachOperation([['unreferenced'], ['regenerated'], ['custom']]))(
      'a %s preserves a nested photo (root copy: %s)',
      async (operation, kind) => {
        const source = '12121212-1212-4212-8212-121212121212.webp';
        const copy = derivedVariantNames(source)[1];
        const literal = 'sub%2F' + copy;
        const nested = 'sub/' + copy;
        const shared = kind !== 'unreferenced';
        const alias = copy + '#ancienne.jpg';
        const [recipe] = await storePhotos([
          'third.jpg',
          source,
          literal,
          ...(shared ? [alias] : []),
        ]);
        if (kind === 'custom') {
          await writeStoredPhoto(copy, await testImage({ width: 121, format: 'webp' }));
        }
        fs.mkdirSync(uploadedFile('sub'));
        const photo = await writeStoredPhoto(
          nested,
          await testImage({ width: 93, format: 'webp' }),
        );
        await backfillImageVariants(prisma);
        const root = readPhoto(copy);
        const stored = readPhoto(literal);
        expect(root).not.toEqual(photo);
        expect(stored).not.toEqual(photo);
        const checkPhotos = async () => {
          for (const [url, bytes] of [
            [literal, photo],
            [copy, root],
          ] as const) {
            expect((await request.get('/uploads/' + url).expect(200)).body).toEqual(bytes);
          }
          expect(readPhoto(literal)).toEqual(stored);
        };
        await checkPhotos();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        await run(operation, recipe);

        expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ambiguous/i));
        await checkPhotos();
        const expected = await recipes();
        await withBackupArchive(new AbortController().signal, async (file) => {
          const zip = new AdmZip(file);
          expect(zip.readFile('uploads/' + nested)).toEqual(photo);
          expect(zip.readFile('uploads/' + literal)).toEqual(stored);
          expect(zip.readFile('uploads/' + copy)).toEqual(shared ? root : null);
          expect((await restoreBackup(file)).skippedFiles).toBe(0);
        });
        await backfillImageVariants(prisma);
        expect(await recipes()).toEqual(expected);
        await checkPhotos();
      },
    );

    it.each(forEachOperation([['old-480.webp#ancienne.jpg'], ['/old-480.webp']]))(
      'a %s keeps the only served file when the literal photo %s is missing',
      async (operation, name) => {
        const [recipe] = await storePhotos(['old.jpg']);
        await backfillImageVariants(prisma);
        const other = await seedCocktail({ imagePath: name });
        const get = () => request.get('/uploads/old-480.webp').expect(200);
        const served = (await get()).body;
        const before = uploadedFiles();
        const contents = before.map(readPhoto);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        const added = await run(operation, recipe);

        expect((await get()).body).toEqual(served);
        expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ambiguous/i));
        expect(await recipes()).toContainEqual({ id: other.id, imagePath: name });
        expect(uploadedFiles()).toEqual([...before, ...added].sort());
        expect(before.map(readPhoto)).toEqual(contents);
        // The literal reference was already missing before the operation (C-70).
        await resetRateLimits();
        const res = await request.get('/api/backup/export').set(authHeader());
        expect(res.status).toBe(400);
        expect(res.body.details).toEqual({ missingPhotos: 1 });
      },
    );

    it.each(forEachOperation(NAMESAKES))(
      'a %s of %s keeps the photo %s',
      async (operation, name, otherName) => {
        const [recipe, other] = await storePhotos([name, otherName]);
        await backfillImageVariants(prisma);
        const photo = readPhoto(otherName);

        const added = await run(operation, recipe);

        await expectKept(other, photo, [...storedFiles(otherName), ...added]);
      },
    );

    it.each(forEachOperation([...OTHER_CASE, OTHER_FORM]))(
      'a %s of %s keeps the photo %s on a volume that takes it for a copy',
      async (operation, name, otherName) => {
        const [recipe, other] = await storePhotos([name, otherName]);
        const copy = derivedVariantNames(name).find(
          (candidate) =>
            candidate.normalize().toLowerCase() === otherName.normalize().toLowerCase(),
        )!;
        foldSpelling(copy, otherName);
        await backfillImageVariants(prisma);
        expect(uploadedFiles()).not.toContain(copy);
        const photo = readPhoto(otherName);

        const added = await run(operation, recipe);

        await expectKept(other, photo, [...storedFiles(otherName), ...added]);
      },
    );

    // skip: a case-insensitive volume cannot hold both files
    it.skipIf(volumeFolds('A', 'a')).each(forEachOperation(OTHER_CASE))(
      'a %s of %s removes its copy beside the photo %s on a volume that tells them apart',
      async (operation, name, otherName) => {
        const [recipe, other] = await storePhotos([name, otherName]);
        await backfillImageVariants(prisma);
        expect(uploadedFiles()).toEqual([...storedFiles(name), ...storedFiles(otherName)].sort());
        const photo = readPhoto(otherName);

        const added = await run(operation, recipe);

        await expectKept(other, photo, [...storedFiles(otherName), ...added]);
      },
    );

    it.each(OPERATIONS)('a %s of old-480.webp keeps the photo old.jpg', async (operation) => {
      const [recipe, other] = await storePhotos(['old-480.webp', 'old.jpg']);
      await backfillImageVariants(prisma);
      const photo = readPhoto('old.jpg');

      const added = await run(operation, recipe);

      await expectKept(other, photo, ['old.jpg', 'old-960.webp', 'old-og.jpg', ...added]);
    });

    it.each(OPERATIONS)('a %s keeps a photo until its last recipe', async (operation) => {
      const [first, last] = await storePhotos(['old.jpg', 'old.jpg']);
      await backfillImageVariants(prisma);
      const photo = readPhoto('old.jpg');
      const added = await run(operation, first);
      expect(uploadedFiles()).toEqual([...storedFiles('old.jpg'), ...added].sort());
      expect(readPhoto('old.jpg')).toEqual(photo);

      added.push(...(await run(operation, last)));

      await expectRoundTrip(added);
    });

    it.each(OPERATIONS)('a %s keeps the photo another recipe shares', async (operation) => {
      const [recipe, other] = await storePhotos(['old.jpg', 'old.jpg']);
      await backfillImageVariants(prisma);
      const photo = readPhoto('old.jpg');

      const added = await run(operation, recipe);

      await expectKept(other, photo, [...storedFiles('old.jpg'), ...added]);
    });

    // Which photo the common copies should show is another question (C-115): they go as before
    it.each(
      forEachOperation([
        ['photo.jpg', 'photo.webp'],
        ['photo.webp', 'photo.jpg'],
      ]),
    )('a %s of %s keeps the photo %s of the same stem', async (operation, name, otherName) => {
      const [recipe, other] = await storePhotos([name, otherName]);
      await backfillImageVariants(prisma);
      const photo = readPhoto(otherName);

      const added = await run(operation, recipe);

      await expectKept(other, photo, [otherName, ...added]);
    });

    /** Makes the check fail on the database, or on the volume for one of the files. */
    function failCheck(on: string): void {
      if (on === 'the database') {
        vi.spyOn(prisma.cocktail, 'findMany').mockRejectedValueOnce(new Error('disk I/O error'));
        return;
      }
      const stat = fs.promises.stat;
      vi.spyOn(fs.promises, 'stat').mockImplementation((async (
        ...args: Parameters<typeof stat>
      ) => {
        if (args[0] === uploadedFile(on))
          throw Object.assign(new Error('unreadable'), { code: 'EIO' });
        return stat(...args);
      }) as typeof stat);
    }

    /** Check the archived database and save the former photo before editing a separate copy. */
    async function recoverCopy(zipPath: string, name: string, copy: string, originals: string[]) {
      const original = fs.readFileSync(zipPath);
      const archive = new AdmZip(Buffer.from(original));
      const dir = path.dirname(zipPath);
      const database = path.join(dir, 'references.db');
      fs.writeFileSync(database, archive.getEntry('database.db')!.getData());
      const client = createPrismaClient(`file:${database}`);
      try {
        const references = await referencedPhotos(client);
        expect(references.sort()).toEqual([...originals].sort());
        expect(references).not.toContain(name);
      } finally {
        await client.$disconnect();
      }
      const entry = `uploads/${name}`;
      const entries = new AdmZip(original).getEntries();
      expect(entries.filter((item) => item.entryName === entry)).toHaveLength(1);
      expect(archive.getEntry(`uploads/${copy}`)).toBeNull();
      const saved = path.join(dir, 'saved.webp');
      fs.writeFileSync(saved, archive.getEntry(entry)!.getData());
      const former = readPhoto(name);
      expect(fs.readFileSync(saved)).toEqual(former);
      archive.deleteFile(entry);
      const repaired = archive.toBuffer();
      const checked = new AdmZip(repaired);
      expect(checked.getEntries()).toHaveLength(entries.length - 1);
      for (const item of entries) {
        if (item.entryName !== entry) {
          expect(checked.readFile(item.entryName)?.equals(item.getData())).toBe(true);
        }
      }

      const restored = await request
        .post('/api/backup/import')
        .set(authHeader())
        .attach('backup', repaired, 'copy.zip');
      if (restored.status === 200) await backfillImageVariants(prisma);
      expect(restored.status).toBe(200);
      expect(restored.body.skippedFiles).toBe(0);
      expect(fs.readFileSync(zipPath).equals(original)).toBe(true);
      expect(fs.readFileSync(saved)).toEqual(former);
      expect(readPhoto(copy)).not.toEqual(former);
    }

    /** A file added after export must survive a refusal, along with both kinds of access. */
    async function expectCollisionRecovery(name: string, copy: string) {
      await resetRateLimits();
      const exported = await recipes();
      const originals = exported.map(({ imagePath }) => imagePath!);
      const photos = originals.map(readPhoto);
      const expected = uploadedFiles()
        .map((file) => (file === name ? copy : file))
        .sort();
      await withBackupArchive(new AbortController().signal, async (zipPath) => {
        await seedCocktail({ name: 'Live', imagePath: 'live.jpg' });
        await writeStoredPhoto('live.jpg');
        const before = await recipes();
        const files = uploadedFiles();
        const contents = files.map(readPhoto);
        const session = authHeader();
        const { header } = await seedApiToken();
        const res = await request
          .post('/api/backup/import')
          .set(session)
          .set('Accept-Language', 'en')
          .attach('backup', zipPath, 'backup.zip');
        if (res.status === 200) await backfillImageVariants(prisma);
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/Two photo names/);
        expect(await recipes()).toEqual(before);
        expect(uploadedFiles()).toEqual(files);
        expect(files.map(readPhoto)).toEqual(contents);
        for (const access of [session, header]) {
          expect((await request.get('/api/units').set(access)).status).toBe(200);
        }

        await recoverCopy(zipPath, name, copy, originals);
        expect(await recipes()).toEqual(exported);
        expect(originals.map(readPhoto)).toEqual(photos);
        expect(uploadedFiles()).toEqual(expected);
      });
    }

    function failRemoval(name: string) {
      const unlink = fs.promises.unlink;
      vi.spyOn(fs.promises, 'unlink').mockImplementation(async (file) => {
        if (file === uploadedFile(name)) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
        await unlink(file);
      });
    }

    // A former main photo can block regeneration of a copy once it loses its last reference (C-110).
    for (const [main, name] of [OTHER_CASE[1], OTHER_FORM]) {
      const copy = derivedVariantNames(main)[1];
      const nativeFold = volumeFolds(copy, name);
      const cases: [string, string][] = [
        ['success', 'native'],
        ['check failure', 'native'],
        ['unlink failure', 'native'],
      ];
      if (!nativeFold) cases.push(['check failure', 'simulated folding']);
      it.each(forEachOperation(cases))(
        `a %s of ${name} beside ${main} with %s (%s)`,
        async (operation, outcome, volume) => {
          const [recipe, other] = await storePhotos([name, main]);
          const folds = nativeFold || (volume !== 'native' && foldSpelling(copy, name));
          await backfillImageVariants(prisma);
          const before = uploadedFiles();
          expect(before.includes(copy)).toBe(!folds);
          const retained =
            outcome === 'unlink failure'
              ? before.filter((file) => !derivedVariantNames(name).includes(file))
              : before;
          const contents = retained.map(readPhoto);
          const photo = readPhoto(main);
          const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
          if (outcome === 'check failure') failCheck('the database');
          if (outcome === 'unlink failure') failRemoval(name);

          const added = await run(operation, recipe);

          if (outcome === 'success') {
            expect(warn).not.toHaveBeenCalled();
            const kept = before.filter((file) => !storedFiles(name).includes(file));
            await expectKept(other, photo, [...kept, ...added]);
            return;
          }
          const message = outcome === 'unlink failure' ? `${name}: EBUSY` : 'disk I/O error';
          expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(message));
          expect(uploadedFiles()).toEqual([...retained, ...added].sort());
          expect(retained.map(readPhoto)).toEqual(contents);
          expect(await recipes()).toContainEqual({ id: other.id, imagePath: main });
          if (folds) await expectCollisionRecovery(name, copy);
          else await expectRoundTrip([...retained, ...added]);
          expect(await matchesStoredVariant(main, copy, readPhoto(copy))).toBe(true);
        },
      );
    }

    it.each(forEachOperation([['the database'], ['old.jpg'], ['old-960.webp'], ['old-480.webp']]))(
      'a %s keeps every file when the check fails on %s',
      async (operation, on) => {
        const [recipe, other] = await storePhotos(['old.jpg', 'old-480.webp']);
        await backfillImageVariants(prisma);
        const photo = readPhoto('old-480.webp');
        const before = uploadedFiles();
        const contents = before.map(readPhoto);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        failCheck(on);

        const added = await run(operation, recipe);

        expect(warn).toHaveBeenCalledExactlyOnceWith(
          expect.stringMatching(/^\[uploads\] Kept old\.jpg and its copies/),
        );
        vi.restoreAllMocks();
        expect(before.map(readPhoto)).toEqual(contents);
        await expectKept(other, photo, [...before, ...added]);
      },
    );
  });

  describe('at the same time', () => {
    /** Holds the next reading of the references, before it starts or once it is done. */
    function holdNextCheck(when: 'before' | 'after') {
      const hold = gate();
      const findMany = prisma.cocktail.findMany.bind(prisma.cocktail);
      vi.spyOn(prisma.cocktail, 'findMany').mockImplementationOnce((async (
        args: Parameters<typeof findMany>[0],
      ) => {
        if (when === 'before') await hold.wait();
        const rows = await findMany(args);
        if (when === 'after') await hold.wait();
        return rows;
      }) as unknown as typeof findMany);
      return hold;
    }

    async function duringCheck<T>(
      check: ReturnType<typeof holdNextCheck>,
      running: Promise<unknown>,
      work: () => Promise<T>,
    ) {
      try {
        await Promise.race([
          check.held,
          running.then(() => {
            throw new Error('Reference check skipped');
          }),
        ]);
        return await work();
      } finally {
        check.release();
        await running;
      }
    }

    async function overlap(
      operation: Operation,
      recipe: Recipe,
      when: 'before' | 'after',
      second: () => Promise<string[]>,
    ) {
      const check = holdNextCheck(when);
      const running = run(operation, recipe);
      const added = await duringCheck(check, running, second);
      return [...added, ...(await running)];
    }

    it.each(forEachOperation([['before'], ['after']] as ['before' | 'after'][]))(
      'a %s held %s its check leaves no file to the recipe that shared the photo',
      async (operation, when) => {
        const [first, last] = await storePhotos(['old.jpg', 'old.jpg']);
        await backfillImageVariants(prisma);
        const warn = vi.spyOn(console, 'warn');
        const added = await overlap(operation, first, when, () => run(operation, last));

        expect(warn).not.toHaveBeenCalled();
        await expectRoundTrip(added);
      },
    );

    it.each(OPERATIONS)(
      'a %s keeps the photo whose recipe changes meanwhile',
      async (operation) => {
        const [recipe, other, third] = await storePhotos(['old.jpg', 'old-480.webp', 'old-og.jpg']);
        await backfillImageVariants(prisma);
        const photo = readPhoto('old-og.jpg');
        const added = await overlap(operation, recipe, 'after', () => run('replacement', other));

        await expectKept(third, photo, [...storedFiles('old-og.jpg'), ...added]);
      },
    );

    it.each(OPERATIONS)('a restore waits for a %s and keeps its own photos', async (operation) => {
      const [recipe, other] = await storePhotos(['old.jpg', 'old-480.webp']);
      await backfillImageVariants(prisma);
      const files = uploadedFiles();
      const contents = files.map(readPhoto);
      const before = await recipes();
      const unlink = vi.spyOn(fs.promises, 'unlink');
      await withBackupArchive(new AbortController().signal, async (zipPath) => {
        const check = holdNextCheck('after');
        const running = changePhoto(operation, recipe.id);
        let restoring: ReturnType<typeof restoreBackup> | undefined;
        try {
          await duringCheck(check, running, async () => {
            restoring = restoreBackup(zipPath);
            // New work is refused, and the restore writes nothing before the check ends
            const refused = await request.delete(`/api/cocktails/${other.id}`).set(authHeader());
            expect(refused.status).toBe(503);
            expect(uploadedFiles().filter((name) => name.startsWith('.'))).toEqual([]);
            expect(unlink).not.toHaveBeenCalled();
          });
        } finally {
          await restoring;
          await backfillImageVariants(prisma);
        }
      });

      expect(uploadedFiles()).toEqual(files);
      expect(files.map(readPhoto)).toEqual(contents);
      expect(await recipes()).toEqual(before);
    });
  });
});

describe('import of a category with a desired stock (C-74)', () => {
  it.each([
    { label: 'zero', fileStock: 0, desiredStock: 0, shortages: [] },
    { label: 'absent', fileStock: undefined, desiredStock: 1, shortages: ['Rum'] },
    { label: 'positive', fileStock: 3, desiredStock: 3, shortages: ['Rum'] },
  ])(
    'keeps a $label target from the preview to the shortages',
    async ({ fileStock, desiredStock, shortages }) => {
      const recipe = {
        version: 1,
        cocktail: {
          name: 'Old file',
          ingredients: [
            {
              sourceType: 'CATEGORY',
              sourceName: 'Rum',
              sourceDetail: { type: 'SPIRIT', desiredStock: fileStock },
              quantity: 4,
              unit: { abbreviation: 'cl' },
            },
          ],
        },
      };

      const preview = await request
        .post('/api/cocktails/import/preview')
        .set(authHeader())
        .send(recipe);
      expect(preview.status).toBe(200);
      const { ref } = ImportPreviewResponse.parse(preview.body).categories[0];
      expect(ref.desiredStock).toBe(desiredStock);

      // Like the wizard, which sends back what the preview proposed
      const confirmed = await request
        .post('/api/cocktails/import/confirm')
        .set(authHeader())
        .send({
          recipe,
          resolutions: {
            units: { cl: { action: 'create', data: { abbreviation: 'cl' } } },
            categories: {
              rum: {
                action: 'create',
                data: { name: ref.name, type: ref.type, desiredStock: ref.desiredStock },
              },
            },
          },
        });
      expect(confirmed.status).toBe(201);

      const category = await prisma.category.findFirstOrThrow({ where: { name: 'Rum' } });
      expect(category.desiredStock).toBe(desiredStock);
      const short = await request.get('/api/shortages').set(authHeader());
      expect(short.status).toBe(200);
      expect(short.body).toMatchObject(shortages.map((name) => ({ category: { name } })));
      expect(short.body).toHaveLength(shortages.length);
    },
  );
});

// Values stored before the current checks (C-04): the forms refuse them, the file must not lose them
describe('export then import of values older than the current checks (C-84)', () => {
  const RUM = { fr: 'Rhum', en: 'Rum', de: 'Rum (de)' };
  const CANE = { es: 'Caña' };
  const LIME = { fr: 'Citron vert', de: 'Limette' };
  const CENTILITRE = { fr: 'Centilitre', 'pt-BR': 'Centilitro' };

  /** One line of each source type, all with translations in a language the forms do not have. */
  async function seedLegacyTranslations() {
    const unit = await seedUnit({ nameTranslations: JSON.stringify(CENTILITRE) });
    const rum = await seedCategory({ name: 'Rum', nameTranslations: JSON.stringify(RUM) });
    const cane = await seedCategory({ name: 'Cane', nameTranslations: JSON.stringify(CANE) });
    const bottle = await seedBottle({ name: 'Clairin', categoryId: cane.id });
    const lime = await seedIngredient({ name: 'Lime', nameTranslations: JSON.stringify(LIME) });
    return seedFullCocktail({
      name: 'Daiquiri',
      unitId: unit.id,
      ingredients: [
        { sourceType: 'BOTTLE', bottleId: bottle.id, quantity: 1 },
        { sourceType: 'CATEGORY', categoryId: rum.id, quantity: 4 },
        { sourceType: 'INGREDIENT', ingredientId: lime.id, quantity: 2 },
      ],
    });
  }

  const exportOne = (id: number) => request.get(`/api/cocktails/${id}/export`).set(authHeader());
  const previewOf = (file: object) =>
    request.post('/api/cocktails/import/preview').set(authHeader()).send(file);
  const confirm = (recipe: object, resolutions: object) =>
    request.post('/api/cocktails/import/confirm').set(authHeader()).send({ recipe, resolutions });

  /** The recipe goes to an instance that has none of its entities. */
  async function emptyDatabase() {
    await cleanDatabase();
    await seedRequiredData();
  }

  const rowCounts = async () => ({
    cocktails: await prisma.cocktail.count(),
    units: await prisma.unit.count(),
    categories: await prisma.category.count(),
    categoryTypes: await prisma.categoryType.count(),
    bottles: await prisma.bottle.count(),
    ingredients: await prisma.ingredient.count(),
  });

  /** Creates every entity with the data the preview proposed, as the wizard does. */
  function createAll(preview: z.output<typeof ImportPreviewResponse>) {
    const create = <Ref>(refs: { ref: Ref }[], keyOf: (ref: Ref) => string) =>
      Object.fromEntries(
        refs.map(({ ref }) => [keyOf(ref).toLowerCase(), { action: 'create', data: ref }]),
      );
    return {
      units: create(preview.units, (ref) => ref.abbreviation),
      categories: create(preview.categories, (ref) => ref.name),
      ingredients: create(preview.ingredients, (ref) => ref.name),
      bottleOccurrences: Object.fromEntries(
        preview.bottles.map(({ ref }) => [
          ref.key,
          {
            action: 'create',
            data: { name: ref.name, categoryName: ref.categoryName, capacityMl: 700 },
          },
        ]),
      ),
    };
  }

  it('should keep every language of a unit, a category and an ingredient', async () => {
    const cocktail = await seedLegacyTranslations();
    const exported = await exportOne(cocktail.id);
    expect(exported.status).toBe(200);
    await emptyDatabase();

    const previewed = await previewOf(exported.body);
    expect(previewed.body.details).toBeUndefined();
    expect(previewed.status).toBe(200);
    const preview = ImportPreviewResponse.parse(previewed.body);
    expect(preview.units[0].ref.nameTranslations).toEqual(CENTILITRE);
    expect(preview.categories.map(({ ref }) => ref.nameTranslations)).toEqual([CANE, RUM]);
    expect(preview.ingredients[0].ref.nameTranslations).toEqual(LIME);

    const imported = await confirm(exported.body, createAll(preview));
    expect(imported.status).toBe(201);
    const readBack = await exportOne(imported.body.id);
    expect(readBack.body.cocktail).toEqual(exported.body.cocktail);
  });

  it('should leave the local translations alone when the import uses existing entities', async () => {
    const cocktail = await seedLegacyTranslations();
    const exported = await exportOne(cocktail.id);
    // The admin has renamed every entity since: the file no longer says the same
    const local = (label: string) => JSON.stringify({ fr: `${label} local`, nl: `${label} (nl)` });
    await prisma.unit.updateMany({ data: { nameTranslations: local('Unit') } });
    await prisma.category.updateMany({ data: { nameTranslations: local('Category') } });
    await prisma.ingredient.updateMany({ data: { nameTranslations: local('Ingredient') } });
    const preview = ImportPreviewResponse.parse((await previewOf(exported.body)).body);
    // An ignored choice may carry data, even in a language neither the file nor the forms have
    const data = { nameTranslations: { fr: 'Ignored', it: 'Ignorato' } };
    const reuse = (rows: { id: number }[], keys: string[]) =>
      Object.fromEntries(
        rows.map(({ id }, index) => [
          keys[index],
          { action: 'use_existing', existingId: id, data },
        ]),
      );
    const unit = await prisma.unit.findFirstOrThrow();
    const categories = await prisma.category.findMany({ orderBy: { name: 'asc' } });
    const ingredient = await prisma.ingredient.findFirstOrThrow();
    const before = await rowCounts();

    const imported = await confirm(exported.body, {
      units: reuse([unit], ['cl']),
      categories: reuse(categories, ['cane', 'rum']),
      ingredients: reuse([ingredient], ['lime']),
      bottleOccurrences: {
        '0': { action: 'use_existing', existingId: preview.bottles[0].existingMatch?.id },
      },
    });

    expect(imported.status).toBe(201);
    expect(await rowCounts()).toEqual({ ...before, cocktails: before.cocktails + 1 });
    expect(await prisma.unit.findFirstOrThrow()).toEqual(unit);
    expect(await prisma.category.findMany({ orderBy: { name: 'asc' } })).toEqual(categories);
    expect(await prisma.ingredient.findFirstOrThrow()).toEqual(ingredient);
    expect(
      [unit, ...categories, ingredient].map((row) => JSON.parse(row.nameTranslations!).nl),
    ).toEqual(['Unit (nl)', 'Category (nl)', 'Category (nl)', 'Ingredient (nl)']);
  });

  it('should trim and compose the names it creates, and leave blank ones out', async () => {
    const recipe = {
      version: 1,
      cocktail: {
        name: 'Hand-made',
        ingredients: [
          {
            sourceType: 'INGREDIENT',
            sourceName: 'Cane',
            sourceDetail: { nameTranslations: { es: ' Can\u0303a ', de: '  ' } },
            quantity: 1,
            unit: { abbreviation: 'cl' },
          },
        ],
      },
    };
    const preview = ImportPreviewResponse.parse((await previewOf(recipe)).body);

    expect((await confirm(recipe, createAll(preview))).status).toBe(201);

    const { nameTranslations } = await prisma.ingredient.findFirstOrThrow();
    expect(nameTranslations).toBe(JSON.stringify({ es: 'Ca\u00F1a' }));
  });

  // The confirmation is not a way around the languages of the forms
  describe.each([
    { list: 'units', key: 'cl', inFile: CENTILITRE, changed: { 'pt-BR': 'Other' } },
    { list: 'categories', key: 'rum', inFile: RUM, changed: { de: 'Other' } },
    { list: 'ingredients', key: 'lime', inFile: LIME, changed: { de: 'Other' } },
  ] as const)('a choice of $list', ({ list, key, inFile, changed }) => {
    it.each([
      { label: 'absent from the file', stock: 'empty', extra: { it: 'Nuovo' } },
      { label: 'changed from the file', stock: 'empty', extra: changed },
      // Checked before the lookup: the answer does not depend on the rows
      { label: 'absent from the file, for a row that exists', stock: 'kept', extra: { it: 'X' } },
    ])('should be refused with a language $label', async ({ stock, extra }) => {
      const cocktail = await seedLegacyTranslations();
      const exported = await exportOne(cocktail.id);
      const preview = ImportPreviewResponse.parse((await previewOf(exported.body)).body);
      if (stock === 'empty') await emptyDatabase();
      const resolutions = createAll(preview);
      const data = { nameTranslations: { ...inFile, ...extra } };
      const before = await rowCounts();

      const refused = await confirm(exported.body, {
        ...resolutions,
        // Automatic creations are refused for a bottle the stock already holds
        bottleOccurrences: { '0': { ...resolutions.bottleOccurrences['0'], explicit: true } },
        [list]: { ...resolutions[list], [key]: { action: 'create', data } },
      });

      expect(refused.status).toBe(400);
      expect(refused.body.details).toMatchObject([
        {
          path: `body.resolutions.${list}.${key}.data.nameTranslations`,
          code: 'unrecognized_keys',
        },
      ]);
      expect(await rowCounts()).toEqual(before);
    });
  });

  it('should still refuse these languages in the forms', async () => {
    for (const [url, body] of [
      ['/api/units', { name: 'Dash', abbreviation: 'dash' }],
      ['/api/categories', { name: 'Gin', type: 'SPIRIT' }],
      ['/api/ingredients', { name: 'Mint' }],
    ] as const) {
      const res = await request
        .post(url)
        .set(authHeader())
        .send({ ...body, nameTranslations: { de: 'X' } });
      expect(res.status).toBe(400);
      expect(res.body.details).toMatchObject([
        { path: 'body.nameTranslations', code: 'unrecognized_keys' },
      ]);
    }
  });

  describe('a negative conversion factor', () => {
    /** Lines 1 and 3 have a unit with a negative factor, each its own. Line 2 is valid. */
    async function seedNegativeFactors() {
      const lime = await seedIngredient({ name: 'Lime' });
      const dash = await seedUnit({
        name: 'Dash',
        abbreviation: 'dash',
        conversionFactorToMl: -0.6,
      });
      const cl = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
      const drop = await seedUnit({ name: 'Drop', abbreviation: 'drop', conversionFactorToMl: -5 });
      const line = { sourceType: 'INGREDIENT' as const, ingredientId: lime.id };
      const cocktail = await seedFullCocktail({ name: 'Legacy', ingredients: [line, line, line] });
      for (const [position, unit] of [dash, cl, drop].entries()) {
        await prisma.cocktailIngredient.updateMany({
          where: { cocktailId: cocktail.id, position },
          data: { unitId: unit.id },
        });
      }
      return { cocktail, lime, dash, cl, drop };
    }

    const refusedLines = (prefix: string) =>
      [0, 2].map((line) => ({
        path: `${prefix}.cocktail.ingredients.${line}.unit.conversionFactorToMl`,
        code: 'too_small',
      }));
    const storedUnits = () => prisma.unit.findMany({ orderBy: { id: 'asc' } });

    it('should be exported as it is, then refused on every line without writing', async () => {
      const { cocktail, lime, dash, cl, drop } = await seedNegativeFactors();
      const exported = await exportOne(cocktail.id);
      expect(exported.status).toBe(200);
      // The file gives the stored values: nothing is corrected without saying so
      expect(
        exported.body.cocktail.ingredients.map(
          (line: { unit: { conversionFactorToMl: number } }) => line.unit.conversionFactorToMl,
        ),
      ).toEqual([-0.6, 10, -5]);
      const before = await rowCounts();
      const units = await storedUnits();

      const previewed = await previewOf(exported.body);
      expect(previewed.status).toBe(400);
      expect(previewed.body.details).toHaveLength(2);
      expect(previewed.body.details).toMatchObject(refusedLines('body'));

      // The preview can be skipped: the confirmation refuses the file too, whatever the choice
      const create = { action: 'create', data: { abbreviation: 'new', conversionFactorToMl: 0.6 } };
      for (const choiceOf of [
        ({ id }: { id: number }) => ({ action: 'use_existing', existingId: id }),
        () => create,
      ]) {
        const refused = await confirm(exported.body, {
          units: { dash: choiceOf(dash), cl: choiceOf(cl), drop: choiceOf(drop) },
          ingredients: { lime: { action: 'use_existing', existingId: lime.id } },
        });
        expect(refused.status).toBe(400);
        expect(refused.body.details).toHaveLength(2);
        expect(refused.body.details).toMatchObject(refusedLines('body.recipe'));
      }
      expect(await rowCounts()).toEqual(before);
      expect(await storedUnits()).toEqual(units);
    });

    it('should let the recipe through once its units are corrected and it is exported again', async () => {
      const { cocktail, dash, drop } = await seedNegativeFactors();
      const oldFile = (await exportOne(cocktail.id)).body;

      for (const { id } of [dash, drop]) {
        const repaired = await request
          .put(`/api/units/${id}`)
          .set(authHeader())
          .send({ conversionFactorToMl: 0.6 });
        expect(repaired.status).toBe(200);
      }

      // The old file stays refused, although valid units now have the same abbreviations
      const refused = await previewOf(oldFile);
      expect(refused.status).toBe(400);
      expect(refused.body.details).toMatchObject(refusedLines('body'));
      expect((await previewOf((await exportOne(cocktail.id)).body)).status).toBe(200);
    });
  });
});

describe('export then import of names that differ only by case (C-88)', () => {
  const preview = (file: object, language = 'en') =>
    request
      .post('/api/cocktails/import/preview')
      .set(authHeader())
      .set('Accept-Language', language)
      .send(file);

  /** A recipe with 1 `Lime` and 2 `lime`, exported. */
  async function exportedLimes() {
    const unit = await seedUnit();
    const lime = await seedIngredient({ name: 'Lime' });
    const lowerLime = await seedIngredient({ name: 'lime' });
    const cocktail = await seedFullCocktail({
      name: 'Two limes',
      unitId: unit.id,
      ingredients: [
        { sourceType: 'INGREDIENT', ingredientId: lime.id, quantity: 1 },
        { sourceType: 'INGREDIENT', ingredientId: lowerLime.id, quantity: 2 },
      ],
    });
    const exported = await request.get(`/api/cocktails/${cocktail.id}/export`).set(authHeader());
    return { file: exported.body, unit, lime, lowerLime };
  }

  it('should give each line its own ingredient back, in the same stock and in an empty one', async () => {
    const { file, unit, lime, lowerLime } = await exportedLimes();

    const matched = ImportPreviewResponse.parse((await preview(file)).body);
    expect(
      matched.ingredients.map(({ ref, existingMatch }) => [ref.key, existingMatch?.id]),
    ).toEqual([
      ['Lime', lime.id],
      ['lime', lowerLime.id],
    ]);
    const again = await confirmRecipe(file, {
      units: { cl: { action: 'use_existing', existingId: unit.id } },
      ingredients: {
        Lime: { action: 'use_existing', existingId: lime.id },
        lime: { action: 'use_existing', existingId: lowerLime.id },
      },
    });
    expect(again.status).toBe(201);
    expect(again.body.ingredients).toMatchObject([
      { quantity: 1, ingredientId: lime.id },
      { quantity: 2, ingredientId: lowerLime.id },
    ]);

    await cleanDatabase();
    await seedRequiredData();
    const { units, ingredients } = ImportPreviewResponse.parse((await preview(file)).body);
    const created = await confirmRecipe(file, {
      units: { cl: { action: 'create', data: units[0].ref } },
      ingredients: Object.fromEntries(
        ingredients.map(({ ref }) => [ref.key, { action: 'create', data: ref }]),
      ),
    });
    expect(created.status).toBe(201);
    const readBack = await request
      .get(`/api/cocktails/${created.body.id}/export`)
      .set(authHeader());
    expect(readBack.body.cocktail).toEqual(file.cocktail);
  });

  it.each([
    { language: 'en', message: /differ only by case: Lime, lime\. Make one choice for each/ },
    { language: 'fr', message: /que par la casse : Lime, lime\. Faites un choix pour chacun/ },
  ])('should refuse one choice for both, in $language, and write nothing', async (test) => {
    const { file, unit, lowerLime } = await exportedLimes();
    const cocktails = await prisma.cocktail.count();

    const refused = await confirmRecipe(
      file,
      {
        units: { cl: { action: 'use_existing', existingId: unit.id } },
        ingredients: { lime: { action: 'use_existing', existingId: lowerLime.id } },
      },
      test.language,
    );

    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(test.message);
    expect(await prisma.cocktail.count()).toBe(cocktails);
  });

  it.each([
    { language: 'en', message: /^Recipe rows 1, 2 use units .+ \(CL, Cl\)/ },
    { language: 'fr', message: /^Les lignes 1, 2 de la recette .+ \(CL, Cl\)/ },
  ])('should name the lines of two units it cannot tell apart, in $language', async (test) => {
    const ingredients = [
      { sourceName: 'Mint', unit: { abbreviation: 'CL', conversionFactorToMl: 10 } },
      { sourceName: 'Sugar', unit: { abbreviation: 'Cl', conversionFactorToMl: 100 } },
    ].map((line) => ({ ...line, sourceType: 'INGREDIENT', quantity: 1 }));

    const refused = await preview(
      { version: 1, cocktail: { name: 'Units', ingredients } },
      test.language,
    );

    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(test.message);
  });

  it('should report the units and categories it merges in the declared preview', async () => {
    await seedUnit({ abbreviation: 'cl', conversionFactorToMl: 100 });
    const line = (sourceName: string, type: string, abbreviation: string) => ({
      sourceType: 'CATEGORY',
      sourceName,
      sourceDetail: { type },
      quantity: 1,
      unit: { abbreviation, conversionFactorToMl: 10 },
    });

    const res = await preview({
      version: 1,
      cocktail: {
        name: 'Merged',
        ingredients: [line('Rum', 'SPIRIT', 'CL'), line('RUM', 'LIQUEUR', 'Cl')],
      },
    });

    expect(res.status).toBe(200);
    // Strict: a field the contract does not declare fails here
    const { units, categories } = ImportPreviewResponse.parse(res.body);
    expect(units.map(({ ref }) => ref.merged)).toEqual([
      {
        spellings: ['CL', 'Cl'],
        differingFields: [],
        stockConversion: { inFile: 10, inStock: 100 },
      },
    ]);
    expect(categories.map(({ ref }) => ref.merged)).toEqual([
      { spellings: ['Rum', 'RUM'], differingFields: ['type'] },
    ]);
  });

  it.each([
    { language: 'en', message: /^CL, Cl differ only by case and share one choice/ },
    { language: 'fr', message: /^CL, Cl ne diffèrent que par la casse et partagent un seul choix/ },
  ])('should refuse different choices for a merged unit, in $language', async (test) => {
    const units = [
      await seedUnit({ abbreviation: 'oz' }),
      await seedUnit({ abbreviation: 'dash' }),
    ];
    const ingredients = ['CL', 'Cl'].map((abbreviation) => ({
      sourceType: 'INGREDIENT',
      sourceName: 'Mint',
      quantity: 1,
      unit: { abbreviation },
    }));

    const refused = await confirmRecipe(
      { version: 1, cocktail: { name: 'Merged', ingredients } },
      {
        units: {
          CL: { action: 'use_existing', existingId: units[0].id },
          Cl: { action: 'use_existing', existingId: units[1].id },
        },
        ingredients: { mint: { action: 'create', data: {} } },
      },
      test.language,
    );

    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(test.message);
    expect(await prisma.cocktail.count()).toBe(0);
    expect(await prisma.ingredient.count()).toBe(0);
  });
});
