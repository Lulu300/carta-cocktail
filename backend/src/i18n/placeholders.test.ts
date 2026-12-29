import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'node:fs';
import AdmZip from 'adm-zip';
import type { Response } from 'supertest';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  prisma,
  seedCategory,
  seedCocktail,
  seedUnit,
  seedApiToken,
} from '../test/helpers';
import { messageAt, placeholders, type Messages } from '../test/messages';
import { MAX_ACTIVE_API_TOKENS } from '../services/apiTokenService';
import { withBackupArchive } from '../services/backupService';
import { MAX_EXPORT_SELECTION } from '../services/bottleExport';
import { MAX_EMBED_ORIGINS } from '../services/embedOrigins';
import { MAX_ZIP_ENTRY_BYTES } from '../utils/bottlesImport';
import { MAX_IMPORT_BOTTLES, MAX_IMPORT_ROWS } from '../validation/bottleImport';
import en from './en.json';
import fr from './fr.json';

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

type Language = 'en' | 'fr';

const previewBottles = (file: Buffer, filename: string, language: Language) =>
  request
    .post('/api/bottles/import/preview')
    .set(authHeader())
    .set('Accept-Language', language)
    .attach('file', file, filename);

const csvOfRows = (rows: string[]) =>
  Buffer.from(['name,categoryName,capacityMl', ...rows].join('\n'));

const putEmbedOrigins = (embedOrigins: string[], language: Language) =>
  request
    .put('/api/settings')
    .set(authHeader())
    .set('Accept-Language', language)
    .send({ embedOrigins });

function recipeOf(lines: { sourceName: string; unit: object }[]) {
  const ingredients = lines.map((line) => ({ sourceType: 'INGREDIENT', quantity: 1, ...line }));
  return { version: 1, cocktail: { name: 'Imported', ingredients } };
}

function importRecipe(step: 'preview' | 'confirm', body: object, language: Language) {
  return request
    .post(`/api/cocktails/import/${step}`)
    .set(authHeader())
    .set('Accept-Language', language)
    .send(body);
}

