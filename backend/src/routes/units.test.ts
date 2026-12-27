import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedUnit,
  seedIngredient,
  seedCocktailUsing,
} from '../test/helpers';
import { sendTogether } from '../test/gate';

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

describe('GET /api/units', () => {
  it('should return 401 without auth', async () => {
    const res = await request.get('/api/units');
    expect(res.status).toBe(401);
  });

  it('should return all units sorted by name', async () => {
    await seedUnit({ name: 'Ounce', abbreviation: 'oz', conversionFactorToMl: 29.57 });
    await seedUnit({ name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 });

    const res = await request.get('/api/units').set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].name).toBe('Centilitre');
    expect(res.body[1].name).toBe('Ounce');
  });

  it('should list the recipes that use each unit, each once and sorted by name', async () => {
    const centilitre = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
    const dash = await seedUnit({ name: 'Dash', abbreviation: 'dash' });
    const lime = await seedIngredient({ name: 'Lime' });
    const sugar = await seedIngredient({ name: 'Sugar' });
    const mojito = await seedCocktailUsing('Mojito', centilitre.id, [
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
      { sourceType: 'INGREDIENT', ingredientId: sugar.id },
    ]);
    const daiquiri = await seedCocktailUsing('Daiquiri', centilitre.id, [
      { sourceType: 'INGREDIENT', ingredientId: lime.id },
    ]);

    const res = await request.get('/api/units').set(authHeader());

    const cocktailsOf = (id: number) =>
      res.body.find((unit: { id: number }) => unit.id === id).cocktails;
    expect(cocktailsOf(centilitre.id)).toEqual([
      { id: daiquiri.id, name: 'Daiquiri' },
      { id: mojito.id, name: 'Mojito' },
    ]);
    expect(cocktailsOf(dash.id)).toEqual([]);
  });
});

describe('GET /api/units/:id', () => {
  it('should return 404 for non-existent unit', async () => {
    const res = await request.get('/api/units/9999').set(authHeader());
    expect(res.status).toBe(404);
  });

  it('should return unit', async () => {
    const unit = await seedUnit({ name: 'Centilitre', abbreviation: 'cl' });
    const res = await request.get(`/api/units/${unit.id}`).set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Centilitre');
    expect(res.body.abbreviation).toBe('cl');
  });
});

describe('POST /api/units', () => {
  it('should return 400 if name is missing', async () => {
    const res = await request.post('/api/units').set(authHeader()).send({ abbreviation: 'x' });
    expect(res.status).toBe(400);
  });

  it('should return 400 if abbreviation is missing', async () => {
    const res = await request.post('/api/units').set(authHeader()).send({ name: 'Test' });
    expect(res.status).toBe(400);
  });

  // A name of spaces passes the form's `required`: the frontend names the field from these details (E-23).
  it('should return 400 naming the field when the name is only spaces', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: '   ', abbreviation: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      expect.objectContaining({ path: 'body.name', code: 'too_small' }),
    ]);
    expect(await prisma.unit.count({ where: { abbreviation: 'x' } })).toBe(0);
  });

  it('should create unit with conversionFactorToMl', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 });
    expect(res.status).toBe(201);
    expect(res.body.conversionFactorToMl).toBe(10);
  });

  it('should create unit with null conversionFactorToMl', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Piece', abbreviation: 'pce' });
    expect(res.status).toBe(201);
    expect(res.body.conversionFactorToMl).toBeNull();
  });

  it('should store nameTranslations', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Centilitre', abbreviation: 'cl', nameTranslations: { fr: 'Centilitre' } });
    expect(res.status).toBe(201);
    expect(res.body.nameTranslations).toEqual({ fr: 'Centilitre' });
  });

  it.each([
    ['a list', ['x']],
    ['an unknown language', { de: 'x' }],
  ])(
    'should return 400 and store nothing for nameTranslations as %s',
    async (_label, nameTranslations) => {
      const res = await request
        .post('/api/units')
        .set(authHeader())
        .send({ name: 'Centilitre', abbreviation: 'cl', nameTranslations });
      expect(res.status).toBe(400);
      expect(res.body.details[0].path).toMatch(/^body\.nameTranslations/);
      expect(await prisma.unit.count()).toBe(0);
    },
  );

  it('should leave blank translations out', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({
        name: 'Centilitre',
        abbreviation: 'cl',
        nameTranslations: { fr: 'Centilitre', en: ' ' },
      });
    expect(res.status).toBe(201);
    expect(res.body.nameTranslations).toEqual({ fr: 'Centilitre' });
  });

  it('should return 409 when the abbreviation exists, ignoring case', async () => {
    await seedUnit({ abbreviation: 'cl' });
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Other centilitre', abbreviation: 'CL' });
    expect(res.status).toBe(409);
    expect(await prisma.unit.count()).toBe(1);
  });
});

