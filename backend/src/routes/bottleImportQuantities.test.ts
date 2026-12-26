import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import AdmZip from 'adm-zip';
import {
  authHeader,
  cleanDatabase,
  prisma,
  request,
  responseBytes,
  seedBottle,
  seedCategory,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { BottleImportPreviewResponse, MAX_IMPORT_CONFIRM_BYTES } from '../validation/bottleImport';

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

// What GET /api/bottles/export wrote before C-111, one row for 60 identical bottles. Frozen: such
// files are still on the disks of the admins, whatever the export writes today.
const OLD_JSON =
  '{"version":1,"exportedAt":"2026-12-26T21:05:29.764Z","categories":[{"name":"Bières","type":"BEER","desiredStock":24,"minimumPercent":20,"nameTranslations":{"fr":"Bières","en":"Beers"}},{"name":"Rhum","type":"SPIRIT","desiredStock":2,"minimumPercent":30,"nameTranslations":null}],"bottles":[{"name":"Ambrée","categoryName":"Bières","capacityMl":330,"remainingPercent":100,"alcoholPercentage":null,"purchasePrice":null,"location":null,"openedAt":null,"isApero":false,"isDigestif":false,"quantity":2},{"name":"Blonde \\"Été\\"","categoryName":"Bières","capacityMl":330,"remainingPercent":80,"alcoholPercentage":5.2,"purchasePrice":1.5,"location":"Cave, étagère 3","openedAt":"2026-03-12T00:00:00.000Z","isApero":true,"isDigestif":true,"quantity":60},{"name":"Vieux","categoryName":"Rhum","capacityMl":700,"remainingPercent":100,"alcoholPercentage":null,"purchasePrice":null,"location":null,"openedAt":null,"isApero":false,"isDigestif":false,"quantity":1}]}';
const OLD_CSV = [
  '\uFEFFname,categoryName,categoryType,capacityMl,quantity,remainingPercent,alcoholPercentage,purchasePrice,location,openedAt,isApero,isDigestif',
  'Ambrée,Bières,BEER,330,2,100,,,,,false,false',
  '"Blonde ""Été""",Bières,BEER,330,60,80,5.2,1.5,"Cave, étagère 3",2026-03-12T00:00:00.000Z,true,true',
  'Vieux,Rhum,SPIRIT,700,1,100,,,,,false,false',
  '',
].join('\n');

const PLAIN = {
  remainingPercent: 100,
  alcoholPercentage: null,
  purchasePrice: null,
  location: null,
  openedAt: null,
  isApero: false,
  isDigestif: false,
};
const AMBER = { ...PLAIN, name: 'Ambrée', capacityMl: 330 };
const BLOND = {
  name: 'Blonde "Été"',
  capacityMl: 330,
  remainingPercent: 80,
  alcoholPercentage: 5.2,
  purchasePrice: 1.5,
  location: 'Cave, étagère 3',
  openedAt: new Date('2026-03-12T00:00:00.000Z'),
  isApero: true,
  isDigestif: true,
};
const OLD_RUM = { ...PLAIN, name: 'Vieux', capacityMl: 700 };

/** The stock of the frozen files, with `blondCount` bottles in its large group. */
async function seedStock(blondCount: number) {
  await prisma.categoryType.create({ data: { name: 'BEER', color: 'amber' } });
  const beers = await seedCategory({
    name: 'Bières',
    type: 'BEER',
    desiredStock: 24,
    minimumPercent: 20,
    nameTranslations: '{"fr":"Bières","en":"Beers"}',
  });
  const rums = await seedCategory({ name: 'Rhum', desiredStock: 2, minimumPercent: 30 });
  await prisma.bottle.createMany({
    data: [
      ...Array.from({ length: 2 }, () => ({ ...AMBER, categoryId: beers.id })),
      ...Array.from({ length: blondCount }, () => ({ ...BLOND, categoryId: beers.id })),
      { ...OLD_RUM, categoryId: rums.id },
    ],
  });
}

/** Every bottle in the order of its creation, with every field an export carries. */
async function storedBottles() {
  const bottles = await prisma.bottle.findMany({
    omit: { id: true, createdAt: true, categoryId: true },
    include: { category: { select: { name: true } } },
    orderBy: { id: 'asc' },
  });
  return bottles.map(({ category, ...bottle }) => ({ ...bottle, categoryName: category.name }));
}

function zipOf(entries: Record<string, string | Buffer>): Buffer {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(entries)) zip.addFile(name, Buffer.from(content));
  return zip.toBuffer();
}