/** Each case makes the real code throw the error of one message that has placeholders. */
const CASES: Record<string, (language: Language) => Promise<Response>> = {
  'errors.backupForeignKeyViolations': async (language) => {
    await prisma.$executeRaw`PRAGMA foreign_keys = OFF`;
    try {
      await seedCategory({ type: 'MISSING' });
    } finally {
      await prisma.$executeRaw`PRAGMA foreign_keys = ON`;
    }
    let archive!: Buffer;
    await withBackupArchive(new AbortController().signal, async (file) => {
      archive = fs.readFileSync(file);
    });
    await prisma.category.deleteMany();
    return request
      .post('/api/backup/import')
      .set(authHeader())
      .set('Accept-Language', language)
      .attach('backup', archive, 'backup.zip');
  },
  'errors.backupMissingPhotos': async (language) => {
    await seedCocktail({ imagePath: 'missing.jpg' });
    return request.get('/api/backup/export').set(authHeader()).set('Accept-Language', language);
  },
  'errors.embedOrigin.notAnOrigin': (language) => putEmbedOrigins(['bar.example'], language),
  'errors.embedOrigin.wildcard': (language) => putEmbedOrigins(['https://*.example'], language),
  'errors.embedOrigin.insecure': (language) => putEmbedOrigins(['http://bar.example'], language),
  'errors.embedOrigin.tooMany': (language) =>
    putEmbedOrigins(
      Array.from({ length: MAX_EMBED_ORIGINS + 1 }, (_, i) => `https://site${i}.example`),
      language,
    ),
  'errors.import.malformedHeader': (language) => {
    const zip = new AdmZip();
    zip.addFile('bottles.csv', Buffer.from('name,capacityMl\nHavana,700'));
    zip.addFile('categories.csv', Buffer.from('"name,type\nRhum,SPIRIT'));
    return previewBottles(zip.toBuffer(), 'bottles.zip', language);
  },
  'errors.import.zipEntryTooLarge': (language) => {
    // Uniform filling compresses to a few KB, under the limit of the upload
    const zip = new AdmZip();
    zip.addFile('bottles.csv', Buffer.alloc(MAX_ZIP_ENTRY_BYTES + 1, ' '));
    return previewBottles(zip.toBuffer(), 'bottles.zip', language);
  },
  'errors.import.tooManyRows': (language) => {
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `Bottle ${i},Rhum,700`);
    return previewBottles(csvOfRows(rows), 'bottles.csv', language);
  },
  'errors.import.tooManyBottles': (language) => {
    // A row stands for up to 50 identical bottles: enough rows to go over the total
    const rowCount = Math.ceil(MAX_IMPORT_BOTTLES / 50) + 1;
    const rows = Array.from({ length: rowCount }, (_, i) => `Bottle ${i},Rhum,700,50`);
    return previewBottles(
      Buffer.from(['name,categoryName,capacityMl,quantity', ...rows].join('\n')),
      'bottles.csv',
      language,
    );
  },
  'errors.bottleSelectionTooLarge': (language) =>
    request
      .post('/api/bottles/export')
      .set(authHeader())
      .set('Accept-Language', language)
      .send({
        ids: Array.from({ length: MAX_EXPORT_SELECTION + 1 }, (_, i) => i + 1),
        stockVersion: 'any',
      }),
  'errors.apiTokenLimit': async (language) => {
    for (let index = 0; index < MAX_ACTIVE_API_TOKENS; index++) await seedApiToken();
    return request
      .post('/api/api-tokens')
      .set(authHeader())
      .set('Accept-Language', language)
      .send({ name: 'One too many' });
  },
  'errors.ambiguousCategoryName': async (language) => {
    await seedCategory({ name: 'Rum' });
    await seedCategory({ name: 'RUM' });
    return request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .set('Accept-Language', language)
      .send({
        payload: { version: 1, bottles: [], categories: [] },
        resolutions: { categories: { rum: { action: 'create', data: { name: 'rum' } } } },
      });
  },
  'errors.ambiguousUnitAbbreviation': async (language) => {
    await seedUnit({ name: 'Upper', abbreviation: 'CL' });
    await seedUnit({ name: 'Mixed', abbreviation: 'Cl' });
    const unit = { name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 };
    const recipe = {
      version: 1,
      cocktail: {
        name: 'Imported',
        ingredients: [{ sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 1, unit }],
        instructions: [{ text: 'Shake' }],
      },
    };
    return request
      .post('/api/cocktails/import/confirm')
      .set(authHeader())
      .set('Accept-Language', language)
      .send({
        recipe,
        resolutions: { units: { cl: { action: 'create', data: unit } } },
      });
  },
  'errors.importIngredientSpellings': (language) =>
    importRecipe(
      'confirm',
      {
        recipe: recipeOf([
          { sourceName: 'Lime', unit: { abbreviation: 'cl' } },
          { sourceName: 'lime', unit: { abbreviation: 'cl' } },
        ]),
        resolutions: { ingredients: { lime: { action: 'create', data: { name: 'lime' } } } },
      },
      language,
    ),
  'errors.importConflictingChoices': (language) =>
    importRecipe(
      'confirm',
      {
        recipe: recipeOf([
          { sourceName: 'Lime', unit: { abbreviation: 'CL' } },
          { sourceName: 'Mint', unit: { abbreviation: 'Cl' } },
        ]),
        resolutions: { units: { CL: { action: 'skip' }, Cl: { action: 'create', data: {} } } },
      },
      language,
    ),
  'errors.importUnitCollision': (language) =>
    importRecipe(
      'preview',
      recipeOf([
        { sourceName: 'Lime', unit: { abbreviation: 'CL', conversionFactorToMl: 10 } },
        { sourceName: 'Mint', unit: { abbreviation: 'Cl', conversionFactorToMl: 100 } },
      ]),
      language,
    ),
};

/** Every key of a message tree that holds a message with a placeholder. */
function keysWithPlaceholders(messages: Messages, prefix = ''): string[] {
  return Object.entries(messages).flatMap(([name, value]) => {
    const key = prefix + name;
    if (typeof value === 'string') return placeholders(value).length > 0 ? [key] : [];
    return keysWithPlaceholders(value, `${key}.`);
  });
}

describe('messages with placeholders', () => {
  it('has a case for every message with a placeholder', () => {
    expect(Object.keys(CASES).sort()).toEqual(keysWithPlaceholders(en).sort());
  });

  describe.each(Object.entries(CASES))('%s', (key, raise) => {
    it.each([
      ['en', en],
      ['fr', fr],
    ] as [Language, Messages][])(
      'receives a value for each placeholder, in %s',
      async (language, messages) => {
        const res = await raise(language);

        expect(res.status).toBeGreaterThanOrEqual(400);
        // The details are the values the error carries for the placeholders
        const given = Object.keys(res.body.details ?? {});
        expect(given).toEqual(expect.arrayContaining(placeholders(messageAt(messages, key)!)));
        // An absent value is rendered "NaN" with a number format, and left as is without one
        expect(res.body.error).not.toMatch(/NaN|{{/);
      },
    );
  });
});