describe('Plural, abbreviation translations and menu display of a unit (E-69)', () => {
  it('should store the plural, its translations and the translated abbreviations', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({
        name: 'Feuille',
        abbreviation: 'feuille',
        pluralName: ' Feuilles ',
        pluralNameTranslations: { fr: 'Feuilles', en: 'Leaves' },
        abbreviationTranslations: { en: 'leaf', fr: ' ' },
        menuDisplay: 'NAME',
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      pluralName: 'Feuilles',
      pluralNameTranslations: { fr: 'Feuilles', en: 'Leaves' },
      abbreviationTranslations: { en: 'leaf' },
      menuDisplay: 'NAME',
    });
  });

  it.each([
    ['converted to ml', 10, 'ABBREVIATION'],
    ['not converted', null, 'NAME'],
  ])(
    'should write a unit %s on the menu by default as %s',
    async (_label, conversionFactorToMl, menuDisplay) => {
      const res = await request
        .post('/api/units')
        .set(authHeader())
        .send({ name: 'Unit', abbreviation: 'u', conversionFactorToMl });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        menuDisplay,
        pluralName: null,
        pluralNameTranslations: null,
        abbreviationTranslations: null,
      });
    },
  );

  it('should return 400 for an unknown menu display', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Unit', abbreviation: 'u', menuDisplay: 'SYMBOL' });

    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.menuDisplay');
  });

  it('should change the new fields, clear a blank plural and leave absent fields untouched', async () => {
    const unit = await seedUnit({
      name: 'Pièce',
      abbreviation: 'pce',
      conversionFactorToMl: null,
      pluralName: 'Pièces',
      pluralNameTranslations: JSON.stringify({ en: 'Pieces' }),
      abbreviationTranslations: JSON.stringify({ en: 'pc' }),
    });

    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ pluralName: '', menuDisplay: 'NONE' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      pluralName: null,
      pluralNameTranslations: { en: 'Pieces' },
      abbreviationTranslations: { en: 'pc' },
      menuDisplay: 'NONE',
    });

    const cleared = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ pluralNameTranslations: null, abbreviationTranslations: { en: 'piece' } });
    expect(cleared.body).toMatchObject({
      pluralNameTranslations: null,
      abbreviationTranslations: { en: 'piece' },
      menuDisplay: 'NONE',
    });
  });
});

describe('PUT /api/units/:id', () => {
  it('should update unit', async () => {
    const unit = await seedUnit();
    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ name: 'Updated', abbreviation: 'upd' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Updated');
    expect(res.body.abbreviation).toBe('upd');
  });

  it('should update conversionFactorToMl', async () => {
    const unit = await seedUnit({ conversionFactorToMl: 10 });
    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ conversionFactorToMl: 15 });
    expect(res.status).toBe(200);
    expect(res.body.conversionFactorToMl).toBe(15);
  });

  it('should return 400 and keep the unit when conversionFactorToMl is not a number', async () => {
    const unit = await seedUnit({ conversionFactorToMl: 10 });
    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ conversionFactorToMl: 'ten' });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('body.conversionFactorToMl');
    const inDb = await prisma.unit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(inDb.conversionFactorToMl).toBe(10);
  });

  it('should return 409 when taking the abbreviation of another unit', async () => {
    await seedUnit({ name: 'Millilitre', abbreviation: 'ml' });
    const unit = await seedUnit({ abbreviation: 'cl' });
    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ abbreviation: 'ml' });
    expect(res.status).toBe(409);
  });

  it('should keep its own abbreviation', async () => {
    const unit = await seedUnit({ abbreviation: 'cl' });
    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ name: 'Centiliter', abbreviation: 'cl' });
    expect(res.status).toBe(200);
  });

  it('should allow changing only the case of its own abbreviation', async () => {
    const unit = await seedUnit({ abbreviation: 'cl' });
    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ abbreviation: 'CL' });
    expect(res.status).toBe(200);
    expect(await prisma.unit.findMany()).toEqual([{ ...unit, abbreviation: 'CL' }]);
  });
});

describe('DELETE /api/units/:id', () => {
  it('should delete a unit', async () => {
    const unit = await seedUnit();
    const res = await request.delete(`/api/units/${unit.id}`).set(authHeader());
    expect(res.status).toBe(200);
  });

  it('should refuse with 409 and the cocktails, even when forced, while a recipe uses the unit', async () => {
    const unit = await seedUnit();
    const ingredient = await seedIngredient({ name: 'Lime' });
    const cocktail = await seedCocktailUsing('Gimlet', unit.id, [
      { sourceType: 'INGREDIENT', ingredientId: ingredient.id },
    ]);

    const res = await request.delete(`/api/units/${unit.id}?force=true`).set(authHeader());

    expect(res.status).toBe(409);
    expect(res.body.details.cocktails).toEqual([
      { id: cocktail.id, name: 'Gimlet', removedLines: 1 },
    ]);
    expect(await prisma.unit.findUnique({ where: { id: unit.id } })).not.toBeNull();
  });
});

// '\u00E9corce' and its decomposed form look the same: a new value is stored composed (C-65)
const COMPOSED = '\u00E9corce';
const DECOMPOSED = 'e\u0301corce';

