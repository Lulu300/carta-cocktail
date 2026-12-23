// Measures one menu size in a process and a folder of its own. Started by bench.mjs only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MENU_SLUG, foreignBottleWhere, foreignBottles, menuRows, photoName } from './dataset.mjs';

// gzip_comp_level of frontend/nginx.conf.template
const NGINX_GZIP_LEVEL = 5;
const DISTINCT_PHOTOS = 4;

const { recipes, steps, warmup, samples } = JSON.parse(process.argv[2]);
const dir = process.argv[3];
const databasePath = join(dir, 'performance.db');
const uploadDir = join(dir, 'uploads');

// The launcher is gone, SIGKILL included: do not measure for nobody
const stopWithLauncher = () => {
  console.error('Launcher gone: the worker stops');
  process.exit(1);
};
process.on('disconnect', stopWithLauncher);

// The variables that decide what is measured and where it is written, set here because dotenv
// never overrides one that exists. The others a backend/.env can hold (admin account, port, login
// limit, token lifetime) change neither.
Object.assign(process.env, {
  NODE_ENV: 'production',
  DATABASE_URL: `file:${databasePath}`,
  UPLOAD_DIR: uploadDir,
  JWT_SECRET: randomBytes(32).toString('hex'),
  API_RATE_LIMIT: '1000000000',
  SQLITE_WAL: 'true',
  TRUST_PROXY: '',
  CORS_ORIGIN: '',
  PUBLIC_BASE_URL: '',
  CHECKPOINT_DISABLE: '1',
  PRISMA_HIDE_UPDATE_MESSAGE: '1',
});

const load = createRequire(join(process.cwd(), 'package.json'));

function elapsedMs(start) {
  return performance.now() - start;
}