function sendPreview(file: Buffer | string, filename: string, language = 'en') {
  return request
    .post('/api/bottles/import/preview')
    .set(authHeader())
    .set('Accept-Language', language)
    .attach('file', Buffer.from(file), filename);
}

async function preview(file: Buffer | string, filename: string) {
  const res = await sendPreview(file, filename);
  expect(res.status).toBe(200);
  return BottleImportPreviewResponse.parse(res.body);
}

type Preview = Awaited<ReturnType<typeof preview>>;

/**
 * The body the assistant sends: the payload whole, and a choice for each category and each row,
 * the ones it makes by itself unless `changes` gives another for a row.
 */
function confirmationBody({ payload, categories, bottles }: Preview, changes: object = {}): string {
  return JSON.stringify({
    payload,
    resolutions: {
      categories: Object.fromEntries(
        categories.map(({ ref, existingMatch }) => [
          ref.name,
          existingMatch
            ? { action: 'use_existing', existingId: existingMatch.id }
            : { action: 'create', data: ref },
        ]),
      ),
      bottles: {
        ...bottles.map(({ ref }) => ({ action: 'import', categoryName: ref.categoryName })),
        ...changes,
      },
    },
  });
}

async function sendConfirmation(body: string) {
  const res = await request
    .post('/api/bottles/import/confirm')
    .set(authHeader())
    .set('Content-Type', 'application/json')
    .send(body);
  expect(res.status).toBe(201);
  return res.body;
}

const confirm = (read: Preview, changes?: object) =>
  sendConfirmation(confirmationBody(read, changes));

function quantities({ payload }: Preview): number[] {
  return payload.bottles.map((row) => row.quantity);
}

/** The bytes of a file the API exports, as a client saves them. */
async function exportedFile(route: 'GET' | 'POST', format: Format): Promise<Buffer> {
  const list = await request.get('/api/bottles').set(authHeader()).expect(200);
  const sent =
    route === 'GET'
      ? request.get(`/api/bottles/export?format=${format}`)
      : request.post('/api/bottles/export').send({
          ids: list.body.map((bottle: { id: number }) => bottle.id),
          stockVersion: list.headers['x-stock-version'],
          format,
        });
  return responseBytes(sent.set(authHeader()));
}

describe('files GET /api/bottles/export wrote with a row of 60 bottles', () => {
  it.each<[string, string, Buffer | string]>([
    ['JSON', 'bottles.json', OLD_JSON],
    ['CSV', 'bottles.csv', OLD_CSV],
    ['ZIP of the JSON', 'bottles.zip', zipOf({ 'bottles.json': OLD_JSON })],
    ['ZIP of the CSV', 'bottles.zip', zipOf({ 'bottles.csv': OLD_CSV })],
  ])('should import every bottle, in the order of the file, from %s', async (_case, name, file) => {
    const read = await preview(file, name);

    expect(read.errors).toEqual([]);
    expect(read.payload.bottles.map((row) => [row.name, row.quantity])).toEqual([
      ['Ambrée', 2],
      ['Blonde "Été"', 50],
      ['Blonde "Été"', 10],
      ['Vieux', 1],
    ]);
    // Nothing but the quantity tells the two rows apart
    const [, first, second] = read.payload.bottles;
    expect({ ...second, quantity: 50 }).toEqual(first);
    expect(read.bottles.map(({ ref }) => ref)).toEqual(read.payload.bottles);

    expect(await confirm(read)).toMatchObject({ created: { bottles: 63 } });
    expect(await storedBottles()).toEqual([
      ...Array.from({ length: 2 }, () => ({ ...AMBER, categoryName: 'Bières' })),
      ...Array.from({ length: 60 }, () => ({ ...BLOND, categoryName: 'Bières' })),
      { ...OLD_RUM, categoryName: 'Rhum' },
    ]);
  });
});