describe('Unit names and abbreviations in another Unicode form', () => {
  it('should return 409 for a decomposed abbreviation next to the composed one, or the composed one in upper case', async () => {
    await seedUnit({ abbreviation: COMPOSED });
    const decomposed = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Peel', abbreviation: DECOMPOSED });
    const upperCase = await request
      .post('/api/units')
      .set(authHeader())
      .send({ name: 'Peel', abbreviation: '\u00C9CORCE' });
    expect(decomposed.status).toBe(409);
    expect(upperCase.status).toBe(409);
    expect(await prisma.unit.count()).toBe(1);
  });

  it('should store a new name, abbreviation and translations composed', async () => {
    const res = await request
      .post('/api/units')
      .set(authHeader())
      .send({
        name: 'E\u0301corce',
        abbreviation: DECOMPOSED,
        nameTranslations: { fr: 'E\u0301corce' },
      });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: '\u00C9corce',
      abbreviation: COMPOSED,
      nameTranslations: { fr: '\u00C9corce' },
    });
  });

  it('should keep a stored decomposed value sent back as it is, and compose the values the admin changes', async () => {
    const unit = await seedUnit({ name: 'E\u0301corce', abbreviation: DECOMPOSED });
    const res = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({
        name: 'Ze\u0301ste',
        abbreviation: DECOMPOSED,
        nameTranslations: { fr: 'Ze\u0301ste' },
      });
    expect(res.status).toBe(200);
    expect(await prisma.unit.findUniqueOrThrow({ where: { id: unit.id } })).toMatchObject({
      name: 'Z\u00E9ste',
      abbreviation: DECOMPOSED,
      nameTranslations: JSON.stringify({ fr: 'Z\u00E9ste' }),
    });

    const renamed = await request
      .put(`/api/units/${unit.id}`)
      .set(authHeader())
      .send({ abbreviation: 'ZE\u0301STE' });
    expect(renamed.body.abbreviation).toBe('Z\u00C9STE');
  });

  it('should return 404 for a unit that does not exist', async () => {
    const res = await request.put('/api/units/9999').set(authHeader()).send({ name: 'Zeste' });
    expect(res.status).toBe(404);
  });
});

describe('Unit writes that arrive together', () => {
  const create = (abbreviation: string) =>
    request.post('/api/units').set(authHeader()).send({ name: 'Peel', abbreviation });
  const change = (id: number, abbreviation: string) =>
    request.put(`/api/units/${id}`).set(authHeader()).send({ abbreviation });
  const storedAbbreviations = async () =>
    (await prisma.unit.findMany({ orderBy: { id: 'asc' } })).map(
      ({ abbreviation }) => abbreviation,
    );

  const SAME_ABBREVIATIONS = [
    ['another case', COMPOSED, '\u00C9CORCE'],
    ['a decomposed accent', COMPOSED, DECOMPOSED],
    ['a decomposed accent and another case', DECOMPOSED, '\u00C9CORCE'],
  ] as const;

  it.each(SAME_ABBREVIATIONS)(
    'should create only one of two units whose abbreviations differ by %s',
    async (_label, first, second) => {
      const responses = await sendTogether(prisma, [create(first), create(second)]);

      expect(responses.map(({ status }) => status)).toEqual([201, 409]);
      expect(await storedAbbreviations()).toEqual([COMPOSED]);
    },
  );

  it.each(SAME_ABBREVIATIONS)(
    'should let only the first of a creation and a change take abbreviations that differ by %s',
    async (_label, first, second) => {
      const { id } = await seedUnit({ abbreviation: 'cl' });

      const creationFirst = await sendTogether(prisma, [create(first), change(id, second)]);
      expect(creationFirst.map(({ status }) => status)).toEqual([201, 409]);
      expect(await storedAbbreviations()).toEqual(['cl', COMPOSED]);

      await prisma.unit.delete({ where: { id: creationFirst[0].body.id } });
      const changeFirst = await sendTogether(prisma, [change(id, first), create(second)]);
      expect(changeFirst.map(({ status }) => status)).toEqual([200, 409]);
      expect(await storedAbbreviations()).toEqual([COMPOSED]);
    },
  );

  it.each(SAME_ABBREVIATIONS)(
    'should change only one of two units to abbreviations that differ by %s',
    async (_label, first, second) => {
      const centilitre = await seedUnit({ abbreviation: 'cl' });
      const dash = await seedUnit({ abbreviation: 'dash' });

      const responses = await sendTogether(prisma, [
        change(centilitre.id, first),
        change(dash.id, second),
      ]);

      expect(responses.map(({ status }) => status)).toEqual([200, 409]);
      expect(await storedAbbreviations()).toEqual([COMPOSED, 'dash']);
    },
  );

  // Only the abbreviation is unique (C-07): 'Peel' twice is allowed
  it('should create two units with the same name and different abbreviations', async () => {
    const responses = await sendTogether(prisma, [create('p1'), create('p2')]);

    expect(responses.map(({ status }) => status)).toEqual([201, 201]);
    expect(await storedAbbreviations()).toEqual(['p1', 'p2']);
  });
});