/** Counts the rows SQLite returns to the driver, by table, during `run` only. */
async function recordReads(statementPrototype, run) {
  const reads = {};
  const { all } = statementPrototype;
  statementPrototype.all = function (...args) {
    const rows = all.apply(this, args);
    const table = /\bFROM [`"]main[`"]\.[`"](\w+)[`"]/.exec(this.source)?.[1] ?? 'other';
    const read = (reads[table] ??= { statements: 0, rows: 0, bytes: 0 });
    read.statements += 1;
    read.rows += rows.length;
    for (const row of rows) for (const value of Object.values(row)) read.bytes += valueBytes(value);
    return rows;
  };
  try {
    await run();
  } finally {
    statementPrototype.all = all;
  }
  return reads;
}

function valueBytes(value) {
  if (value === null) return 0;
  return typeof value === 'string' ? Buffer.byteLength(value) : 8;
}

/** Smooth random colours: a flat picture would weigh next to nothing once compressed. */
async function syntheticPhoto(sharp, seed) {
  const [width, height] = [200, 150];
  let state = seed + 1;
  const pixels = Buffer.alloc(width * height * 3);
  for (let index = 0; index < pixels.length; index++) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    pixels[index] = state >>> 24;
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .resize(1600, 1200)
    .jpeg({ quality: 90 })
    .toBuffer();
}

/** Stores a few photos as an upload does, then copies them under the names of the recipes. */
async function writePhotos({ storeUploadedImage, derivedVariantNames }) {
  const sharp = load('sharp');
  const filesOf = (name) => [name, ...derivedVariantNames(name)];
  const sources = [];
  for (let seed = 0; seed < Math.min(recipes, DISTINCT_PHOTOS); seed++) {
    sources.push(filesOf(await storeUploadedImage(await syntheticPhoto(sharp, seed))));
  }
  const files = [];
  for (let recipe = 0; recipe < recipes; recipe++) {
    const source = sources[recipe % sources.length];
    for (const [index, name] of filesOf(photoName(recipe)).entries()) {
      copyFileSync(join(uploadDir, source[index]), join(uploadDir, name));
      files.push(name);
    }
  }
  return files;
}

async function download(url) {
  const response = await fetch(url);
  const body = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, 200, `${url} answered ${response.status}`);
  return body;
}

/** Bytes received for every photo of the menu, by copy: `.webp`, `-960.webp`… */
async function measureImages(origin, files) {
  const bytes = {};
  for (const name of files) {
    const stem = photoName(0).length - extname(photoName(0)).length;
    const copy = name.slice(stem);
    bytes[copy] = (bytes[copy] ?? 0) + (await download(`${origin}/uploads/${name}`)).length;
  }
  return { photos: recipes, bytes };
}

/** What the recipe lines and steps add to the list, in bytes of JSON. */
function describeResponse(body) {
  const menu = JSON.parse(body);
  assert.equal(JSON.stringify(menu), body.toString(), 'The parts are measured on the same JSON');
  const bytesWithout = (field) =>
    Buffer.byteLength(JSON.stringify(menu, (key, value) => (key === field ? undefined : value)));
  const lines = body.length - bytesWithout('ingredients');
  const instructions = body.length - bytesWithout('instructions');
  return {
    sha256: createHash('sha256').update(body).digest('hex'),
    recipes: menu.cocktails.length,
    available: menu.cocktails.filter(({ cocktail }) => cocktail.available).length,
    bytes: body.length,
    gzipBytes: gzipSync(body, { level: NGINX_GZIP_LEVEL }).length,
    parts: { lines, instructions, rest: body.length - lines - instructions },
  };
}

async function insert(client, rowsByModel) {
  const start = performance.now();
  const rows = {};
  await client.$transaction(async (tx) => {
    for (const [model, data] of Object.entries(rowsByModel)) {
      if (data.length) rows[model] = (await tx[model].createMany({ data })).count;
    }
  });
  return { rows, ms: elapsedMs(start) };
}

async function main() {
  mkdirSync(uploadDir);
  const prismaCli = load.resolve('prisma/build/index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], { stdio: 'pipe' });

  const { prisma, configureSqlite, checkpointWal } = load('./src/lib/prisma');
  const [{ file }] = await prisma.$queryRawUnsafe('PRAGMA database_list');
  assert.equal(realpathSync(file), realpathSync(databasePath), 'Not the throwaway database');
  const journalMode = await configureSqlite();
  const [{ version: sqlite }] = await prisma.$queryRawUnsafe('SELECT sqlite_version() AS version');

  const Database = load('better-sqlite3');
  const probe = new Database(':memory:');
  const statementPrototype = Object.getPrototypeOf(probe.prepare('SELECT 1'));
  probe.close();

  await load('./src/i18n').i18nReady;
  const app = load('./src/app').default;
  const server = createServer(app);
  await new Promise((listening) => server.listen(0, '127.0.0.1', listening));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const menuUrl = `${origin}/api/public/menus/${MENU_SLUG}`;

  const created = await insert(prisma, menuRows(recipes));
  const files = await writePhotos(load('./src/services/cocktail/imageVariants'));
  const images = await measureImages(origin, files);

  let response;
  const measures = [];
  for (const { bottles, back } of steps) {
    await prisma.bottle.deleteMany({ where: foreignBottleWhere });
    const foreign = await insert(prisma, { bottle: foreignBottles(bottles) });
    // Every step then reads from the database file, never from a WAL of its own size
    await checkpointWal();

    if (!response) {
      response = describeResponse(await download(menuUrl));
      // Later responses are only compared with this one: it must be the whole menu
      assert.equal(response.recipes, recipes, 'The first response lacks recipes');
    }
    const check = (body) =>
      assert.equal(
        createHash('sha256').update(body).digest('hex'),
        response.sha256,
        `${recipes} recipes: the response changed with ${bottles} foreign bottles`,
      );
    for (let request = 0; request < warmup; request++) check(await download(menuUrl));
    const timesMs = [];
    for (let request = 0; request < samples; request++) {
      const start = performance.now();
      const body = await download(menuUrl);
      timesMs.push(elapsedMs(start));
      check(body);
    }
    const reads = await recordReads(statementPrototype, async () => check(await download(menuUrl)));
    measures.push({
      bottles,
      back,
      created: { rows: foreign.rows.bottle ?? 0, ms: foreign.ms },
      databaseBytes: statSync(databasePath).size,
      reads,
      timesMs,
    });
  }

  server.closeAllConnections();
  server.close();
  await prisma.$disconnect();
  return { recipes, sqlite, journalMode, created, images, response, measures };
}

const result = await main();
process.send(result, () => {
  process.off('disconnect', stopWithLauncher);
  process.disconnect();
});