describe('a ZIP with categories.csv and a row of 60 bottles', () => {
  it('should create the rows in the category categories.csv describes', async () => {
    const categories = [
      'name,type,desiredStock,minimumPercent,nameTranslations',
      'Bières,BEER,24,20,"{""fr"":""Bières"",""en"":""Beers""}"',
    ].join('\n');

    const read = await preview(
      zipOf({ 'bottles.csv': OLD_CSV, 'categories.csv': categories }),
      'bottles.zip',
    );

    expect(quantities(read)).toEqual([2, 50, 10, 1]);
    expect(await confirm(read)).toMatchObject({ created: { bottles: 63 } });
    const beers = await prisma.category.findFirstOrThrow({
      where: { name: 'Bières' },
      include: { _count: { select: { bottles: true } } },
    });
    expect(beers).toMatchObject({
      type: 'BEER',
      desiredStock: 24,
      minimumPercent: 20,
      nameTranslations: '{"fr":"Bières","en":"Beers"}',
      _count: { bottles: 62 },
    });
  });
});

describe('files GET /api/bottles/export writes now', () => {
  it('should only differ from the old ones by the rows of the large group', async () => {
    await seedStock(60);

    const json = JSON.parse((await exportedFile('GET', 'json')).toString());
    const old = JSON.parse(OLD_JSON);
    const [amber, blond, rum] = old.bottles;
    expect(json).toEqual({
      ...old,
      exportedAt: expect.any(String),
      bottles: [amber, { ...blond, quantity: 50 }, { ...blond, quantity: 10 }, rum],
    });
    expect(Object.keys(json.bottles[1])).toEqual(Object.keys(blond));

    const [header, amberLine, blondLine, ...rest] = OLD_CSV.split('\n');
    expect((await exportedFile('GET', 'csv')).toString()).toBe(
      [
        header,
        amberLine,
        blondLine!.replace(',60,', ',50,'),
        blondLine!.replace(',60,', ',10,'),
        ...rest,
      ].join('\n'),
    );
  });
});

describe.each(['GET', 'POST'] as const)('round trip of the file of %s', (route) => {
  describe.each(FORMATS)('in %s', (format) => {
    it.each([
      [50, [50]],
      [51, [50, 1]],
      [60, [50, 10]],
      [100, [50, 50]],
      [101, [50, 50, 1]],
      // With the three other bottles, exactly the most one file can import
      [1997, [...Array<number>(39).fill(50), 47]],
    ])('should give back a stock with %i identical bottles', async (count, rows) => {
      await seedStock(count);
      const before = await storedBottles();

      const file = await exportedFile(route, format);
      const read = await preview(file, `bottles.${format}`);
      await prisma.bottle.deleteMany();
      await confirm(read);

      expect(quantities(read)).toEqual([2, ...rows, 1]);
      expect(await storedBottles()).toEqual(before);
    });

    it('should refuse the file of 2,001 bottles whole', async () => {
      await seedStock(1998);

      const res = await sendPreview(await exportedFile(route, format), `bottles.${format}`);

      expect(res.status).toBe(400);
      expect(res.body.details).toEqual({ code: 'tooManyBottles', max: 2000 });
    });
  });
});

describe('the most bottles one file can import', () => {
  /** A file with one row per quantity, written by hand: no export takes part. */
  const FILES: [string, string, (rows: (number | string)[]) => Buffer | string][] = [
    ['JSON', 'bottles.json', jsonOf],
    ['CSV', 'bottles.csv', csvOf],
    ['ZIP', 'bottles.zip', (rows) => zipOf({ 'bottles.csv': csvOf(rows) })],
  ];

  function jsonOf(rows: (number | string)[]): string {
    const bottles = rows.map(
      (quantity, i) =>
        `{"name":"Bottle ${i}","categoryName":"Rhum","capacityMl":700,"quantity":${quantity}}`,
    );
    return `{"version":1,"categories":[],"bottles":[${bottles.join(',')}]}`;
  }

  function csvOf(rows: (number | string)[]): string {
    return [
      'name,categoryName,capacityMl,quantity',
      ...rows.map((quantity, i) => `Bottle ${i},Rhum,700,${quantity}`),
    ].join('\n');
  }

  const groups = (count: number, quantity: number) => Array<number>(count).fill(quantity);

  describe.each(FILES)('%s', (_format, filename, fileOf) => {
    it.each([
      ['one row', [2000]],
      ['groups of 60', [...groups(33, 60), 20]],
      ['rows of 50', groups(40, 50)],
    ])('should import 2,000 bottles in %s', async (_case, rows) => {
      await seedCategory({ name: 'Rhum' });

      const read = await preview(fileOf(rows), filename);

      expect(Math.max(...quantities(read))).toBe(50);
      expect(await confirm(read)).toMatchObject({ created: { bottles: 2000 } });
      expect(await prisma.bottle.count()).toBe(2000);
    });

    it.each<[string, (number | string)[]]>([
      ['2,001 bottles in one row', [2001]],
      ['2,001 bottles in groups of 60', [...groups(33, 60), 21]],
      ['2,001 bottles in rows of 50', [...groups(40, 50), 1]],
      ['2,400 bottles in groups of 60', groups(40, 60)],
      // Making the rows of such a quantity would never end: the total is checked first
      ['a quantity out of all proportion', ['1e300']],
      ['a quantity read as infinite', ['1e999']],
    ])('should refuse %s in both languages, and change nothing', async (_case, rows) => {
      await seedBottle({ name: 'In stock' });
      const before = await storedBottles();

      const answers = [];
      for (const language of ['fr', 'en']) {
        const res = await sendPreview(fileOf(rows), filename, language);
        expect(res.status).toBe(400);
        expect(res.body.details).toEqual({ code: 'tooManyBottles', max: 2000 });
        answers.push(res.body.error.replace(/\s/g, ' '));
      }

      expect(answers).toEqual([
        "L'import créerait plus de 2 000 bouteilles : répartissez-le en plusieurs imports",
        'The import would create more than 2,000 bottles: split it into several imports',
      ]);
      expect(await storedBottles()).toEqual(before);
    });
  });
});

describe('rows too heavy for the confirmation', () => {
  /** A group of 60 bottles, two rows once cut, with a text of `length` characters, then one bottle. */
  const fileWith = (length: number) =>
    JSON.stringify({
      version: 1,
      bottles: [
        {
          name: 'Havana',
          categoryName: 'Rhum',
          capacityMl: 700,
          quantity: 60,
          location: 'x'.repeat(length),
        },
        { name: 'Agricole', categoryName: 'Rhum', capacityMl: 500 },
      ],
    });
  const HALF = MAX_IMPORT_CONFIRM_BYTES / 2;

  it('should refuse the file on preview, in both languages, and change nothing', async () => {
    await seedBottle({ name: 'In stock' });
    const before = await storedBottles();

    for (const [language, error] of [
      ['fr', 'Le fichier ou la requête est trop volumineux'],
      ['en', 'The file or request is too large'],
    ]) {
      const res = await sendPreview(fileWith(HALF), 'bottles.json', language);
      expect(res.status).toBe(413);
      expect(res.body).toEqual({ error });
    }

    expect(await storedBottles()).toEqual(before);
  });

  it('should confirm a body just under the limit, which holds the skipped rows too', async () => {
    await seedCategory({ name: 'Rhum' });

    // Room for the other fields, the category and the choices
    const read = await preview(fileWith(HALF - 1000), 'bottles.json');
    expect(quantities(read)).toEqual([50, 10, 1]);
    // Skipped, so that the test does not store the long text 60 times: the body keeps it whole
    const body = confirmationBody(read, { 0: { action: 'skip' }, 1: { action: 'skip' } });

    const room = MAX_IMPORT_CONFIRM_BYTES - Buffer.byteLength(body);
    expect(room).toBeGreaterThanOrEqual(0);
    expect(room).toBeLessThan(2000);
    expect(await sendConfirmation(body)).toEqual({
      created: { bottles: 1 },
      duplicatesCreated: 0,
      skippedNoCategory: 0,
    });
    expect(await storedBottles()).toEqual([
      { ...PLAIN, name: 'Agricole', capacityMl: 500, categoryName: 'Rhum' },
    ]);
  });
});

describe('choices of the assistant on the rows of a large group', () => {
  it('should follow each row, and errors and warnings the line of the file', async () => {
    const rum = await seedCategory({ name: 'Rhum' });
    const gin = await seedCategory({ name: 'Gin' });
    await seedBottle({ name: 'Known', categoryId: rum.id, capacityMl: 700 });
    const row = (fields: object) => ({ categoryName: 'Rhum', capacityMl: 700, ...fields });
    const file = JSON.stringify({
      version: 1,
      categories: [],
      bottles: [
        row({ name: 'Known', quantity: 60 }),
        row({ name: 'Broken', capacityMl: 0, quantity: 60 }),
        row({ name: 'Two\nlines', categoryName: '', quantity: 101 }),
        row({ name: 'Last' }),
      ],
    });

    const read = await preview(file, 'bottles.json');

    expect(read.errors).toMatchObject([{ line: 2, field: 'capacityMl', rowName: 'Broken' }]);
    // Once for the line, not once per row made of it
    expect(read.warnings).toEqual([
      { source: 'bottles', line: 3, field: 'name', code: 'lineBreak' },
    ]);
    expect(
      read.bottles.map((entry) => [
        entry.ref.name,
        entry.ref.quantity,
        entry.potentialDuplicates.length,
        entry.needsCategory,
      ]),
    ).toEqual([
      ['Known', 50, 1, false],
      ['Known', 10, 1, false],
      ['Two\nlines', 50, 0, true],
      ['Two\nlines', 50, 0, true],
      ['Two\nlines', 1, 0, true],
      ['Last', 1, 0, false],
    ]);

    const result = await confirm(read, {
      0: { action: 'skip' },
      2: { action: 'import', categoryId: gin.id },
      3: { action: 'import', categoryName: 'Rhum' },
      // 4: the choice of the assistant, left out for want of a category
    });

    expect(result).toEqual({
      created: { bottles: 111 },
      duplicatesCreated: 10,
      skippedNoCategory: 1,
    });
    const created = (await storedBottles()).slice(1);
    expect(created.map((bottle) => [bottle.name, bottle.categoryName])).toEqual([
      ...Array.from({ length: 10 }, () => ['Known', 'Rhum']),
      ...Array.from({ length: 50 }, () => ['Two\nlines', 'Gin']),
      ...Array.from({ length: 50 }, () => ['Two\nlines', 'Rhum']),
      ['Last', 'Rhum'],
    ]);
  });
});

describe('rows of more than 50 bottles sent straight to the API', () => {
  it('should still be refused by the confirmation and by the form', async () => {
    const { id: categoryId } = await seedCategory({ name: 'Rhum' });
    const row = { name: 'Havana', capacityMl: 700, quantity: 51 };

    const confirmation = await request
      .post('/api/bottles/import/confirm')
      .set(authHeader())
      .send({ payload: { version: 1, bottles: [{ ...row, categoryName: 'Rhum' }] } });
    const form = await request
      .post('/api/bottles')
      .set(authHeader())
      .send({ ...row, categoryId });

    expect(confirmation.status).toBe(400);
    expect(confirmation.body.details).toMatchObject([{ path: 'body.payload.bottles.0.quantity' }]);
    expect(form.status).toBe(400);
    expect(await prisma.bottle.count()).toBe(0);
  });
});
