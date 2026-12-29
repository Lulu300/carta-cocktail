import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'crypto';
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';
import sharp from 'sharp';
import type { PrismaClient } from '../generated/prisma/client';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  seedIngredient,
  seedBottle,
  seedCocktail,
  seedCocktailUsing,
  seedCategory,
  seedMenu,
  addCocktailToMenu,
  prisma,
  request,
  authHeader,
  getAuthToken,
  listenWithShortTimeouts,
  listenOnLoopback,
  seedAppState,
  expectContract,
  seedApiToken,
  seedUnit,
} from '../test/helpers';
import app from '../app';
import { configureSqlite, createPrismaClient, serveWithoutLockWait } from '../lib/prisma';
import { resetRateLimits } from '../middleware/rateLimit';
import { PRISMA_DIR, resolveDatabasePath } from '../lib/databasePath';
import en from '../i18n/en.json';
import fr from '../i18n/fr.json';
import { config } from '../config';
import { MAX_IMAGE_BYTES } from '../services/cocktail/cocktailImage';
import {
  beginExport,
  latestAppMigration,
  restoreBackup,
  withBackupArchive,
} from '../services/backupService';
import { ApiError } from '../validation/errors';
import { BACKUP_LIMITS, BackupBudget, BackupRestoreResult } from '../validation/backup';
import {
  applySessionFloor,
  hasTokenVersionColumn,
  sessionFloorPath,
  writeSessionFloor,
} from '../services/sessionFloor';
import { recordStartup } from '../services/upgradeNoticeService';
import { UPLOADS_STAGING_PREFIX } from '../services/photoInventory';
import * as availability from '../services/availabilityService';
import { requireAccess, restoreInProgress, writesPaused } from '../services/maintenance';
import * as restoreCopies from '../services/restoreCopies';
import {
  backfillImageVariants,
  canDecodeStoredPhoto,
  derivedVariantNames,
  MAX_INPUT_PIXELS,
  previewImageName,
  storeUploadedImage,
} from '../services/cocktail/imageVariants';
import { gate, type Hold } from '../test/gate';
import { expectDocumentedResponse } from '../test/documentedResponse';
import { withDatabaseLock } from '../test/databaseLock';
import { listLocalMigrations } from '../bootstrap/migrationState';
import { MIGRATIONS_TABLE, migrationScript } from '../test/migrationReplay';
import { holdNextAuthentication } from '../test/restore';
import { testImage, uploadedFile, writeStoredPhoto } from '../test/images';
import { removeSuiteUploadDir } from '../test/uploadDir';
import { foldSpelling, volumeFolds } from '../test/volume';

const dbPath = resolveDatabasePath();
const preRestoreDir = path.join(path.dirname(dbPath), 'backups');
const isRoot = process.getuid?.() === 0;

/** Header of a session opened now: a restore revokes the older ones by raising the admin's token version. */
async function currentSessionHeader(): Promise<{ Authorization: string }> {
  const { tokenVersion } = await prisma.user.findUniqueOrThrow({ where: { id: 1 } });
  return { Authorization: `Bearer ${getAuthToken(1, { tokenVersion })}` };
}

/** Downloads a backup, keeping the zip as a Buffer instead of letting supertest parse it. */
async function requestExport(headers: Record<string, string> = {}) {
  return request
    .get('/api/backup/export')
    .set({ ...(await currentSessionHeader()), ...headers })
    .buffer(true)
    .parse((response, callback) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => callback(null, Buffer.concat(chunks)));
    });
}

async function exportBackup(): Promise<Buffer> {
  const res = await requestExport();
  expect(res.status).toBe(200);
  return res.body as Buffer;
}

async function importBackup(backup: Buffer, language = 'en') {
  return request
    .post('/api/backup/import')
    .set(await currentSessionHeader())
    .set('Accept-Language', language)
    .attach('backup', backup, 'backup.zip');
}

/** Direct service tests need a real ZIP without an HTTP export lock still awaiting response close. */
function withBackupFile(use: (zipPath: string) => Promise<void>): Promise<void> {
  return withBackupArchive(new AbortController().signal, use);
}

function zipWith(files: Record<string, string | Buffer>): Buffer {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content));
  return zip.toBuffer();
}

/** Adds (or replaces) entries in an existing backup. */
function withEntries(backup: Buffer, files: Record<string, string>): Buffer {
  const zip = new AdmZip(backup);
  for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content));
  return zip.toBuffer();
}

/** Rewrites the uncompressed size the central directory announces for every entry. */
function withClaimedSize(backup: Buffer, size: number): Buffer {
  const patched = Buffer.from(backup);
  const centralHeader = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  for (
    let offset = patched.indexOf(centralHeader);
    offset !== -1;
    offset = patched.indexOf(centralHeader, offset + 4)
  ) {
    patched.writeUInt32LE(size, offset + 24);
  }
  return patched;
}

interface EntryHeader {
  nameAt: number;
  crcAt: number;
}

/** Calls `patch` on the local and central headers of an entry, in a copy of the zip. */
function patchEntryHeaders(
  backup: Buffer,
  entryName: string,
  patch: (zip: Buffer, header: EntryHeader) => void,
): Buffer {
  const patched = Buffer.from(backup);
  const layouts = [
    { signature: [0x50, 0x4b, 0x03, 0x04], nameLengthAt: 26, nameAt: 30, crcAt: 14 },
    { signature: [0x50, 0x4b, 0x01, 0x02], nameLengthAt: 28, nameAt: 46, crcAt: 16 },
  ];
  for (const { signature, nameLengthAt, nameAt, crcAt } of layouts) {
    const marker = Buffer.from(signature);
    for (
      let offset = patched.indexOf(marker);
      offset !== -1;
      offset = patched.indexOf(marker, offset + 4)
    ) {
      const nameLength = patched.readUInt16LE(offset + nameLengthAt);
      const name = patched.subarray(offset + nameAt, offset + nameAt + nameLength).toString('utf8');
      if (name === entryName) patch(patched, { nameAt: offset + nameAt, crcAt: offset + crcAt });
    }
  }
  return patched;
}

/** Breaks the CRC an entry announces, so inflating it fails. */
function withBadCrc(backup: Buffer, entryName: string): Buffer {
  return patchEntryHeaders(backup, entryName, (zip, { crcAt }) => {
    zip.writeUInt32LE((zip.readUInt32LE(crcAt) ^ 0xffffffff) >>> 0, crcAt);
  });
}

/** Renames an entry in place (same length), for names adm-zip would sanitize when adding a file. */
function withRawEntryName(backup: Buffer, entryName: string, rawName: string): Buffer {
  return patchEntryHeaders(backup, entryName, (zip, { nameAt }) => {
    zip.write(rawName, nameAt, 'utf8');
  });
}

/**
 * Opens `bytes` (a new database when omitted) with its own client, as a restore
 * on another machine would, then returns what `use` returned and the file's bytes.
 */
async function withDatabaseFile<T>(
  bytes: Buffer | undefined,
  use: (client: PrismaClient) => Promise<T>,
): Promise<{ result: T; bytes: Buffer }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-backup-'));
  const file = path.join(dir, 'database.db');
  if (bytes) fs.writeFileSync(file, bytes);
  const client = createPrismaClient(`file:${file}`);
  try {
    const result = await use(client);
    await client.$disconnect();
    return { result, bytes: fs.readFileSync(file) };
  } finally {
    await client.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function runStatements(client: PrismaClient, sql: string[]): Promise<void> {
  for (const statement of sql) await client.$executeRawUnsafe(statement);
}

// Keep all application tables and make integrity_check return a diagnostic row.
const breakIntegrity = [
  'CREATE TABLE Checked (value INTEGER CHECK (value > 0))',
  'PRAGMA ignore_check_constraints = ON',
  'INSERT INTO Checked VALUES (0)',
];

/** Writes a SQLite database made by `sql` and returns its bytes. */
async function sqliteFileWith(sql: string[]): Promise<Buffer> {
  return (await withDatabaseFile(undefined, (client) => runStatements(client, sql))).bytes;
}

/** Runs `sql` on the database of a backup, for instance to give it the schema of an older version. */
async function withDatabaseChanged(backup: Buffer, sql: string[]): Promise<Buffer> {
  const zip = new AdmZip(backup);
  const { bytes } = await withDatabaseFile(zip.getEntry('database.db')!.getData(), (client) =>
    runStatements(client, sql),
  );
  zip.updateFile('database.db', bytes);
  return zip.toBuffer();
}

async function ingredientNamesInBackup(backup: Buffer): Promise<string[]> {
  const databaseBytes = new AdmZip(backup).getEntry('database.db')!.getData();
  const { result } = await withDatabaseFile(databaseBytes, (client) =>
    client.ingredient.findMany({ orderBy: { name: 'asc' } }),
  );
  return result.map((ingredient) => ingredient.name);
}

async function ingredientNames(): Promise<string[]> {
  const ingredients = await prisma.ingredient.findMany({ orderBy: { name: 'asc' } });
  return ingredients.map((ingredient) => ingredient.name);
}

async function cocktailNames(): Promise<string[]> {
  const cocktails = await prisma.cocktail.findMany({ orderBy: { name: 'asc' } });
  return cocktails.map((cocktail) => cocktail.name);
}

const migrationNames = listLocalMigrations(path.join(PRISMA_DIR, 'migrations'));

/** Marks the live database as migrated up to `migrationName`, as `prisma migrate deploy` would. */
async function recordMigration(migrationName: string): Promise<void> {
  await prisma.$executeRawUnsafe(MIGRATIONS_TABLE);
  for (const name of [...migrationNames.filter((item) => item < migrationName), migrationName]) {
    await prisma.$executeRaw`INSERT INTO _prisma_migrations
      (id, checksum, migration_name, finished_at, applied_steps_count)
      VALUES (${name}, 'test', ${name}, CURRENT_TIMESTAMP, 1)`;
  }
}

function uploadDirContent(): string[] {
  return fs.readdirSync(config.uploadDir).sort();
}

function emptyUploadDir(): void {
  removeSuiteUploadDir(config.uploadDir);
  fs.mkdirSync(config.uploadDir);
}

/** The entries of a backup taken from uploads/, sorted. */
function uploadEntries(backup: Buffer): string[] {
  return new AdmZip(backup)
    .getEntries()
    .map((entry) => entry.entryName)
    .filter((name) => name.startsWith('uploads/'))
    .sort();
}

function preRestoreCopies(): string[] {
  if (!fs.existsSync(preRestoreDir)) return [];
  return fs
    .readdirSync(preRestoreDir)
    .filter(
      (name) =>
        /^pre-restore-.*\.db$/.test(name) ||
        (name.endsWith('.copy') && fs.existsSync(path.join(preRestoreDir, name, 'complete'))),
    );
}

async function withNewCopy<T>(copiesBefore: string[], read: (client: PrismaClient) => Promise<T>) {
  const added = preRestoreCopies().filter((name) => !copiesBefore.includes(name));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatch(/\.copy$/);
  const client = createPrismaClient(`file:${path.join(preRestoreDir, added[0], 'copy.db')}`);
  try {
    expect(await client.$queryRaw`PRAGMA integrity_check`).toEqual([{ integrity_check: 'ok' }]);
    return await read(client);
  } finally {
    await client.$disconnect();
  }
}

/** Temporary files a restore leaves when it does not clean up after itself. */
function restoreLeftovers(): string[] {
  const nextToDatabase = fs
    .readdirSync(path.dirname(dbPath))
    .filter((name) => name.includes('.restore-'));
  const inUploads = fs
    .readdirSync(config.uploadDir)
    .filter((name) => /^\.(pre-)?restore-/.test(name));
  return [...nextToDatabase, ...inUploads];
}

let preRestoreCopiesBefore: string[];

beforeAll(async () => {
  await setupTestDatabase();
  expect(await configureSqlite(prisma, {})).toBe('wal');
  preRestoreCopiesBefore = preRestoreCopies();
});

afterAll(async () => {
  // Leave no -wal file behind for the next test file's database
  await configureSqlite(prisma, { SQLITE_WAL: 'false' });
  await teardownTestDatabase();
  for (const name of preRestoreCopies()) {
    if (!preRestoreCopiesBefore.includes(name))
      fs.rmSync(path.join(preRestoreDir, name), { recursive: true });
  }
  if (fs.existsSync(preRestoreDir) && fs.readdirSync(preRestoreDir).length === 0)
    fs.rmdirSync(preRestoreDir);
});

beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
  emptyUploadDir();
  await resetRateLimits();
});

afterEach(async () => {
  await prisma.$executeRawUnsafe('DROP TABLE IF EXISTS _prisma_migrations');
  fs.rmSync(sessionFloorPath(dbPath), { force: true });
});

describe('backup database path', () => {
  it('should be the file Prisma really opened', async () => {
    const [main] = await prisma.$queryRawUnsafe<{ file: string }[]>('PRAGMA database_list;');

    expect(fs.realpathSync(dbPath)).toBe(fs.realpathSync(main.file));
  });
});

describe('backup authentication', () => {
  it.each([
    ['GET', '/api/backup/export'],
    ['POST', '/api/backup/import'],
  ])('should answer 401 to %s %s without a token', async (method, url) => {
    const res = method === 'GET' ? await request.get(url) : await request.post(url);
    expect(res.status).toBe(401);
  });
});

describe('backup export', () => {
  it('should send a zip with the metadata, the database and the uploads', async () => {
    fs.writeFileSync(path.join(config.uploadDir, 'export-test.jpg'), 'image bytes');
    fs.mkdirSync(path.join(config.uploadDir, 'cocktails'));
    fs.writeFileSync(path.join(config.uploadDir, 'cocktails', 'nested.png'), 'nested bytes');

    const res = await requestExport();

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-length']).toBe(String(res.body.length));
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename=backup-\d{4}-\d{2}-\d{2}\.zip$/,
    );
    const zip = new AdmZip(res.body as Buffer);
    const entryNames = zip.getEntries().map((entry) => entry.entryName);
    expect(entryNames).toEqual(
      expect.arrayContaining([
        'metadata.json',
        'database.db',
        'uploads/export-test.jpg',
        'uploads/cocktails/nested.png',
      ]),
    );
    vi.stubEnv('APP_VERSION', '1.17.0');
    const released = new AdmZip(await exportBackup());
    vi.unstubAllEnvs();
    expect(
      JSON.parse(released.getEntry('metadata.json')!.getData().toString('utf8')).appVersion,
    ).toBe('1.17.0');
    const metadata = JSON.parse(zip.getEntry('metadata.json')!.getData().toString('utf8'));
    expect(metadata).toEqual({
      version: 1,
      createdAt: expect.any(String),
      appVersion: 'dev',
      schemaVersion: null,
    });
    expect(zip.getEntry('database.db')!.getData().subarray(0, 16).toString('latin1')).toBe(
      'SQLite format 3\0',
    );
    expect(zip.getEntry('uploads/export-test.jpg')!.getData().toString('utf8')).toBe('image bytes');
  });

  it('should write the last applied migration as the schema version', async () => {
    await recordMigration('20990101000000_from_test');

    const zip = new AdmZip(await exportBackup());

    expect(
      JSON.parse(zip.getEntry('metadata.json')!.getData().toString('utf8')).schemaVersion,
    ).toBe('20990101000000_from_test');
  });

  it('should delete the database snapshot once the download is over', async () => {
    const createDir = vi.spyOn(fs, 'mkdtempSync');
    try {
      await exportBackup();
      const dir = createDir.mock.results[0].value;
      expect(dir).toContain('carta-snapshot-');
      await vi.waitFor(() => expect(fs.existsSync(dir)).toBe(false));
    } finally {
      createDir.mockRestore();
    }
  });

  it('archives a symbolic link as a link without reading its target', async () => {
    fs.symlinkSync(dbPath, uploadedFile('link'));
    const zip = new AdmZip(await exportBackup());
    expect(zip.getEntry('uploads/link')?.getData().toString()).toBe(
      path.relative(config.uploadDir, dbPath),
    );
  });

  it('should leave out the folders a restore works in, and keep every photo', async () => {
    const stamp = '20261011-153700123';
    for (const folder of [
      `.restore-${stamp}`,
      `.pre-restore-${stamp}`,
      `cocktails/.restore-${stamp}`,
    ]) {
      fs.mkdirSync(path.join(config.uploadDir, folder), { recursive: true });
      fs.writeFileSync(path.join(config.uploadDir, folder, 'from-restore.jpg'), 'restore bytes');
    }
    fs.writeFileSync(path.join(config.uploadDir, 'photo.jpg'), 'photo bytes');
    // A file, not a folder: only the folders a restore creates are left out
    fs.writeFileSync(path.join(config.uploadDir, `.restore-${stamp}.jpg`), 'file bytes');

    const backup = await exportBackup();

    expect(uploadEntries(backup)).toEqual([
      `uploads/.restore-${stamp}.jpg`,
      'uploads/cocktails/',
      `uploads/cocktails/.restore-${stamp}/`,
      `uploads/cocktails/.restore-${stamp}/from-restore.jpg`,
      'uploads/photo.jpg',
    ]);
  });

  it.skipIf(isRoot)(
    'should refuse the download before sending any ZIP headers when a file cannot be read',
    async () => {
      const unreadable = path.join(config.uploadDir, 'unreadable.jpg');
      fs.writeFileSync(unreadable, 'image bytes');
      fs.chmodSync(unreadable, 0o000);

      try {
        const response = await requestExport();
        expect(response.status).toBe(500);
        expect(response.headers['content-disposition']).toBeUndefined();
      } finally {
        fs.chmodSync(unreadable, 0o644);
      }
    },
  );
});

describe('shared backup limits', () => {
  const limits = { ...BACKUP_LIMITS };

  afterEach(() => {
    Object.assign(BACKUP_LIMITS, limits);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('accepts the production thresholds and rejects the next entry or byte', () => {
    const budget = new BackupBudget();
    for (let i = 0; i < 5000; i++) budget.addEntry();
    budget.addExtractedBytes(500 * 1024 ** 2);
    budget.addZipBytes(200 * 1024 ** 2);
    expect(() => budget.addEntry()).toThrow('errors.backupTooManyEntries');
    expect(() => budget.addExtractedBytes(1)).toThrow('errors.backupExtractedTooLarge');
    expect(() => budget.addZipBytes(1)).toThrow('errors.backupZipTooLarge');
  });

  // Fix only the timestamp, so a second export compresses to the same size.
  it.each([
    ['entries', 400, /5,000 ZIP entries/, /5 000 entrées ZIP/],
    ['extractedBytes', 400, /500 MiB after extraction/, /500 Mio après extraction/],
    ['zipBytes', 413, /200 MiB/, /200 Mio/],
  ] as const)(
    'uses the same inclusive %s limit on the way out and back',
    async (key, status, english, french) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      await writeStoredPhoto('sample.jpg', await testImage());
      const backup = await exportBackup();
      const entries = new AdmZip(backup).getEntries();
      const totals = {
        entries: entries.length,
        extractedBytes: entries.reduce((sum, entry) => sum + entry.header.size, 0),
        zipBytes: backup.length,
      };
      expect(totals.entries).toBe(3);
      BACKUP_LIMITS[key] = totals[key];
      const accepted = await exportBackup();
      expect(accepted.length).toBe(backup.length);

      // One entry / byte too many, including all of the ZIP central directory.
      BACKUP_LIMITS[key]--;
      const createDir = vi.spyOn(fs, 'mkdtempSync');
      const refusal = await requestExport({ 'Accept-Language': 'fr' });
      expect(refusal.status).toBe(status);
      expect(refusal.headers['content-disposition']).toBeUndefined();
      expect(JSON.parse(String(refusal.body)).error).toMatch(french);
      expect(fs.existsSync(createDir.mock.results[0].value)).toBe(false);

      await seedCocktail({ name: 'Live' });
      await writeStoredPhoto('live.jpg');
      const refused = await importBackup(accepted);
      expect(refused.status).toBe(status);
      expect(refused.body.error).toMatch(english);
      expect(await cocktailNames()).toEqual(['Live']);
      expect(uploadDirContent()).toEqual(['live.jpg', 'sample.jpg']);
      expect(restoreLeftovers()).toEqual([]);

      BACKUP_LIMITS[key]++;
      expect((await importBackup(accepted)).status).toBe(200);
      expect(await cocktailNames()).toEqual([]);
      expect(uploadDirContent()).toEqual(['sample.jpg']);
    },
  );

  it('round-trips an older JPEG and a modern upload, rebuilding only the regenerable copies', async () => {
    const old = '1700000000-42.jpg';
    const jpeg = await writeStoredPhoto(old);
    const modern = await storeUploadedImage(jpeg);
    const webp = fs.readFileSync(uploadedFile(modern));
    await seedCocktail({ name: 'Old', imagePath: old });
    await seedCocktail({ name: 'New', imagePath: modern });
    const archive = await exportBackup();
    expect(uploadEntries(archive)).toEqual([`uploads/${old}`, `uploads/${modern}`].sort());

    emptyUploadDir();
    await prisma.cocktail.deleteMany();
    expect((await importBackup(archive)).status).toBe(200);
    expect(await backfillImageVariants(prisma)).toEqual({ created: 0, failed: 0 });
    const restored = await prisma.cocktail.findMany({
      select: { name: true, imagePath: true },
      orderBy: { name: 'asc' },
    });
    expect(restored).toEqual([
      { name: 'New', imagePath: modern },
      { name: 'Old', imagePath: old },
    ]);
    expect(fs.readFileSync(uploadedFile(old))).toEqual(jpeg);
    expect(fs.readFileSync(uploadedFile(modern))).toEqual(webp);
    for (const name of [old, modern, ...derivedVariantNames(old), ...derivedVariantNames(modern)]) {
      await expect(sharp(uploadedFile(name)).metadata()).resolves.toMatchObject({
        width: expect.any(Number),
      });
    }
  });

  it.each(['legacy', 'modern'])(
    'keeps shared copies with the %s original referenced first',
    async (first) => {
      const modern = await storeUploadedImage(await testImage());
      const legacy = modern.replace('.webp', '.jpg');
      await writeStoredPhoto(legacy, Buffer.from('damaged JPEG'));
      // Regeneration from the only decodable source would replace the shared pixels.
      await writeStoredPhoto(modern, await testImage({ format: 'webp', width: 128 }));
      const originals = first === 'legacy' ? [legacy, modern] : [modern, legacy];
      for (const imagePath of originals) await seedCocktail({ imagePath });
      const files = [...originals, ...derivedVariantNames(legacy)];
      const expected = files.map((name) => fs.readFileSync(uploadedFile(name)));
      BACKUP_LIMITS.entries = files.length + 2;
      const archive = await exportBackup();
      expect(uploadEntries(archive)).toEqual(files.map((name) => 'uploads/' + name).sort());
      BACKUP_LIMITS.entries--;
      const refused = await requestExport();
      expect(refused.status).toBe(400);
      expect(JSON.parse(String(refused.body)).error).toMatch(/ZIP entries/);
      BACKUP_LIMITS.entries++;

      emptyUploadDir();
      await prisma.cocktail.deleteMany();
      expect((await importBackup(archive)).status).toBe(200);
      expect(await backfillImageVariants(prisma)).toEqual({ created: 0, failed: 0 });
      const restored = await prisma.cocktail.findMany({
        select: { imagePath: true },
        orderBy: { id: 'asc' },
      });
      expect(restored.map((row) => row.imagePath)).toEqual(originals);
      expect(uploadDirContent()).toEqual(files.slice().sort());
      for (const [index, name] of files.entries()) {
        expect(fs.readFileSync(uploadedFile(name))).toEqual(expected[index]);
      }
    },
  );

  it.each([
    ['query', 0, (name: string) => name.toUpperCase() + '?v=1.jpg'],
    ['percent escape', 1, (name: string) => name.replace('-480', '%2D480')],
    ['srcset separator', 2, (name: string) => name + ' 1x,other.jpg'],
    ['srcset tab', 1, (name: string) => name + '\t1x,other.jpg'],
  ] as const)(
    'counts only the extra copy a %s could expose against the ZIP limit',
    async (_, slot, alias) => {
      const source = await storeUploadedImage(await testImage());
      const other = await storeUploadedImage(await testImage());
      const copy = derivedVariantNames(source)[slot];
      const literal = alias(copy);
      await writeStoredPhoto(literal);
      const served = await writeStoredPhoto(copy, await testImage({ width: 29 }));
      for (const imagePath of [source, other, literal]) await seedCocktail({ imagePath });
      const files = [source, other, literal, copy];
      BACKUP_LIMITS.entries = files.length + 2;
      const archive = await exportBackup();
      expect(uploadEntries(archive)).toEqual(files.map((name) => 'uploads/' + name).sort());
      expect(new AdmZip(archive).readFile('uploads/' + copy)).toEqual(served);
      BACKUP_LIMITS.entries--;
      const refusal = await requestExport();
      expect(refusal.status).toBe(400);
      expect(JSON.parse(String(refusal.body)).error).toMatch(/ZIP entries/);
    },
  );

  it('keeps both srcset widths and the conservative export of the JPEG with an escaped UUID stem', async () => {
    const source = await storeUploadedImage(await testImage());
    const alias = source.replace('-', '%2D').replace('.webp', '.jpg');
    await writeStoredPhoto(alias);
    for (const imagePath of [source, alias]) await seedCocktail({ imagePath });
    const archive = new AdmZip(await exportBackup());
    for (const copy of derivedVariantNames(source)) {
      expect(archive.readFile('uploads/' + copy)).toEqual(fs.readFileSync(uploadedFile(copy)));
    }
  });

  it('restores both a literal name and the photo at its main URL', async () => {
    const imagePath = `${crypto.randomUUID()}.webp#old.jpg`;
    const jpeg = await writeStoredPhoto(imagePath, await testImage());
    const photo = imagePath.split('#')[0];
    const expected = await writeStoredPhoto(photo, await testImage({ width: 103, format: 'webp' }));
    await seedCocktail({ imagePath });
    const archive = await exportBackup();
    emptyUploadDir();
    expect((await importBackup(archive)).status).toBe(200);
    await backfillImageVariants(prisma);
    expect(fs.readFileSync(uploadedFile(imagePath))).toEqual(jpeg);
    expect((await request.get('/uploads/' + photo).expect(200)).body).toEqual(expected);
    expect(await prisma.cocktail.count({ where: { imagePath } })).toBe(1);
  });

  it('restores every usable copy when the WebP header is valid but its pixels are corrupt', async () => {
    const source = await storeUploadedImage(await testImage({ width: 1600, height: 1200 }));
    const copies = derivedVariantNames(source);
    const expected = copies.map((name) => fs.readFileSync(uploadedFile(name)));
    await seedCocktail({ imagePath: source });
    const corrupt = fs.readFileSync(uploadedFile(source));
    corrupt.fill(0x2c, Math.floor((corrupt.length * 3) / 4));
    await expect(sharp(corrupt).metadata()).resolves.toMatchObject({ width: 1600 });
    await expect(sharp(corrupt).raw().toBuffer()).rejects.toThrow();
    fs.writeFileSync(uploadedFile(source), corrupt);

    const archive = await exportBackup();
    emptyUploadDir();
    expect((await importBackup(archive)).status).toBe(200);
    await backfillImageVariants(prisma);

    expect(fs.readFileSync(uploadedFile(source))).toEqual(corrupt);
    for (const [index, name] of copies.entries()) {
      const restored = fs.readFileSync(uploadedFile(name));
      expect(restored).toEqual(expected[index]);
      await expect(sharp(restored).raw().toBuffer()).resolves.toBeInstanceOf(Buffer);
    }
  });

  it('keeps every copy when a source exceeds the bounded decode buffer', async () => {
    const source = await storeUploadedImage(await testImage());
    await seedCocktail({ imagePath: source });
    fs.truncateSync(uploadedFile(source), MAX_IMAGE_BYTES + 1);

    const archive = await exportBackup();

    expect(uploadEntries(archive)).toEqual(
      [source, ...derivedVariantNames(source)].map((name) => `uploads/${name}`).sort(),
    );
  });

  it('counts every orphan against the entry limit and still requires the live original', async () => {
    const orphan = await storeUploadedImage(await testImage());
    const live = await storeUploadedImage(await testImage());
    await seedCocktail({ imagePath: live });
    await writeStoredPhoto('manual.jpg', await testImage());
    const before = uploadDirContent();
    const archived = [live, orphan, ...derivedVariantNames(orphan), 'manual.jpg'];
    BACKUP_LIMITS.entries = archived.length + 2;
    expect(uploadEntries(await exportBackup())).toEqual(
      archived.map((name) => 'uploads/' + name).sort(),
    );
    BACKUP_LIMITS.entries--;
    expect((await requestExport()).status).toBe(400);
    expect(uploadDirContent()).toEqual(before);
    fs.unlinkSync(uploadedFile(live));
    const refused = await requestExport();
    expect(JSON.parse(String(refused.body)).details).toEqual({ missingPhotos: 1 });
  });

  it('refuses a special file instead of silently omitting it or opening a pipe', async () => {
    execFileSync('mkfifo', [uploadedFile('pipe')]);
    const refused = await requestExport({ 'Accept-Language': 'fr' });
    expect(refused.status).toBe(409);
    expect(JSON.parse(String(refused.body)).error).toContain('type de fichier');
    expect(fs.lstatSync(uploadedFile('pipe')).isFIFO()).toBe(true);
  });

  it('keeps a referenced copy and orphan copies whose source is not referenced', async () => {
    const jpeg = await testImage();
    const modern = await storeUploadedImage(jpeg);
    const [referenced] = derivedVariantNames(modern);
    const missing = `${crypto.randomUUID()}.webp`;
    const [survivor] = derivedVariantNames(missing);
    await seedCocktail({ imagePath: modern });
    await seedCocktail({ imagePath: referenced });
    await writeStoredPhoto(survivor, jpeg);
    await writeStoredPhoto('unknown-og.jpg', jpeg);
    expect(uploadEntries(await exportBackup())).toEqual(
      [modern, referenced, survivor, 'unknown-og.jpg'].map((name) => `uploads/${name}`).sort(),
    );
  });
});

describe('backup photo integrity', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses to export a missing main photo even with all its variants and a nested namesake', async () => {
    const photo = await storeUploadedImage(await testImage());
    await seedCocktail({ imagePath: photo });
    await seedCocktail({ imagePath: photo });
    fs.mkdirSync(uploadedFile('nested'));
    fs.renameSync(uploadedFile(photo), uploadedFile(`nested/${photo}`));
    const createDir = vi.spyOn(fs, 'mkdtempSync');

    const res = await requestExport({ 'Accept-Language': 'fr' });

    expect(res.status).toBe(400);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(JSON.parse(String(res.body))).toEqual({
      error: expect.stringContaining('photos principales manquantes : 1'),
      details: { missingPhotos: 1 },
    });
    expect(fs.existsSync(createDir.mock.results[0].value)).toBe(false);
    expect(uploadDirContent()).toEqual([...derivedVariantNames(photo), 'nested'].sort());
  });

  it('rejects a missing original before the switch even when the live folder has it', async () => {
    const photo = 'legacy.jpg';
    const jpeg = await writeStoredPhoto(photo);
    await seedCocktail({ name: 'Archived', imagePath: photo });
    const zip = new AdmZip(await exportBackup());
    zip.deleteFile(`uploads/${photo}`);
    for (const copy of derivedVariantNames(photo)) zip.addFile(`uploads/${copy}`, jpeg);
    const session = await currentSessionHeader();
    const { header } = await seedApiToken();
    await seedCocktail({ name: 'Live' });
    const copiesBefore = preRestoreCopies();
    const disconnect = vi.spyOn(prisma, '$disconnect');

    const res = await importBackup(zip.toBuffer());

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: expect.stringContaining('Missing main photos: 1'),
      details: { missingPhotos: 1 },
    });
    expect(disconnect).not.toHaveBeenCalled();
    expect(await cocktailNames()).toEqual(['Archived', 'Live']);
    expect(uploadDirContent()).toEqual([photo]);
    expect(fs.readFileSync(uploadedFile(photo))).toEqual(jpeg);
    expect((await request.get('/api/units').set(session)).status).toBe(200);
    expect((await request.get('/api/units').set(header)).status).toBe(200);
    expect(restoreLeftovers()).toEqual([]);
    expect(preRestoreCopies()).toEqual(copiesBefore);
    expect(fs.existsSync(sessionFloorPath(dbPath))).toBe(false);
  });

  it.each([
    ['uploads/A.jpg', 'uploads/sub/a.jpg', 'en'],
    ['uploads/sub/a.jpg', 'uploads/A.jpg', 'fr'],
    ['uploads/A.jpg', 'uploads/a.jpg', 'en'],
    ['uploads/a.jpg', 'uploads/A.jpg', 'fr'],
  ])(
    'refuses a staging collision between %s and %s before the switch (%s)',
    async (first, second, language) => {
      const original = await writeStoredPhoto('A.jpg', await testImage());
      const other = await testImage({ width: 120 });
      await seedCocktail({ name: 'Archived', imagePath: 'A.jpg' });
      const twoOriginals = [first, second].includes('uploads/a.jpg');
      if (twoOriginals) await seedCocktail({ name: 'Other' });
      let backup = await exportBackup();
      if (twoOriginals) {
        // Build the snapshot of a case-sensitive source even on a case-insensitive host.
        backup = await withDatabaseChanged(backup, [
          `UPDATE "Cocktail" SET "imagePath" = 'a.jpg' WHERE "name" = 'Other'`,
        ]);
      }
      const zip = new AdmZip(backup, { noSort: true });
      zip.deleteFile('uploads/A.jpg');
      for (const name of [first, second])
        zip.addFile(name, name === 'uploads/A.jpg' ? original : other);
      const archive = zip.toBuffer();
      expect(
        new AdmZip(archive)
          .getEntries()
          .map((entry) => entry.entryName)
          .slice(-2),
      ).toEqual([first, second]);
      await seedCocktail({ name: 'Live' });
      const copiesBefore = preRestoreCopies();
      const session = await currentSessionHeader();

      // On Linux, resolve both spellings to the same real staging file. Keep the actual open flags.
      const caseSensitive = !fs.existsSync(uploadedFile('a.jpg'));
      if (caseSensitive) {
        const write = fs.writeFileSync;
        vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
          if (typeof file === 'string' && path.basename(file) === 'a.jpg')
            file = path.join(path.dirname(file), 'A.jpg');
          write(file, data, options);
        });
      }

      const res = await importBackup(archive, language);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(language === 'fr' ? /Deux noms de photos/ : /Two photo names/);
      expect(await cocktailNames()).toContain('Live');
      expect((await request.get('/api/units').set(session)).status).toBe(200);
      expect(preRestoreCopies()).toEqual(copiesBefore);
      expect(restoreLeftovers()).toEqual([]);
      expect(uploadDirContent()).toEqual(['A.jpg']);
      expect(fs.readFileSync(uploadedFile('A.jpg'))).toEqual(original);

      if (caseSensitive && twoOriginals) {
        vi.restoreAllMocks();
        expect((await importBackup(archive)).status).toBe(200);
        await backfillImageVariants(prisma);
        expect(fs.readFileSync(uploadedFile('A.jpg'))).toEqual(original);
        expect(fs.readFileSync(uploadedFile('a.jpg'))).toEqual(other);
      }
    },
  );

  it.each([
    ['ENOSPC', 'photo.jpg', 500],
    ['EIO', 'photo.jpg', 500],
    ['EACCES', 'photo.jpg', 500],
    ['EILSEQ', 'photo.jpg', 400],
    ['EINVAL', 'photo.jpg', 400],
    ['ENAMETOOLONG', 'unrelated.jpg', 500],
  ])('reports a staging write failure (%s) for %s as %i', async (code, name, status) => {
    const original = await writeStoredPhoto('photo.jpg');
    await writeStoredPhoto('photo.jpg#recipe.jpg');
    await writeStoredPhoto('unrelated.jpg');
    await seedCocktail({ imagePath: 'photo.jpg#recipe.jpg' });
    const archive = await exportBackup();
    const write = fs.writeFileSync;
    vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
      if (typeof file === 'string' && path.basename(file) === name)
        throw Object.assign(new Error(code), { code });
      write(file, data, options);
    });

    expect((await importBackup(archive)).status).toBe(status);
    expect(fs.readFileSync(uploadedFile('photo.jpg'))).toEqual(original);
    expect(restoreLeftovers()).toEqual([]);
  });

  it('does not count a symbolic link as a photo on export or restore', async () => {
    await writeStoredPhoto('source.jpg');
    fs.symlinkSync('source.jpg', uploadedFile('link.jpg'));
    await seedCocktail({ imagePath: 'source.jpg' });
    const archive = await exportBackup();
    await seedCocktail({ imagePath: 'link.jpg' });
    const withLink = await withDatabaseChanged(archive, [
      'UPDATE "Cocktail" SET "imagePath" = \'link.jpg\'',
    ]);

    expect((await requestExport()).status).toBe(400);
    const res = await importBackup(withLink);
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual({ missingPhotos: 1 });
    expect(fs.lstatSync(uploadedFile('link.jpg')).isSymbolicLink()).toBe(true);
  });

  it('does not let a nested file or a skipped extension stand in for the main photo', async () => {
    const photo = 'secret.jpg';
    await seedCocktail({ imagePath: photo });
    const jpeg = await writeStoredPhoto(photo);
    const zip = new AdmZip(await exportBackup());
    zip.deleteFile(`uploads/${photo}`);
    zip.addFile(`uploads/sub/${photo}`, jpeg);

    const nested = await importBackup(zip.toBuffer());
    expect(nested.status).toBe(400);
    expect(nested.body.details).toEqual({ missingPhotos: 1 });

    zip.addFile('uploads/secret.html', jpeg);
    const skipped = await withDatabaseChanged(zip.toBuffer(), [
      'UPDATE "Cocktail" SET "imagePath" = \'secret.html\'',
    ]);
    const res = await importBackup(skipped);
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual({ missingPhotos: 1 });
    expect(uploadDirContent()).toEqual([photo]);
  });
});

describe('backup restore of namesakes of smaller photo copies', () => {
  const limits = { ...BACKUP_LIMITS };
  const ORDERS = ['nested first', 'root first'] as const;

  afterEach(() => {
    Object.assign(BACKUP_LIMITS, limits);
    vi.restoreAllMocks();
  });

  /** Rebuilds a backup with the `last` entries moved to its end in that order, links kept as links. */
  function withLastEntries(backup: Buffer, last: string[]): Buffer {
    const source = new AdmZip(backup, { noSort: true });
    const others = source.getEntries().filter((entry) => !last.includes(entry.entryName));
    const zip = new AdmZip({ noSort: true });
    const entries = [...others, ...last.map((name) => source.getEntry(name)!)];
    for (const entry of entries) {
      zip.addFile(entry.entryName, entry.getData()).attr = entry.attr;
    }
    const rebuilt = zip.toBuffer();

    // Read the serialized bytes back: the order, the types and the contents are what gets imported
    const reopened = new AdmZip(rebuilt, { noSort: true }).getEntries();
    expect(reopened.map((entry) => entry.entryName)).toEqual(entries.map((e) => e.entryName));
    for (const [index, entry] of reopened.entries()) {
      expect(entry.attr).toBe(entries[index].attr);
      expect(entry.getData()).toEqual(entries[index].getData());
    }
    return rebuilt;
  }

  function inOrder(order: (typeof ORDERS)[number], root: string[], nested: string[]): string[] {
    return order === 'nested first' ? [...nested, ...root] : [...root, ...nested];
  }

  /** A legacy JPEG photo with its copies, referenced by one cocktail. */
  async function legacyPhotoWithCopies(name = 'old.jpg'): Promise<string[]> {
    await writeStoredPhoto(name);
    await seedCocktail({ imagePath: name });
    await backfillImageVariants(prisma);
    return derivedVariantNames(name);
  }

  /** A modern upload and a damaged legacy photo of the same stem: they share their copies. */
  async function sharedPhotosWithCopies(): Promise<{ originals: string[]; copies: string[] }> {
    const modern = await storeUploadedImage(await testImage());
    const legacy = modern.replace('.webp', '.jpg');
    await writeStoredPhoto(legacy, Buffer.from('damaged JPEG'));
    for (const imagePath of [legacy, modern]) await seedCocktail({ imagePath });
    return { originals: [legacy, modern], copies: derivedVariantNames(modern) };
  }

  /** Writes distinct images under uploads/, as `<folder>/<name>`. */
  async function writeNamesakes(names: string[]): Promise<void> {
    for (const [index, name] of names.entries()) {
      fs.mkdirSync(path.dirname(uploadedFile(name)), { recursive: true });
      const format = name.endsWith('.jpg') ? 'jpeg' : 'webp';
      fs.writeFileSync(uploadedFile(name), await testImage({ width: 80 + index, format }));
    }
  }

  const readUpload = (name: string): Buffer => fs.readFileSync(uploadedFile(name));
  const inUploads = (names: string[]): string[] => names.map((name) => `uploads/${name}`);

  async function restoreInto(emptyInstance: Buffer) {
    emptyUploadDir();
    await prisma.cocktail.deleteMany();
    const res = await importBackup(emptyInstance);
    await backfillImageVariants(prisma);
    return res;
  }

  async function referencedNames(): Promise<(string | null)[]> {
    const rows = await prisma.cocktail.findMany({
      select: { imagePath: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => row.imagePath);
  }

  it.each(
    (['one photo', 'two photos sharing them'] as const).flatMap((photos) =>
      ORDERS.map((order) => [photos, order] as const),
    ),
  )('restores the root copies of %s, %s', async (photos, order) => {
    let originals = ['old.jpg'];
    let copies: string[];
    if (photos === 'one photo') copies = await legacyPhotoWithCopies();
    else ({ originals, copies } = await sharedPhotosWithCopies());
    const files = [...originals, ...copies];
    const expected = files.map(readUpload);
    // One namesake per suffix, plus a second one of the first copy: each counts once
    const nested = [...copies.map((name) => `sub/${name}`), `other/${copies[0]}`];
    await writeNamesakes(nested);
    for (const name of nested) {
      expect(readUpload(name)).not.toEqual(expected[files.indexOf(path.basename(name))]);
    }
    const exported = await exportBackup();
    const archive = withLastEntries(exported, inOrder(order, inUploads(copies), inUploads(nested)));

    // Skipped entries still count against the limits
    BACKUP_LIMITS.entries = new AdmZip(archive).getEntries().length - 1;
    expect((await importBackup(archive)).status).toBe(400);
    BACKUP_LIMITS.entries++;
    const res = await restoreInto(archive);

    expect(res.status).toBe(200);
    expect(res.body.skippedFiles).toBe(nested.length);
    expect(await referencedNames()).toEqual(originals);
    expect(uploadDirContent()).toEqual(files.slice().sort());
    expect(files.map(readUpload)).toEqual(expected);
  });

  it.each(ORDERS)('gives no priority to a link, %s', async (order) => {
    const [large, small, preview] = await legacyPhotoWithCopies();
    const nested = [`sub/${small}`];
    await writeNamesakes(nested);
    const fromRoot = readUpload(large);
    const fromNested = readUpload(nested[0]);
    for (const name of [small, preview]) fs.rmSync(uploadedFile(name));
    const links = [small, preview, `sub/${large}`, `sub/${preview}`];
    for (const name of links) fs.symlinkSync('old.jpg', uploadedFile(name));
    const archive = withLastEntries(
      await exportBackup(),
      inOrder(
        order,
        inUploads([large, small, preview]),
        inUploads([`sub/${large}`, `sub/${small}`, `sub/${preview}`]),
      ),
    );

    const res = await restoreInto(archive);

    expect(res.status).toBe(200);
    expect(res.body.skippedFiles).toBe(links.length);
    expect(readUpload(large)).toEqual(fromRoot);
    expect(readUpload(small)).toEqual(fromNested);
    // Both entries of the preview were links: it is made again from the photo
    await expect(sharp(readUpload(preview)).metadata()).resolves.toMatchObject({ format: 'jpeg' });
  });

  it.each(ORDERS)('keeps the first admissible entry for other names, %s', async (order) => {
    const copies = await legacyPhotoWithCopies();
    const [absent] = copies;
    fs.rmSync(uploadedFile(absent));
    // An ordinary file, and a copy of a photo no cocktail references: no root priority
    const ordinary = ['extra.png', 'stray-480.webp'];
    await writeNamesakes([...ordinary, ...ordinary.map((name) => `sub/${name}`)]);
    // A copy without a root entry: the usual rule between sub-folders
    const nestedOnly = [`a/${absent}`, `b/${absent}`];
    await writeNamesakes(nestedOnly);
    const nested = ordinary.map((name) => `sub/${name}`);
    const last = [
      ...inOrder(order, inUploads(ordinary), inUploads(nested)),
      ...inUploads(order === 'nested first' ? nestedOnly : nestedOnly.slice().reverse()),
    ];
    const first = order === 'nested first' ? nested : ordinary;
    const expected = [...first, order === 'nested first' ? nestedOnly[0] : nestedOnly[1]].map(
      readUpload,
    );
    const archive = withLastEntries(await exportBackup(), last);

    const res = await restoreInto(archive);

    expect(res.status).toBe(200);
    expect(res.body.skippedFiles).toBe(ordinary.length + 1);
    expect([...ordinary, absent].map(readUpload)).toEqual(expected);
  });

  it.each(ORDERS)(
    'never lets a nested namesake stand in for a missing photo, %s',
    async (order) => {
      const copies = await legacyPhotoWithCopies();
      const nested = ['sub/old.jpg', ...copies.map((name) => `sub/${name}`)];
      await writeNamesakes(nested);
      const exported = await exportBackup();
      const zip = new AdmZip(
        withLastEntries(exported, inOrder(order, inUploads(copies), inUploads(nested))),
        { noSort: true },
      );
      zip.deleteFile('uploads/old.jpg');
      const before = uploadDirContent();

      const res = await importBackup(zip.toBuffer());

      expect(res.status).toBe(400);
      expect(res.body.details).toEqual({ missingPhotos: 1 });
      expect(uploadDirContent()).toEqual(before);
      expect(restoreLeftovers()).toEqual([]);
    },
  );

  it.each(
    [
      ['case', 'old.jpg', (name: string) => name.toUpperCase()],
      ['normalization', 'café.jpg', (name: string) => name.normalize('NFD')],
    ].flatMap(([kind, photo, respell]) =>
      ORDERS.map((order) => [kind, order, photo, respell] as const),
    ),
  )(
    'still refuses a %s collision with a root copy on the volume, %s',
    async (_kind, order, photo, respell) => {
      const [copy] = await legacyPhotoWithCopies(photo as string);
      const other = (respell as (name: string) => string)(copy);
      expect(other).not.toBe(copy);
      const zip = new AdmZip(await exportBackup(), { noSort: true });
      zip.addFile(`uploads/sub/${other}`, await testImage({ width: 90, format: 'webp' }));
      const archive = withLastEntries(
        zip.toBuffer(),
        inOrder(order, [`uploads/${copy}`], [`uploads/sub/${other}`]),
      );
      await seedCocktail({ name: 'Live' });
      const names = await cocktailNames();
      const before = uploadDirContent();
      const contents = before.map(readUpload);
      const copiesBefore = preRestoreCopies();
      const session = await currentSessionHeader();

      // A volume that tells the spellings apart: resolve both to one staging file, flags kept
      if (!fs.existsSync(uploadedFile(other))) {
        const write = fs.writeFileSync;
        vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
          if (typeof file === 'string' && path.basename(file) === other)
            file = path.join(path.dirname(file), copy);
          write(file, data, options);
        });
      }
      const res = await importBackup(archive);

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/Two photo names/);
      expect(await cocktailNames()).toEqual(names);
      expect((await request.get('/api/units').set(session)).status).toBe(200);
      expect(uploadDirContent()).toEqual(before);
      expect(before.map(readUpload)).toEqual(contents);
      expect(preRestoreCopies()).toEqual(copiesBefore);
      expect(restoreLeftovers()).toEqual([]);
    },
  );

  describe('without a root copy that an export left out', () => {
    /** A modern photo with the copies the backfill makes of it, so a restore compares byte for byte. */
    async function modernPhotoWithCopies(): Promise<{ original: string; copies: string[] }> {
      const original = await storeUploadedImage(await testImage({ width: 1600, height: 1200 }));
      const copies = derivedVariantNames(original);
      for (const name of copies) fs.rmSync(uploadedFile(name));
      await seedCocktail({ imagePath: original });
      await backfillImageVariants(prisma);
      return { original, copies };
    }

    /** Makes a modern photo one whose copies an export never leaves out. */
    async function keepFromOwningCopies(original: string, kind: string): Promise<void> {
      if (kind === 'damaged pixels') {
        const damaged = readUpload(original);
        damaged.fill(0x2c, Math.floor((damaged.length * 3) / 4));
        fs.writeFileSync(uploadedFile(original), damaged);
        expect(await canDecodeStoredPhoto(damaged)).toBe(false);
      } else if (kind === 'one byte over the size limit') {
        fs.truncateSync(uploadedFile(original), MAX_IMAGE_BYTES + 1);
        expect(await canDecodeStoredPhoto(readUpload(original))).toBe(true);
      } else {
        const legacy = original.replace('.webp', '.jpg');
        await writeStoredPhoto(legacy);
        await seedCocktail({ imagePath: legacy });
      }
    }

    const nestedCopies = (copies: string[]): string[] => [
      ...copies.map((name) => `sub/${name}`),
      `other/deeper/${copies[0]}`,
    ];

    /** Every file and link of uploads/, sub-folders included. */
    function uploadTree(): string[] {
      return fs
        .readdirSync(config.uploadDir, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map((entry) => path.relative(config.uploadDir, path.join(entry.parentPath, entry.name)))
        .sort();
    }

    it.each(['?', '#'])(
      'ignores a copy name mentioned only after %s in a URL',
      async (separator) => {
        const { copies } = await modernPhotoWithCopies();
        const copy = copies[1];
        const literal = `plain.jpg${separator}next=${copy}`;
        const nested = 'sub/' + copy;
        await writeNamesakes([nested]);
        const expected = readUpload(nested);
        await writeStoredPhoto(literal);
        const served = await writeStoredPhoto('plain.jpg');
        await seedCocktail({ imagePath: literal });

        const backup = await exportBackup();
        expect(uploadEntries(backup)).not.toContain('uploads/' + copy);
        expect(uploadEntries(backup)).toContain('uploads/' + nested);
        const result = await importBackup(backup);
        expect(result.status).toBe(200);
        expect(result.body.skippedFiles).toBe(0);
        await backfillImageVariants(prisma);
        expect(readUpload(nested)).toEqual(expected);
        expect(readUpload('plain.jpg')).toEqual(served);
      },
    );

    it.each(ORDERS)(
      'makes the copies from the photo and puts namesakes back in their folder, %s',
      async (order) => {
        const { original, copies } = await modernPhotoWithCopies();
        const nested = nestedCopies(copies);
        await writeNamesakes(nested);
        const files = [original, ...copies, ...nested];
        const expected = files.map(readUpload);
        for (const name of nested) {
          expect(readUpload(name)).not.toEqual(expected[files.indexOf(path.basename(name))]);
        }
        const exported = await exportBackup();
        expect(uploadEntries(exported).filter((name) => !name.endsWith('/'))).toEqual(
          inUploads([original, ...nested]).sort(),
        );
        const archive = withLastEntries(
          exported,
          inOrder(order, inUploads([original]), inUploads(nested)),
        );

        BACKUP_LIMITS.entries = new AdmZip(archive).getEntries().length - 1;
        expect((await importBackup(archive)).status).toBe(400);
        BACKUP_LIMITS.entries++;
        const res = await restoreInto(archive);

        expect(res.status).toBe(200);
        expect(res.body.skippedFiles).toBe(0);
        expect(await referencedNames()).toEqual([original]);
        expect(uploadTree()).toEqual(files.slice().sort());
        expect(files.map(readUpload)).toEqual(expected);
        // The restored instance exports the same files again
        expect(uploadEntries(await exportBackup()).filter((name) => !name.endsWith('/'))).toEqual(
          inUploads([original, ...nested]).sort(),
        );
      },
    );

    it('does not take a root link for the copy', async () => {
      const { original, copies } = await modernPhotoWithCopies();
      const [, small] = copies;
      const expected = readUpload(small);
      const nested = [`sub/${small}`];
      await writeNamesakes(nested);
      const fromNested = readUpload(nested[0]);
      fs.rmSync(uploadedFile(small));
      fs.symlinkSync(original, uploadedFile(small));

      const res = await restoreInto(await exportBackup());

      expect(res.status).toBe(200);
      expect(res.body.skippedFiles).toBe(1);
      expect(fs.lstatSync(uploadedFile(small)).isFile()).toBe(true);
      expect([small, nested[0]].map(readUpload)).toEqual([expected, fromNested]);
    });

    it.each([
      ['damaged pixels', 'without its copies'],
      ['damaged pixels', 'with its copies'],
      ['one byte over the size limit', 'without its copies'],
      ['one byte over the size limit', 'with its copies'],
      ['a stem shared with another photo', 'without its copies'],
    ])('flattens namesakes as before for a photo with %s, %s', async (kind, root) => {
      const { original, copies } = await modernPhotoWithCopies();
      await keepFromOwningCopies(original, kind);
      if (root === 'without its copies') {
        for (const name of copies) fs.rmSync(uploadedFile(name));
      }
      const nested = nestedCopies(copies);
      await writeNamesakes(nested);
      // The root copies when the archive holds them, else the first namesake of each
      const expected = (root === 'with its copies' ? copies : nested.slice(0, 3)).map(readUpload);
      const exported = await exportBackup();
      const archive = withLastEntries(exported, inUploads(nested));

      const res = await restoreInto(archive);

      expect(res.status).toBe(200);
      expect(res.body.skippedFiles).toBe(root === 'with its copies' ? nested.length : 1);
      expect(uploadTree().filter((name) => name.includes('/'))).toEqual([]);
      expect(copies.map(readUpload)).toEqual(expected);
    });

    it('still takes a photo of exactly the size limit as able to make its copies', async () => {
      const { original, copies } = await modernPhotoWithCopies();
      const expected = copies.map(readUpload);
      fs.truncateSync(uploadedFile(original), MAX_IMAGE_BYTES);
      const nested = nestedCopies(copies);
      await writeNamesakes(nested);

      expect((await restoreInto(await exportBackup())).body.skippedFiles).toBe(0);

      expect(copies.map(readUpload)).toEqual(expected);
      expect(uploadTree()).toEqual([original, ...copies, ...nested].sort());
    });

    /** Adds entries to a backup, with small images of their own. */
    async function withPhotos(backup: Buffer, names: string[]): Promise<Buffer> {
      const zip = new AdmZip(backup, { noSort: true });
      for (const [index, name] of names.entries()) {
        zip.addFile(`uploads/${name}`, await testImage({ width: 40 + index, format: 'webp' }));
      }
      return zip.toBuffer();
    }

    /**
     * Imports an archive over a live instance of its own, which the refusal must leave
     * as it was: photos, database, session, API token and no copy made before a switch.
     */
    async function expectRefused(
      archive: Buffer,
      message = /restored safely at its expected path/,
    ) {
      const original = Buffer.from(archive);
      emptyUploadDir();
      await prisma.cocktail.deleteMany();
      await writeStoredPhoto('live.jpg');
      await writeNamesakes(['live-folder/photo.webp']);
      await seedCocktail({ name: 'Live', imagePath: 'live.jpg' });
      const before = uploadTree();
      const contents = before.map(readUpload);
      const copiesBefore = preRestoreCopies();
      const session = await currentSessionHeader();
      const { header: apiToken } = await seedApiToken();

      const res = await importBackup(archive);
      // A restore wrongly accepted starts a backfill: keep it out of the next test
      if (res.status !== 400) await backfillImageVariants(prisma);

      expect(res.status).toBe(400);
      expect(archive.equals(original)).toBe(true);
      expect(res.body.error).toMatch(message);
      expect(uploadTree()).toEqual(before);
      expect(before.map(readUpload)).toEqual(contents);
      expect(await cocktailNames()).toEqual(['Live']);
      for (const access of [session, apiToken]) {
        expect((await request.get('/api/units').set(access)).status).toBe(200);
      }
      expect(preRestoreCopies()).toEqual(copiesBefore);
      expect(restoreLeftovers()).toEqual([]);
    }

    async function addReference(name: string) {
      await writeStoredPhoto(name, await testImage());
      await seedCocktail({ imagePath: name });
    }

    it.each(
      ORDERS.flatMap((order) =>
        ['cover.jpg', 'cover.jpg#photo.jpg'].map((ref) => [order, ref] as const),
      ),
    )(
      'restores a requested nested image beside its root original, %s, via %s',
      async (order, ref) => {
        await addReference(ref);
        if (ref !== 'cover.jpg') await writeStoredPhoto('cover.jpg', await testImage());
        await addReference('sub%2fcover.jpg#recipe.jpg');
        await writeNamesakes(['sub/cover.jpg', 'other/cover.jpg']);
        const root = readUpload('cover.jpg');
        const nested = readUpload('sub/cover.jpg');
        const archive = withLastEntries(
          await exportBackup(),
          inOrder(order, ['uploads/cover.jpg'], ['uploads/sub/cover.jpg']),
        );
        const result = await restoreInto(archive);
        expect(result.status).toBe(200);
        expect(result.body.skippedFiles).toBe(1);
        expect(readUpload('cover.jpg')).toEqual(root);
        expect(readUpload('sub/cover.jpg')).toEqual(nested);
      },
    );

    it.each([
      'cover.jpg',
      'cover-480.webp',
      '.cover-480.webp.partial',
      '.restore-x',
      '.pre-restore-x',
    ])('refuses a requested nested image when its folder is %s', async (folder) => {
      await addReference('cover.jpg');
      await addReference(folder + '%2Fcover.jpg');
      await expectRefused(await withPhotos(await exportBackup(), [folder + '/cover.jpg']));
    });

    for (const order of ORDERS) {
      it.each([
        ['cover.jpg', 'COVER.JPG', 'cover.jpg'],
        ['cover.jpg', 'cover.jpg', 'COVER.JPG'],
        ['café.jpg', 'cafe\u0301.jpg', 'café.jpg'],
        ['café.jpg', 'café.jpg', 'cafe\u0301.jpg'],
      ])(`protects %s requested as %s beside sub/%s, ${order}`, async (root, alias, nested) => {
        const refs = [alias + '#photo.jpg', 'sub%2F' + nested + '#recipe.jpg'];
        for (const ref of refs) await addReference(ref);
        const names = [root, 'sub/' + nested, 'other/' + root];
        await writeNamesakes(names);
        const expected = names.slice(0, 2).map(readUpload);
        const archive = withLastEntries(
          await exportBackup(),
          inOrder(order, inUploads([root]), inUploads(names.slice(1))),
        );
        if (alias !== root && !volumeFolds(alias, root)) {
          await expectRefused(archive);
          return;
        }
        const result = await restoreInto(archive);
        expect(result.status).toBe(200);
        expect(result.body.skippedFiles).toBe(1);
        expect(await referencedNames()).toEqual(refs);
        expect([readUpload(alias), readUpload(names[1])]).toEqual(expected);
      });
    }

    it('keeps distinct requested root spellings on a volume that can hold both', async () => {
      const roots = ['cover.jpg', 'COVER.JPG'];
      for (const [index, root] of roots.entries())
        await addReference(root + '#photo' + index + '.jpg');
      await writeNamesakes(['other/cover.jpg', 'other2/COVER.JPG']);
      const archive = await withPhotos(await exportBackup(), roots);
      if (volumeFolds(roots[0], roots[1])) {
        await expectRefused(archive, /Two photo names/);
        return;
      }
      const result = await restoreInto(archive);
      expect(result.status).toBe(200);
      for (const root of roots) {
        expect(readUpload(root)).toEqual(new AdmZip(archive).readFile('uploads/' + root));
      }
    });

    it.each(['link', 'different spelling'])(
      'ignores a spurious nested JPEG preview, %s',
      async (kind) => {
        await addReference('cover.jpg#photo.jpg');
        await writeStoredPhoto('cover.jpg');
        await addReference('sub%2Fcover.jpg');
        await writeNamesakes(['sub/cover.jpg']);
        const expected = readUpload('sub/cover.jpg');
        await backfillImageVariants(prisma);
        const preview = previewImageName('sub%2Fcover.jpg');
        expect(encodeURIComponent(preview)).toBe('sub%252Fcover-og.jpg');
        const zip = new AdmZip(await exportBackup());
        if (kind === 'link') {
          zip.addFile('uploads/sub/cover-og.jpg', Buffer.from('elsewhere')).attr =
            (0o120777 << 16) >>> 0;
        } else {
          zip.addFile('uploads/sub/COVER-OG.JPG', await testImage());
        }
        const result = await restoreInto(zip.toBuffer());
        expect(result.status).toBe(200);
        expect(readUpload('sub/cover.jpg')).toEqual(expected);
        expect(readUpload(preview)).toEqual(zip.readFile('uploads/' + preview));
      },
    );

    it.each([
      ['sub%2Fcover-og.jpg', 'cover-og.jpg', 'sub/cover-og.jpg'],
      ['sub%2Fcover.jpg', 'cover-480.webp', 'sub/cover.jpg'],
      ['sub%2Fcover.jpg', 'cover-960.webp', 'sub/cover.jpg'],
      ['sub%2Fcover.jpg 1x,other.jpg', 'cover.jpg', 'sub/cover.jpg 1x,other.jpg'],
      ['sub%2Fcover.jpg\t1x,other.jpg', 'cover.jpg', 'sub/cover.jpg1x,other.jpg'],
      ['sub%2Fcover.jpg, other.jpg', 'cover.jpg', 'sub/cover.jpg, other.jpg'],
      ['sub%2Fcover,inside.jpg', 'cover,inside.jpg', 'sub/cover,inside.jpg'],
    ])('restores a real upload candidate of %s at sub/%s', async (alias, name, main) => {
      await addReference(name);
      await addReference(alias);
      // A width or a srcset token alone does not establish access to src.
      await writeNamesakes([...new Set(['sub/' + name, main])]);
      const expected = readUpload('sub/' + name);
      const original = readUpload(main);
      const result = await restoreInto(await exportBackup());
      expect(result.status).toBe(200);
      expect(result.body.skippedFiles).toBe(0);
      expect(readUpload('sub/' + name)).toEqual(expected);
      expect(
        (await request.get(new URL('/uploads/' + alias, 'http://localhost').pathname).expect(200))
          .body,
      ).toEqual(original);
    });

    async function photosWithDistinctWidthSpellings() {
      const refs = ['cover%2Dmain.jpg', 'COVER-MAIN.png'];
      await addReference(refs[0]);
      await writeStoredPhoto(refs[1], await testImage({ width: 82, format: 'png' }));
      await seedCocktail({ imagePath: refs[1] });
      await writeStoredPhoto('cover-main.jpg', await testImage({ width: 103 }));
      await backfillImageVariants(prisma);
      return refs;
    }

    async function addNestedEntry(entry: string) {
      if (entry === 'notes.txt') {
        fs.mkdirSync(uploadedFile('sub'));
        fs.writeFileSync(uploadedFile('sub/notes.txt'), 'notes');
      } else await writeNamesakes(['sub/' + entry]);
    }

    it.each(['none', 'notes.txt', 'other.jpg'])(
      'keeps the original and supplied widths with an unrelated nested entry (%s)',
      async (extra) => {
        const refs = await photosWithDistinctWidthSpellings();
        const expected = [...refs, ...refs.flatMap(derivedVariantNames), 'cover-main.jpg'];
        if (extra !== 'none') await addNestedEntry(extra);
        const bytes = expected.map(readUpload);
        const served = ['cover-main.jpg', 'COVER-MAIN.png'].map(readUpload);
        const result = await restoreInto(await exportBackup());
        expect(result.status).toBe(200);
        expect(result.body.skippedFiles).toBe(extra === 'notes.txt' ? 1 : 0);
        expect(await referencedNames()).toEqual(refs);
        expect(expected.map(readUpload)).toEqual(bytes);
        for (const [index, ref] of refs.entries()) {
          expect((await request.get('/uploads/' + ref).expect(200)).body).toEqual(served[index]);
        }
        if (extra === 'other.jpg') expected.push(extra);
        expect(uploadTree()).toEqual(expected.sort());
      },
    );

    it.each(['none', 'notes.txt', 'other.jpg', 'cover.jpg'])(
      'keeps the main alias check when importing %s from a case-insensitive volume',
      async (entry) => {
        await addReference('COVER.JPG#photo.jpg');
        await writeStoredPhoto('cover.jpg', await testImage({ width: 103 }));
        if (entry === 'cover.jpg') await addReference('sub%2Fcover.jpg#recipe.jpg');
        if (entry !== 'none') await addNestedEntry(entry);
        const archive = await exportBackup();
        if (!volumeFolds('cover.jpg', 'COVER.JPG')) {
          await expectRefused(archive);
          return;
        }
        const original = readUpload('cover.jpg');
        expect((await restoreInto(archive)).status).toBe(200);
        expect((await request.get('/uploads/COVER.JPG').expect(200)).body).toEqual(original);
      },
    );

    describe('isolated case transfer in the operations guide (C-120)', () => {
      const literal = 'COVER.JPG#photo.jpg';
      const served = 'cover.jpg';
      const hash = (bytes: Buffer) => crypto.hash('sha256', bytes);
      const recipes = () =>
        prisma.cocktail.findMany({
          select: { id: true, name: true, imagePath: true },
          orderBy: { id: 'asc' },
        });

      async function transferSource() {
        const target = await seedCocktail({ name: 'Sunrise', imagePath: literal });
        const file = await writeStoredPhoto(literal, await testImage({ width: 73 }));
        const response = await writeStoredPhoto(served, await testImage({ width: 103 }));
        expect(file).not.toEqual(response);
        await seedCocktail({ name: 'Sunset', imagePath: 'sunset.jpg' });
        await writeStoredPhoto('sunset.jpg', await testImage({ width: 79 }));
        return { target, file, response, destination: `transfert-${target.id}.jpg` };
      }
      type Source = Awaited<ReturnType<typeof transferSource>>;

      function runGuideScript(heading: string, cwd: string, input = '') {
        const guide = fs.readFileSync(path.resolve('../docs/operations.md'), 'utf8');
        const script = guide
          .split(`#### ${heading}\n`)[1]
          .split('\n#### ')[0]
          .split('```python\n')[1]
          .split('\n```')[0];
        const result = spawnSync('python3', ['-I', '-c', script], { cwd, input, encoding: 'utf8' });
        if (result.error) {
          throw new Error(
            `Could not start python3 for the recovery guide. Check PATH. ${result.error.message}`,
          );
        }
        return result;
      }

      function checkIdentity(stopReason?: string) {
        const result = runGuideScript('Contrôler les fichiers sur la source', config.uploadDir);
        expect(result.status, result.stderr).toBe(stopReason ? 1 : 0);
        if (stopReason) expect(result.stderr).toContain(stopReason);
        else expect(result.stdout).toContain('Identité vérifiée');
      }

      // Exercise the printed instructions, including their prompts, on a private copy.
      function runGuide(archive: Buffer, source: Source, answers: Record<number, string> = {}) {
        const { target, file, response } = source;
        const original = hash(archive);
        const input =
          [original, String(target.id), target.name, hash(file), hash(response), 'oui']
            .map((answer, index) => answers[index] ?? answer)
            .join('\n') + '\n';
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-transfer-'));
        const copy = path.join(folder, 'sauvegarde.zip');
        const output = path.join(folder, 'transfert.zip');
        try {
          fs.writeFileSync(copy, archive);
          fs.writeFileSync(path.join(folder, 'reponse.jpg'), response);
          const result = runGuideScript('Script de transfert', folder, input);
          expect(hash(fs.readFileSync(copy))).toBe(original);
          if (result.status !== 0) {
            expect(result.stderr).toContain('Arrêt.');
            expect(fs.existsSync(output)).toBe(false);
            return null;
          }
          expect(result.stdout).toContain('Transfert à tester en isolation');
          expect(fs.readFileSync(path.join(folder, 'litteral.jpg'))).toEqual(file);
          expect(fs.readFileSync(path.join(folder, 'servie.jpg'))).toEqual(response);
          return fs.readFileSync(output);
        } finally {
          fs.rmSync(folder, { recursive: true });
        }
      }

      async function checkTransfer(
        archive: Buffer,
        skipped: number,
        rows: Awaited<ReturnType<typeof recipes>>,
        files: Map<string, Buffer>,
      ) {
        const result = await restoreInto(archive);
        expect(result.status).toBe(200);
        expect(result.body.skippedFiles).toBe(skipped);
        expect(await recipes()).toEqual(rows);
        expect(uploadTree()).toEqual([...files.keys()].sort());
        for (const [name, bytes] of files) {
          expect(readUpload(name)).toEqual(bytes);
          expect(
            (await request.get('/uploads/' + encodeURIComponent(name)).expect(200)).body,
          ).toEqual(bytes);
        }
      }

      it.each(
        ['delete', 'replace'].flatMap((action) =>
          [false, true].map((note) => [action, note] as const),
        ),
      )(
        'recovers the served bytes through two restores after %s (note: %s)',
        async (action, note) => {
          const source = await transferSource();
          const third = await seedCocktail({ name: 'Third', imagePath: 'third.jpg' });
          await writeStoredPhoto('third.jpg', await testImage({ width: 83 }));
          if (note) await addNestedEntry('notes.txt');
          const folds = volumeFolds(served, 'COVER.JPG');
          const getSource = async () => {
            const result = await request.get('/uploads/COVER.JPG').expect(folds ? 200 : 404);
            if (folds) expect(result.body).toEqual(source.response);
          };
          await getSource();
          const route = '/api/cocktails/' + third.id;
          if (action === 'delete') await request.delete(route).set(authHeader()).expect(200);
          else
            await request
              .post(route + '/image')
              .set(authHeader())
              .attach('image', await testImage(), 'new.jpg')
              .expect(200);
          await getSource();
          const archive = await exportBackup();
          const rows = await recipes();
          // A modern replacement's upload-time copies can differ from a fresh backfill.
          const original = new AdmZip(archive);
          const files = new Map<string, Buffer>();
          for (const name of uploadEntries(archive)) {
            if (!name.startsWith('uploads/sub/')) {
              const file = name.slice('uploads/'.length);
              expect(original.readFile(name)).toEqual(readUpload(file));
              files.set(file, readUpload(file));
            }
          }
          expect(files.get('third.jpg')).toEqual(readUpload('third.jpg'));
          const skipped = note ? 1 : 0;
          if (folds) {
            await checkTransfer(archive, skipped, rows, await withCopies(rows, files));
            await getSource();
            checkIdentity();
          } else {
            // On a sensitive runner use the synthetic source bytes for the offline step.
            checkIdentity('Arrêt.');
            await expectRefused(archive);
          }
          const corrected = runGuide(archive, source);
          expect(corrected).not.toBeNull();
          const zip = new AdmZip(corrected!);
          expect(uploadEntries(corrected!)).toEqual(
            [...uploadEntries(archive), 'uploads/' + source.destination].sort(),
          );
          for (const name of uploadEntries(archive))
            expect(zip.readFile(name)).toEqual(original.readFile(name));
          const updated = rows.map((row) =>
            row.id === source.target.id ? { ...row, imagePath: source.destination } : row,
          );
          files.set(source.destination, source.response);
          const expected = await withCopies(updated, files);
          await checkTransfer(corrected!, skipped, updated, expected);
          await checkTransfer(await exportBackup(), 0, updated, expected);
        },
      );

      // Generate the expected missing copies independently from each stored original.
      async function withCopies(
        rows: Awaited<ReturnType<typeof recipes>>,
        files: Map<string, Buffer>,
      ) {
        const expected = new Map(files);
        for (const { imagePath } of rows) {
          const control = await storeUploadedImage(files.get(imagePath!)!);
          const copies = derivedVariantNames(control);
          for (const [index, name] of derivedVariantNames(imagePath!).entries()) {
            if (!expected.has(name)) expected.set(name, readUpload(copies[index]));
          }
        }
        return expected;
      }

      it('rejects a single wrong spelling and coexisting case variants on the source', async () => {
        await writeStoredPhoto(literal);
        await writeStoredPhoto('CoVeR.jpg');
        checkIdentity('Graphie absente, différente ou multiple');
        if (!volumeFolds(served, 'COVER.JPG')) {
          await writeStoredPhoto(served);
          await writeStoredPhoto('COVER.JPG');
          checkIdentity('Graphie absente, différente ou multiple');
        }
      });

      it('rejects both symbolic and extra hard links on the source', async () => {
        await writeStoredPhoto(literal);
        await writeStoredPhoto('other.jpg');
        fs.symlinkSync('other.jpg', uploadedFile(served));
        checkIdentity('Fichier non ordinaire ou plusieurs liens');
        fs.unlinkSync(uploadedFile(served));
        fs.linkSync(uploadedFile('other.jpg'), uploadedFile(served));
        checkIdentity('Fichier non ordinaire ou plusieurs liens');
      });

      it('stops on inconsistent source evidence or an uncertain association', async () => {
        const source = await transferSource();
        const archive = await exportBackup();
        for (const [index, value] of [
          'wrong ZIP',
          '0',
          'Sunset',
          hash(source.response),
          hash(source.file),
          'non',
        ].entries()) {
          expect(runGuide(archive, source, { [index]: value })).toBeNull();
        }
        for (const name of [literal, served]) {
          const zip = new AdmZip(archive);
          zip.deleteFile('uploads/' + name);
          expect(runGuide(zip.toBuffer(), source)).toBeNull();
        }
        await seedCocktail({ imagePath: literal });
        expect(runGuide(await exportBackup(), source)).toBeNull();
      });

      it('stops on ambiguous spellings, occupied names and absent but reserved variants', async () => {
        const source = await transferSource();
        const archive = await exportBackup();
        const { destination } = source;
        for (const name of ['COVER.JPG', destination, ...derivedVariantNames(destination)]) {
          expect(
            runGuide(
              withEntries(archive, { ['uploads/' + name.toUpperCase()]: 'occupied' }),
              source,
            ),
          ).toBeNull();
        }
        expect(
          runGuide(
            withEntries(archive, { 'uploads/café.jpg': 'one', 'uploads/cafe\u0301.jpg': 'two' }),
            source,
          ),
        ).toBeNull();
        const shared = destination.replace('.jpg', '.png');
        await seedCocktail({ imagePath: shared });
        await writeStoredPhoto(shared, await testImage({ format: 'png' }));
        expect(runGuide(await exportBackup(), source)).toBeNull();
      });
    });

    for (const extra of ['none', 'notes.txt']) {
      it.each([
        'missing.jpg#photo.jpg',
        'missing.jpg?raw=photo.jpg',
        'sub%2Fmissing.jpg',
        'sub%2Fbad%ZZ.jpg',
        'cover%2Dmain.jpg',
        'cover.jpg\t1x,other.jpg',
        '.hidden.jpg',
        'sub%2F.hidden.jpg',
        '%2e%2e%2Fcover.jpg',
      ])(`refuses an unavailable main URL for %s with ${extra}`, async (ref) => {
        await addReference(ref);
        await writeNamesakes(['cover.jpg', 'cover-main-480.webp']);
        if (extra !== 'none') await addNestedEntry(extra);
        await expectRefused(await exportBackup());
      });

      it.each([
        ['café.jpg', 'cafe\u0301.jpg'],
        ['cafe\u0301.jpg', 'café.jpg'],
        ['cover.jpg', 'cover.jpg'],
      ])(`checks the main URL for %s served as %s with ${extra}`, async (alias, root) => {
        const ref = alias + '#recipe.jpg';
        await addReference(ref);
        await writeNamesakes([root]);
        if (extra !== 'none') await addNestedEntry(extra);
        const archive = await exportBackup();
        if (alias !== root && !volumeFolds(alias, root)) return expectRefused(archive);
        const expected = readUpload(root);
        expect((await restoreInto(archive)).status).toBe(200);
        expect(await referencedNames()).toEqual([ref]);
        expect(
          (await request.get('/uploads/' + encodeURIComponent(alias)).expect(200)).body,
        ).toEqual(expected);
      });

      it(`preserves exact main URLs that differ only by case with ${extra}`, async () => {
        const roots = ['cover.jpg', 'COVER.JPG'];
        const refs = ['cover.jpg#first.jpg', 'COVER.JPG#second.jpg'];
        for (const ref of refs) await addReference(ref);
        if (extra !== 'none') await addNestedEntry(extra);
        const archive = await withPhotos(await exportBackup(), roots);
        if (volumeFolds(roots[0], roots[1])) return expectRefused(archive, /Two photo names/);
        const result = await restoreInto(archive);
        expect(result.status).toBe(200);
        expect(await referencedNames()).toEqual(refs);
        const zip = new AdmZip(archive);
        for (const root of roots) {
          expect((await request.get('/uploads/' + root).expect(200)).body).toEqual(
            zip.readFile('uploads/' + root),
          );
        }
      });

      it(`refuses an ambiguous main URL with ${extra}`, async () => {
        await addReference('Cover.jpg#photo.jpg');
        if (extra !== 'none') await addNestedEntry(extra);
        await expectRefused(
          await withPhotos(await exportBackup(), ['cover.jpg', 'COVER.JPG']),
          /Two photo names|restored safely at its expected path/,
        );
      });

      it(`rejects a link in place of a main URL with ${extra}`, async () => {
        await addReference('cover%2Dmain.jpg');
        if (extra !== 'none') await addNestedEntry(extra);
        const zip = new AdmZip(await exportBackup());
        zip.addFile('uploads/cover-main.jpg', Buffer.from('elsewhere')).attr =
          (0o120777 << 16) >>> 0;
        await expectRefused(zip.toBuffer());
      });

      it.each(['notes.txt holiday.jpg', 'notes.txt holiday,summer.jpg'])(
        `ignores text matching the first word of %s with ${extra}`,
        async (name) => {
          await addReference(name);
          fs.writeFileSync(uploadedFile('notes.txt'), 'notes');
          if (extra !== 'none') await addNestedEntry(extra);
          const expected = readUpload(name);
          const url = '/uploads/' + name.replace(' ', '%20');
          expect((await request.get(url).expect(200)).body).toEqual(expected);
          const result = await restoreInto(await exportBackup());
          expect(result.status).toBe(200);
          expect(result.body.skippedFiles).toBe(extra === 'none' ? 1 : 2);
          expect(await referencedNames()).toEqual([name]);
          expect((await request.get(url).expect(200)).body).toEqual(expected);
        },
      );

      it(`rejects text requested by the main URL with ${extra}`, async () => {
        await addReference('notes.txt#photo.jpg');
        fs.writeFileSync(uploadedFile('notes.txt'), 'notes');
        if (extra !== 'none') await addNestedEntry(extra);
        await expectRefused(await exportBackup());
      });

      it(`does not require a hypothetical srcset token with ${extra}`, async () => {
        const name = 'summer.jpg holiday.jpg';
        await addReference(name);
        if (extra !== 'none') await addNestedEntry(extra);
        const expected = readUpload(name);
        expect((await restoreInto(await exportBackup())).status).toBe(200);
        expect((await request.get('/uploads/summer.jpg%20holiday.jpg').expect(200)).body).toEqual(
          expected,
        );
      });
    }

    it.each([
      '0w',
      '0h 1w',
      '2h',
      '-1x',
      '1.x',
      '10w 20w',
      '1x 2x',
      '10w 1x',
      '1x extra',
      'type(a,b)',
    ])('ignores a srcset word with invalid descriptors %s before a comma', async (descriptors) => {
      const name = `notes.txt ${descriptors},other.jpg`;
      await addReference(name);
      fs.writeFileSync(uploadedFile('notes.txt'), 'notes');
      const expected = readUpload(name);
      const result = await restoreInto(await exportBackup());
      expect(result.status).toBe(200);
      expect(result.body.skippedFiles).toBe(1);
      expect(readUpload(name)).toEqual(expected);
    });

    it.each([
      ' 1x,other.jpg',
      ' 0x,other.jpg',
      ' .5e+1x,other.jpg',
      ' 0480w,other.jpg',
      ' 480w 320h,other.jpg',
      ' 320h 480w ,other.jpg',
      ' ,other.jpg',
      ', other.jpg',
      ',, other.jpg',
    ])('refuses a link at a real srcset candidate in cover.jpg%s', async (tail) => {
      await addReference('cover.jpg' + tail);
      const zip = new AdmZip(await exportBackup());
      zip.addFile('uploads/cover.jpg', Buffer.from('elsewhere')).attr = (0o120777 << 16) >>> 0;
      await expectRefused(zip.toBuffer());
    });

    it('refuses a root photo name too long for the destination volume', async () => {
      const name = 'a'.repeat(300) + '.jpg';
      await seedCocktail();
      const backup = await withDatabaseChanged(await exportBackup(), [
        `UPDATE "Cocktail" SET "imagePath" = '${name}'`,
      ]);
      await expectRefused(await withPhotos(backup, [name]));
    });

    it('refuses a missing main URL before an unrelated nested image can take its place', async () => {
      await addReference('missing.jpg#photo.jpg');
      await writeNamesakes(['sub/missing.jpg']);
      await expectRefused(await exportBackup());
    });

    it('refuses a real namesake flattened onto a width candidate with a close root spelling', async () => {
      await photosWithDistinctWidthSpellings();
      await writeNamesakes(['sub/cover-main-480.webp']);
      await expectRefused(
        await exportBackup(),
        /Two photo names|restored safely at its expected path/,
      );
    });

    it('checks the folder of a requested path against uncertain root candidates', async () => {
      await photosWithDistinctWidthSpellings();
      await addReference('cover-main-480.webp%2Fother.jpg');
      await expectRefused(
        await withPhotos(await exportBackup(), ['cover-main-480.webp/other.jpg']),
      );
    });

    it('keeps a requested width namesake in its own folder without flattening it', async () => {
      await photosWithDistinctWidthSpellings();
      await addReference('sub%2Fcover-main-480.webp');
      await writeNamesakes(['sub/cover-main-480.webp']);
      const paths = ['sub/cover-main-480.webp', 'COVER-MAIN-480.webp'];
      const bytes = paths.map(readUpload);
      const result = await restoreInto(await exportBackup());
      expect(result.status).toBe(200);
      expect(result.body.skippedFiles).toBe(0);
      expect(paths.map(readUpload)).toEqual(bytes);
    });

    it('refuses a link in place of a requested nested image', async () => {
      await addReference('cover.jpg');
      await addReference('sub%2Fcover.jpg');
      const zip = new AdmZip(await exportBackup());
      zip.addFile('uploads/sub/cover.jpg', Buffer.from('elsewhere')).attr = (0o120777 << 16) >>> 0;
      await expectRefused(zip.toBuffer());
    });

    it('refuses a link in place of a requested root alias beside its nested namesake', async () => {
      await addReference('cover.jpg#root.jpg');
      await addReference('sub%2Fcover.jpg');
      await writeNamesakes(['sub/cover.jpg']);
      const zip = new AdmZip(await exportBackup());
      zip.addFile('uploads/cover.jpg', Buffer.from('elsewhere')).attr = (0o120777 << 16) >>> 0;
      await expectRefused(zip.toBuffer());
    });

    it('ignores a query mention of a nested path', async () => {
      await addReference('cover.jpg');
      await addReference('cover.jpg?next=sub%2Fcover.jpg');
      await writeNamesakes(['sub/cover.jpg']);
      const result = await restoreInto(await exportBackup());
      expect(result.status).toBe(200);
      expect(result.body.skippedFiles).toBe(1);
      expect(uploadTree()).not.toContain('sub/cover.jpg');
    });

    it('refuses an ambiguous spelling of a requested nested image', async () => {
      await addReference('cover.jpg');
      await addReference('Sub%2Fcover.jpg');
      await expectRefused(await withPhotos(await exportBackup(), ['sub/cover.jpg']));
    });

    // Raw names, of the same length as the placeholder they replace
    it.each([
      ['aa', '..'],
      ['a', '.'],
      ['aa', '/a'],
      ['aa', 'a\0'],
      ['aaa', 'a\\b'],
      ['aaaaaaaaaa', '.restore-x'],
      ['aaaaaaaaaaaaaa', '.pre-restore-x'],
    ])('refuses a namesake whose folder is not a plain path (%j to %j)', async (from, to) => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      const archive = withRawEntryName(
        await withPhotos(await exportBackup(), [`${from}/${small}`]),
        `uploads/${from}/${small}`,
        `uploads/${to}/${small}`,
      );

      await expectRefused(archive);
    });

    it.each([
      'named like a restored photo',
      'below a restored photo',
      'named like the photo itself',
      'named like a copy to make again',
      'too long for the volume',
      'also a file of the archive',
      'also a link of the archive',
      'also a namesake, listed before',
      'also a namesake, listed after',
    ])('refuses a namesake whose folder is %s', async (kind) => {
      const {
        original,
        copies: [medium, small],
      } = await modernPhotoWithCopies();
      await writeStoredPhoto('extra.png');
      const folders: Record<string, string> = {
        'named like a restored photo': 'extra.png',
        'below a restored photo': 'extra.png/deeper',
        'named like the photo itself': original,
        'named like a copy to make again': medium,
        'too long for the volume': 'x'.repeat(300),
      };
      const nested = [`${folders[kind] ?? 'sub'}/${small}`];
      if (kind === 'also a file of the archive') nested.push('sub');
      if (kind === 'also a namesake, listed before') nested.unshift(`${nested[0]}/${medium}`);
      if (kind === 'also a namesake, listed after') nested.push(`${nested[0]}/${medium}`);
      const zip = new AdmZip(await withPhotos(await exportBackup(), nested), { noSort: true });
      // S_IFLNK in the Unix mode of the entry
      if (kind === 'also a link of the archive') {
        zip.addFile('uploads/sub', Buffer.from('elsewhere')).attr = (0o120777 << 16) >>> 0;
      }

      await expectRefused(zip.toBuffer());
    });

    const NFC = 'caf\u00e9';
    const NFD = 'cafe\u0301';

    it.each([
      ['Sub/cover.jpg', 'sub/other.jpg', 'Sub', 'sub'],
      [NFC + '/cover.jpg', NFD + '/other.jpg', NFC, NFD],
      ['sub/cover.jpg', 'sub/COVER.JPG', 'cover.jpg', 'COVER.JPG'],
    ])(
      'checks requested nested paths %s and %s on the staging volume',
      async (first, second, a, b) => {
        await addReference('cover.jpg');
        await addReference('other.jpg');
        await addReference(first.replace('/', '%2F'));
        await addReference(second.replace('/', '%2F').replace('COVER', '%43OVER'));
        const archive = await withPhotos(await exportBackup(), [first, second]);
        if (volumeFolds(a, b)) return expectRefused(archive);
        const result = await restoreInto(archive);
        expect(result.status).toBe(200);
        expect(result.body.skippedFiles).toBe(0);
        for (const name of [first, second]) {
          expect(readUpload(name)).toEqual(new AdmZip(archive).readFile('uploads/' + name));
        }
      },
    );

    it.each([
      ['two cases of a folder', 'Sub', 'sub'],
      ['two Unicode forms of a folder', NFD, NFC],
    ])('refuses namesakes in %s on a volume that takes them for one', async (_label, a, b) => {
      const {
        copies: [medium, small],
      } = await modernPhotoWithCopies();
      const archive = await withPhotos(await exportBackup(), [`${b}/${medium}`, `${a}/${small}`]);

      const simulated = foldSpelling(a, b);
      await expectRefused(archive);

      // A volume that tells them apart keeps both folders
      if (simulated) {
        vi.restoreAllMocks();
        expect((await restoreInto(archive)).status).toBe(200);
        expect(uploadTree()).toEqual(expect.arrayContaining([`${b}/${medium}`, `${a}/${small}`]));
      }
    });

    const SUFFIXES = ['-960.webp', '-480.webp', '-og.jpg'];

    it.each(
      SUFFIXES.flatMap((suffix) =>
        ORDERS.flatMap((order) =>
          ['the copy', 'the root file'].map((like) => [suffix, order, like] as const),
        ),
      ),
    )(
      'refuses a root file in another case in the place of the %s copy, %s, beside a namesake spelled like %s',
      async (suffix, order, like) => {
        const { copies } = await modernPhotoWithCopies();
        const copy = copies.find((name) => name.endsWith(suffix))!;
        const expected = readUpload(copy);
        const root = copy.toUpperCase();
        const nested = `sub/${like === 'the copy' ? copy : root}`;
        const archive = withLastEntries(
          await withPhotos(await exportBackup(), [root, nested]),
          inOrder(order, inUploads([root]), inUploads([nested])),
        );
        const simulated = foldSpelling(root, copy);

        await expectRefused(archive, /Two photo names/);

        // Two files on a volume that tells them apart: the copy has its own place
        if (simulated) {
          vi.restoreAllMocks();
          expect((await restoreInto(archive)).status).toBe(200);
          // There, a namesake spelled like the root file is an ordinary duplicate of it
          const restored = like === 'the copy' ? [root, nested, copy] : [root, copy];
          expect(uploadTree()).toEqual(expect.arrayContaining(restored));
          expect(readUpload(copy)).toEqual(expected);
        }
      },
    );

    /** Exports photos with one copy renamed by hand to another case, with other bytes. */
    async function exportWithRenamedCopy(copies: string[], copy: string) {
      const renamed = copy.toUpperCase();
      for (const name of copies) fs.rmSync(uploadedFile(name), { force: true });
      await writeNamesakes([renamed]);
      const archive = await exportBackup();
      expect(uploadEntries(archive)).toContain(`uploads/${renamed}`);
      expect(uploadEntries(archive)).not.toContain(`uploads/${copy}`);
      return { renamed, archive, sent: readUpload(renamed) };
    }

    const MODERN = '3f2b8c1e-5d4a-4b6f-9a7c-0e1d2c3b4a5f.webp';
    const SIBLING = MODERN.replace('.webp', '.jpg');

    interface StoredPhoto {
      name: string;
      damaged?: true;
      /** One byte over the upload limit. */
      large?: true;
      /** Decodes, but is too tall for its WebP copies. */
      tall?: true;
    }

    // Photos of one stem, in the order of the database
    const ABLE_TO_MAKE_COPIES: [string, StoredPhoto[]][] = [
      ['one modern photo', [{ name: MODERN }]],
      ['a legacy photo', [{ name: 'old.jpg' }]],
      ['a photo over the size limit', [{ name: MODERN, large: true }]],
      ['a legacy photo over the size limit', [{ name: 'old.jpg', large: true }]],
      ['two readable photos', [{ name: SIBLING }, { name: MODERN }]],
      [
        'a damaged photo, then a readable one',
        [{ name: MODERN, damaged: true }, { name: SIBLING }],
      ],
      [
        'a readable photo, then a damaged one',
        [{ name: SIBLING }, { name: MODERN, damaged: true }],
      ],
    ];
    const UNABLE_TO_MAKE_COPIES: [string, StoredPhoto[]][] = [
      ['one damaged modern photo', [{ name: MODERN, damaged: true }]],
      ['a damaged legacy photo', [{ name: 'old.jpg', damaged: true }]],
      ['a photo too tall for its copies', [{ name: 'old.jpg', tall: true }]],
      ['a damaged photo over the size limit', [{ name: MODERN, damaged: true, large: true }]],
      [
        'two damaged photos',
        [
          { name: SIBLING, damaged: true },
          { name: MODERN, damaged: true },
        ],
      ],
    ];

    /** Stores photos of one stem, each in its own cocktail, and returns the names of their copies. */
    async function storePhotos(photos: StoredPhoto[]): Promise<string[]> {
      for (const { name, damaged, large, tall } of photos) {
        const format = name.endsWith('.webp') ? 'webp' : 'jpeg';
        const size = tall ? { width: 400, height: 17000 } : { width: 1600, height: 1200 };
        let content = await testImage({ ...size, format });
        if (damaged) content.fill(0x2c, Math.floor(content.length / 2));
        if (large)
          content = Buffer.concat([content, Buffer.alloc(MAX_IMAGE_BYTES + 1 - content.length)]);
        // Neither its size nor its extension tells whether a photo decodes
        expect(await canDecodeStoredPhoto(content)).toBe(!damaged);
        await writeStoredPhoto(name, content);
        await seedCocktail({ imagePath: name });
      }
      await backfillImageVariants(prisma);
      return derivedVariantNames(photos[0].name);
    }

    const forEverySuffix = (cases: [string, StoredPhoto[]][]) =>
      SUFFIXES.flatMap((suffix) =>
        cases.map(([label, photos]) => [suffix, label, photos] as const),
      );

    it.each(forEverySuffix(ABLE_TO_MAKE_COPIES))(
      'refuses a root file alone in another case in the place of the %s copy of %s',
      async (suffix, _label, photos) => {
        const copies = await storePhotos(photos);
        const expected = copies.map(readUpload);
        const copy = copies.find((name) => name.endsWith(suffix))!;
        const { renamed, archive, sent } = await exportWithRenamedCopy(copies, copy);
        expect(expected).not.toContainEqual(sent);
        const simulated = foldSpelling(renamed, copy);

        await expectRefused(archive, /Two photo names/);

        // Two files on a volume that tells them apart: both are there after the backfill
        if (simulated) {
          vi.restoreAllMocks();
          const res = await restoreInto(archive);
          expect(res.status).toBe(200);
          expect(res.body.skippedFiles).toBe(0);
          const names = photos.map((photo) => photo.name);
          expect(uploadTree()).toEqual([...names, ...copies, renamed].sort());
          expect(readUpload(renamed)).toEqual(sent);
          expect(copies.map(readUpload)).toEqual(expected);
        }
      },
    );

    it.each(forEverySuffix(UNABLE_TO_MAKE_COPIES))(
      'still restores a root file alone in another case in the place of the %s copy of %s',
      async (suffix, _label, photos) => {
        const copies = await storePhotos(photos);
        const copy = copies.find((name) => name.endsWith(suffix))!;
        const { renamed, archive, sent } = await exportWithRenamedCopy(copies, copy);

        const expectRestored = async () => {
          const res = await restoreInto(archive);
          expect(res.status).toBe(200);
          expect(res.body.skippedFiles).toBe(0);
          expect(uploadTree()).toEqual([...photos.map((photo) => photo.name), renamed].sort());
          expect(readUpload(renamed)).toEqual(sent);
        };

        const simulated = foldSpelling(renamed, copy);
        await expectRestored();
        if (simulated) {
          vi.restoreAllMocks();
          await expectRestored();
        }
      },
    );

    it('refuses a root file in the place of a copy that fits WebP once a taller photo is reduced', async () => {
      // Above the 16383 pixels WebP allows on a side, but not once 960 px wide
      const size = { width: 1200, height: 17000 };
      const photo = await testImage(size);
      expect(await sharp(photo).metadata()).toMatchObject(size);
      expect(size.width * size.height).toBeLessThan(MAX_INPUT_PIXELS);
      await writeStoredPhoto('old.jpg', photo);
      await seedCocktail({ imagePath: 'old.jpg' });
      await backfillImageVariants(prisma);
      const copies = derivedVariantNames('old.jpg');
      const reduced = { format: 'webp', width: 960, height: 13600 };
      expect(await sharp(readUpload(copies[0])).metadata()).toMatchObject(reduced);
      const { renamed, archive } = await exportWithRenamedCopy(copies, copies[0]);
      foldSpelling(renamed, copies[0]);

      await expectRefused(archive, /Two photo names/);
    });

    it.each([
      ['refuses', 'has', ['old-960.webp']],
      ['still restores', 'lacks', []],
    ])(
      '%s a root file in the place of a copy when the archive %s the one the backfill makes first',
      async (outcome, _label, present) => {
        // Too tall for its 960 px copy, which stops the backfill before the 480 px one it could make
        await writeStoredPhoto('old.jpg', await testImage({ width: 960, height: 17000 }));
        await seedCocktail({ imagePath: 'old.jpg' });
        await writeNamesakes([...present, 'OLD-480.WEBP']);
        const archive = await exportBackup();
        foldSpelling('OLD-480.WEBP', 'old-480.webp');

        if (outcome === 'refuses') await expectRefused(archive, /Two photo names/);
        else expect((await restoreInto(archive)).status).toBe(200);
      },
    );

    it.each([
      ['OLD-960.WEBP', 'OLD-480.WEBP', '960 first'],
      ['OLD-960.WEBP', 'OLD-480.WEBP', '480 first'],
      // Exercise both the simulation and physical coexistence on case-insensitive hosts too.
      ['other-960.webp', 'other-480.webp', '960 first'],
    ])('checks the second root alias after skipping %s (%s, %s)', async (large, small, order) => {
      const original = await testImage({ width: 960, height: 17000 });
      await legacyPhotoWithoutCopies(original);
      const [medium, thumbnail, preview] = derivedVariantNames('old.jpg');
      const aliases = [large, small];
      await writeNamesakes(aliases);
      const sent = aliases.map(readUpload);
      const archive = withLastEntries(
        await exportBackup(),
        inUploads(order === '960 first' ? aliases : [small, large]),
      );
      const retry = new AdmZip(Buffer.from(archive), { noSort: true });
      retry.deleteFile(`uploads/${small}`);

      // Get the expected bytes from a real backfill with just the first path occupied.
      for (const alias of aliases) fs.unlinkSync(uploadedFile(alias));
      const supplied = await writeStoredPhoto(
        medium,
        await testImage({ width: 90, format: 'webp' }),
      );
      await backfillImageVariants(prisma);
      const expected = readUpload(thumbnail);
      expect(await sharp(expected).metadata()).toMatchObject({
        format: 'webp',
        width: 480,
        height: 8500,
      });

      const simulated = foldSpelling(large, medium, [small, thumbnail]);
      await expectRefused(archive, /Two photo names/);
      const restored = await importBackup(retry.toBuffer());
      expect(restored.status).toBe(200);
      expect(restored.body.skippedFiles).toBe(0);
      await backfillImageVariants(prisma);
      expect(uploadTree()).toEqual(['old.jpg', large, thumbnail, preview].sort());
      expect(await referencedNames()).toEqual(['old.jpg']);
      expect(readUpload('old.jpg').equals(original)).toBe(true);
      expect(readUpload(large)).toEqual(sent[0]);
      expect(readUpload(medium)).toEqual(sent[0]);
      expect(readUpload(thumbnail)).toEqual(expected);
      expect(restoreLeftovers()).toEqual([]);

      if (!simulated) return;
      vi.restoreAllMocks();
      // Without a 960 px copy the backfill fails before it can make the thumbnail.
      const separate = await restoreInto(archive);
      expect(separate.status).toBe(200);
      expect(separate.body.skippedFiles).toBe(0);
      expect(uploadTree()).toEqual(['old.jpg', ...aliases].sort());
      expect(aliases.map(readUpload)).toEqual(sent);
      expect(readUpload('old.jpg').equals(original)).toBe(true);

      const withMedium = new AdmZip(Buffer.from(archive), { noSort: true });
      withMedium.addFile(`uploads/${medium}`, supplied);
      const together = await restoreInto(withMedium.toBuffer());
      expect(together.status).toBe(200);
      expect(together.body.skippedFiles).toBe(0);
      expect(uploadTree()).toEqual(['old.jpg', ...aliases, medium, thumbnail, preview].sort());
      expect(aliases.map(readUpload)).toEqual(sent);
      expect(readUpload('old.jpg').equals(original)).toBe(true);
      expect(readUpload(medium)).toEqual(supplied);
      expect(readUpload(thumbnail)).toEqual(expected);
    });

    it('checks the preview alias only when both impossible WebP paths are occupied', async () => {
      await legacyPhotoWithoutCopies(await testImage({ width: 400, height: 17000 }));
      const aliases = ['OLD-960.WEBP', 'OLD-480.WEBP'];
      await writeNamesakes(aliases);
      const sent = aliases.map(readUpload);
      const both = await exportBackup();
      const preview = await writeStoredPhoto('OLD-OG.JPG', await testImage());
      const all = await exportBackup();
      const gap = new AdmZip(Buffer.from(all));
      gap.deleteFile('uploads/OLD-480.WEBP');
      foldSpelling(
        aliases[0],
        'old-960.webp',
        [aliases[1], 'old-480.webp'],
        ['OLD-OG.JPG', 'old-og.jpg'],
      );
      expect((await restoreInto(gap.toBuffer())).status).toBe(200);
      expect(readUpload('OLD-OG.JPG')).toEqual(preview);
      await expectRefused(all, /Two photo names/);
      expect((await restoreInto(both)).status).toBe(200);
      expect(aliases.map(readUpload)).toEqual(sent);
      expect(uploadTree()).toEqual(['old.jpg', ...aliases, 'old-og.jpg'].sort());
    });

    it('refuses a root file in another Unicode form in the place of a legacy copy', async () => {
      const [, copy] = await storePhotos([{ name: `${NFC}.jpg` }]);
      const spelling = `${NFD}-480.webp`;
      fs.rmSync(uploadedFile(copy));
      const archive = await withPhotos(await exportBackup(), [spelling]);

      foldSpelling(spelling, copy);

      await expectRefused(archive, /Two photo names/);
    });

    it.each([
      ['the copy of another photo', ['A.jpg', 'a.png'], 'A-480.webp', 'a-480.webp'],
      ['another photo', ['old.jpg', 'OLD-480.WEBP'], 'OLD-480.WEBP', 'old-480.webp'],
    ])(
      'restores an export where %s has the place of a copy under its own name',
      async (_label, photos, kept, copy) => {
        for (const name of photos) {
          await writeStoredPhoto(name);
          await seedCocktail({ imagePath: name });
        }
        // What the backfill leaves on a volume with one file for the two names
        if (!photos.includes(kept)) await writeNamesakes([kept]);
        const sent = readUpload(kept);
        const archive = await exportBackup();
        foldSpelling(kept, copy);

        const res = await restoreInto(archive);

        expect(res.status).toBe(200);
        expect(res.body.skippedFiles).toBe(0);
        expect(await referencedNames()).toEqual(photos);
        expect(readUpload(kept)).toEqual(sent);
      },
    );

    it.each(['old-480.webp', 'OLD-480.WEBP'])(
      'still flattens a nested file %s in the place of a legacy copy',
      async (name) => {
        await storePhotos([{ name: 'old.jpg' }]);
        fs.rmSync(uploadedFile('old-480.webp'));
        const archive = await withPhotos(await exportBackup(), [`sub/${name}`, 'extra.webp']);
        const sent = new AdmZip(archive).getEntry(`uploads/sub/${name}`)!.getData();
        foldSpelling('OLD-480.WEBP', 'old-480.webp');

        const res = await restoreInto(archive);

        expect(res.status).toBe(200);
        expect(res.body.skippedFiles).toBe(0);
        expect(readUpload(name)).toEqual(sent);
      },
    );

    it.each(ORDERS)(
      'refuses a root file in the place of a legacy copy beside its nested duplicate, %s',
      async (order) => {
        await storePhotos([{ name: 'old.jpg' }]);
        fs.rmSync(uploadedFile('old-480.webp'));
        const [root, nested] = ['OLD-480.WEBP', 'sub/OLD-480.WEBP'];
        const archive = withLastEntries(
          await withPhotos(await exportBackup(), [root, nested]),
          inOrder(order, inUploads([root]), inUploads([nested])),
        );
        foldSpelling(root, 'old-480.webp');

        await expectRefused(archive, /Two photo names/);
      },
    );

    it.each(
      SUFFIXES.flatMap((suffix) =>
        ['alone', 'beside the exact one'].map((beside) => [suffix, beside] as const),
      ),
    )(
      'keeps a namesake of the %s copy spelled in another case in its folder, %s',
      async (suffix, beside) => {
        const { original, copies } = await modernPhotoWithCopies();
        const copy = copies.find((name) => name.endsWith(suffix))!;
        const expected = copies.map(readUpload);
        const spelling = copy.toUpperCase();
        const nested = [`other/${spelling}`];
        if (beside === 'beside the exact one') nested.push(`sub/${copy}`);
        const archive = await withPhotos(await exportBackup(), nested);
        const sent = nested.map((name) =>
          new AdmZip(archive).getEntry(`uploads/${name}`)!.getData(),
        );
        const simulated = foldSpelling(spelling, copy);

        const res = await restoreInto(archive);

        expect(res.status).toBe(200);
        expect(res.body.skippedFiles).toBe(0);
        expect(uploadTree()).toEqual([original, ...copies, ...nested].sort());
        expect(nested.map(readUpload)).toEqual(sent);
        expect(copies.map(readUpload)).toEqual(expected);

        // A volume that tells them apart has no namesake to protect: flattened as before
        if (simulated) {
          vi.restoreAllMocks();
          expect((await restoreInto(archive)).status).toBe(200);
          expect(readUpload(spelling)).toEqual(sent[0]);
          expect(copies.map(readUpload)).toEqual(expected);
        }
      },
    );

    it.each(ORDERS)(
      'refuses two spellings of a namesake in one folder on a volume with one file for them, %s',
      async (order) => {
        const {
          copies: [, small],
        } = await modernPhotoWithCopies();
        const spelling = small.toUpperCase();
        const names = [`sub/${spelling}`, `sub/${small}`];
        if (order === 'root first') names.reverse();
        const archive = await withPhotos(await exportBackup(), names);
        const simulated = foldSpelling(spelling, small);

        await expectRefused(archive);

        if (simulated) {
          vi.restoreAllMocks();
          expect((await restoreInto(archive)).status).toBe(200);
          expect(uploadTree()).toEqual(expect.arrayContaining([spelling, `sub/${small}`, small]));
        }
      },
    );

    it.each(ORDERS)(
      'keeps the first of two duplicates of a copy its photo cannot make, %s',
      async (order) => {
        const {
          original,
          copies,
          copies: [, small],
        } = await modernPhotoWithCopies();
        const damaged = readUpload(original);
        damaged.fill(0x2c, Math.floor((damaged.length * 3) / 4));
        fs.writeFileSync(uploadedFile(original), damaged);
        for (const name of copies) fs.rmSync(uploadedFile(name));
        const spelling = small.toUpperCase();
        const nested = `sub/${spelling}`;
        const archive = withLastEntries(
          await withPhotos(await exportBackup(), [spelling, nested]),
          inOrder(order, inUploads([spelling]), inUploads([nested])),
        );
        const first = order === 'nested first' ? nested : spelling;
        const expected = new AdmZip(archive).getEntry(`uploads/${first}`)!.getData();
        foldSpelling(spelling, small);

        const res = await restoreInto(archive);

        expect(res.status).toBe(200);
        expect(res.body.skippedFiles).toBe(1);
        expect(readUpload(spelling)).toEqual(expected);
      },
    );

    it('refuses a folder named like a copy to make again in another case', async () => {
      const {
        copies: [medium, small],
      } = await modernPhotoWithCopies();
      const spelling = medium.toUpperCase();
      const archive = await withPhotos(await exportBackup(), [`${spelling}/${small}`]);

      foldSpelling(spelling, medium);

      await expectRefused(archive);
    });

    /** A legacy photo whose copies an old archive did not bring. */
    async function legacyPhotoWithoutCopies(content?: Buffer): Promise<void> {
      await writeStoredPhoto('old.jpg', content);
      await seedCocktail({ name: 'Legacy', imagePath: 'old.jpg' });
    }

    it.each([
      'old-960.webp',
      'old-480.webp',
      'old-og.jpg',
      // The name the backfill writes a copy under before renaming it
      '.old-480.webp.partial',
    ])('refuses a folder %s that would keep a legacy copy from being made', async (folder) => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      await legacyPhotoWithoutCopies();
      const archive = await withPhotos(await exportBackup(), [`${folder}/${small}`]);

      await expectRefused(archive);
    });

    it('refuses a folder in the place of a legacy copy in another case', async () => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      await legacyPhotoWithoutCopies();
      const archive = await withPhotos(await exportBackup(), [`OLD-480.WEBP/${small}`]);

      foldSpelling('OLD-480.WEBP', 'old-480.webp');

      await expectRefused(archive);
    });

    it('refuses a folder in the place of a copy two photos share', async () => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      const shared = await sharedPhotosWithCopies();
      for (const name of shared.copies) fs.rmSync(uploadedFile(name));
      const archive = await withPhotos(await exportBackup(), [`${shared.copies[0]}/${small}`]);

      await expectRefused(archive);
    });

    it.each(['old-480.webp', 'old-og.jpg'])(
      'keeps a folder %s where no photo can make that copy',
      async (folder) => {
        const {
          original,
          copies,
          copies: [, small],
        } = await modernPhotoWithCopies();
        const expected = copies.map(readUpload);
        await legacyPhotoWithoutCopies(Buffer.from('damaged JPEG'));
        const nested = `${folder}/${small}`;
        const archive = await withPhotos(await exportBackup(), [nested]);

        const res = await restoreInto(archive);

        expect(res.status).toBe(200);
        expect(res.body.skippedFiles).toBe(0);
        expect(uploadTree()).toEqual([original, ...copies, 'old.jpg', nested].sort());
        expect(copies.map(readUpload)).toEqual(expected);
        // The link preview keeps the photo itself: a folder is no JPEG copy
        expect(previewImageName('old.jpg')).toBe('old.jpg');
      },
    );

    it.each([
      [400, 'old-480.webp', []],
      [400, '.old-480.webp.partial', ['old-960.webp']],
      // The 480 px copy would fit, but the missing 960 px copy stops the backfill first.
      [960, 'old-480.webp', []],
      [960, '.old-480.webp.partial', []],
    ] as const)(
      'restores a %i × 17000 photo with a folder at %s the backfill cannot reach',
      async (width, folder, present) => {
        const { original, copies } = await modernPhotoWithCopies();
        const nested = `${folder}/${copies[1]}`;
        await legacyPhotoWithoutCopies(await testImage({ width, height: 17000 }));
        await writeNamesakes([...present, nested]);
        const files = [original, ...copies, 'old.jpg', ...present, nested];
        const expected = files.map(readUpload);
        const archive = await exportBackup();
        expect(uploadEntries(archive)).not.toContain(`uploads/${copies[1]}`);

        const res = await restoreInto(archive);

        expect(res.status, res.body.error).toBe(200);
        expect(res.body.skippedFiles).toBe(0);
        expect(await referencedNames()).toEqual([original, 'old.jpg']);
        expect(await backfillImageVariants(prisma)).toEqual({ created: 0, failed: 1 });
        expect(uploadTree()).toEqual(files.slice().sort());
        expect(files.map(readUpload)).toEqual(expected);
        expect(restoreLeftovers()).toEqual([]);
      },
    );

    it.each([
      ['old-480.webp', 'file'],
      ['.old-480.webp.partial', 'file'],
      ['.old-480.webp.partial', 'folder'],
    ])(
      'refuses a folder at %s when the backfill skips a %s at the 960 px path',
      async (folder, kind) => {
        const { copies } = await modernPhotoWithCopies();
        await legacyPhotoWithoutCopies(await testImage({ width: 960, height: 17000 }));
        // Even a folder at the impossible 960 px copy lets the backfill reach 480 px.
        const kept = kind === 'file' ? 'old-960.webp' : `old-960.webp/${copies[0]}`;
        await writeNamesakes([kept]);
        const existing = readUpload(kept);
        const archive = await exportBackup();
        await expectRefused(await withPhotos(archive, [`${folder}/${copies[1]}`]));

        const res = await importBackup(archive);
        expect(res.status).toBe(200);
        expect(res.body.skippedFiles).toBe(0);
        await backfillImageVariants(prisma);
        expect(readUpload(kept)).toEqual(existing);
        expect(await sharp(readUpload('old-480.webp')).metadata()).toMatchObject({
          format: 'webp',
          width: 480,
          height: 8500,
        });
      },
    );

    it.each([
      ['old-480.webp', 'OLD-480.WEBP', false],
      ['old-og.jpg', 'OLD-OG.JPG', false],
      ['old-480.webp', 'OLD-480.WEBP', true],
      // Exercise coexistence even on a volume that ignores case.
      ['old-480.webp', 'other-480.webp', false],
    ] as const)(
      'rechecks the root alias of %s after restoring a folder (%s, shared: %s)',
      async (copy, alias, shared) => {
        const { copies } = await modernPhotoWithCopies();
        if (shared) {
          await writeStoredPhoto(
            'old.png',
            await testImage({ width: 400, height: 17000, format: 'png' }),
          );
          await seedCocktail({ imagePath: 'old.png' });
        }
        await legacyPhotoWithoutCopies(await testImage({ width: 960, height: 17000 }));
        const other = await writeStoredPhoto(alias, await testImage({ width: 81, format: 'webp' }));
        const withoutFolder = await exportBackup();
        const nested = `old-960.webp/${copies[0]}`;
        await writeNamesakes([nested]);
        const kept = readUpload(nested);
        const archive = await exportBackup();
        fs.unlinkSync(uploadedFile(alias));
        const withoutAlias = await exportBackup();
        await backfillImageVariants(prisma);
        const expected = readUpload(copy);
        expect(expected).not.toEqual(other);

        const simulated = foldSpelling(alias, copy);
        const first = await restoreInto(withoutFolder);
        expect(first.status).toBe(200);
        expect(readUpload(alias)).toEqual(other);
        await expectRefused(archive, /Two photo names/);

        vi.restoreAllMocks();
        const restored = await restoreInto(simulated ? archive : withoutAlias);
        expect(restored.status).toBe(200);
        expect(restored.body.skippedFiles).toBe(0);
        expect(readUpload(nested)).toEqual(kept);
        expect(readUpload(copy)).toEqual(expected);
        if (simulated) expect(readUpload(alias)).toEqual(other);
        expect(restoreLeftovers()).toEqual([]);
      },
    );

    it('rechecks the root alias of a preview only after both impossible WebP paths are occupied', async () => {
      const { copies } = await modernPhotoWithCopies();
      await legacyPhotoWithoutCopies(await testImage({ width: 400, height: 17000 }));
      const alias = 'OLD-OG.JPG';
      const sent = await writeStoredPhoto(alias, await testImage());
      await writeNamesakes([`old-960.webp/${copies[0]}`]);
      const first = await exportBackup();
      const both = await withPhotos(first, [`old-480.webp/${copies[1]}`]);
      foldSpelling(alias, 'old-og.jpg');

      expect((await restoreInto(first)).status).toBe(200);
      expect(readUpload(alias)).toEqual(sent);
      await expectRefused(both, /Two photo names/);
    });

    it('reports an existing root alias collision before an invalid folder', async () => {
      const { copies } = await modernPhotoWithCopies();
      await legacyPhotoWithoutCopies();
      await writeNamesakes(['OLD-480.WEBP']);
      const archive = await withPhotos(await exportBackup(), [`old.jpg/${copies[1]}`]);
      foldSpelling('OLD-480.WEBP', 'old-480.webp');

      await expectRefused(archive, /Two photo names/);
    });

    it('keeps a folder named like the temporary file of a copy already there', async () => {
      const {
        original,
        copies,
        copies: [, small],
      } = await modernPhotoWithCopies();
      await legacyPhotoWithoutCopies();
      await writeNamesakes(['old-480.webp']);
      const legacyCopy = readUpload('old-480.webp');
      const nested = `.old-480.webp.partial/${small}`;
      const archive = await withPhotos(await exportBackup(), [nested]);
      const sent = new AdmZip(archive).getEntry(`uploads/${nested}`)!.getData();

      const res = await restoreInto(archive);

      expect(res.status).toBe(200);
      expect(res.body.skippedFiles).toBe(0);
      const legacy = ['old.jpg', ...derivedVariantNames('old.jpg')];
      expect(uploadTree()).toEqual([original, ...copies, ...legacy, nested].sort());
      expect(readUpload('old-480.webp')).toEqual(legacyCopy);
      expect(readUpload(nested)).toEqual(sent);
    });

    it('refuses a folder named like the temporary file of the one copy still to make', async () => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      await legacyPhotoWithoutCopies();
      await writeNamesakes(['old-480.webp']);
      const archive = await withPhotos(await exportBackup(), [`.old-960.webp.partial/${small}`]);

      await expectRefused(archive);
    });

    it('lets the backfill make legacy copies beside namesakes it puts back', async () => {
      const {
        original,
        copies,
        copies: [, small],
      } = await modernPhotoWithCopies();
      const expected = copies.map(readUpload);
      await legacyPhotoWithoutCopies();
      await writeNamesakes([`sub/${small}`]);
      const kept = readUpload(`sub/${small}`);

      const res = await restoreInto(await exportBackup());

      expect(res.status).toBe(200);
      expect(res.body.skippedFiles).toBe(0);
      const legacy = ['old.jpg', ...derivedVariantNames('old.jpg')];
      expect(uploadTree()).toEqual([original, ...copies, ...legacy, `sub/${small}`].sort());
      expect(copies.map(readUpload)).toEqual(expected);
      expect(readUpload(`sub/${small}`)).toEqual(kept);
    });

    it('looks for the main photos before any work that grows with them', async () => {
      const {
        original,
        copies: [, small],
      } = await modernPhotoWithCopies();
      await writeNamesakes([`sub/${small}`]);
      const zip = new AdmZip(await exportBackup());
      zip.deleteFile(`uploads/${original}`);
      const createDir = vi.spyOn(fs, 'mkdtempSync');

      await expectRefused(zip.toBuffer(), /Missing main photos: 1/);

      expect(createDir).not.toHaveBeenCalled();
    });

    it('refuses a namesake that this volume takes for a folder made just before it', async () => {
      const {
        copies: [medium, small],
      } = await modernPhotoWithCopies();
      const spelling = small.toUpperCase();
      const names = [`sub/${spelling}/${medium}`, `sub/${small}`];
      const archive = await withPhotos(await exportBackup(), names);

      foldSpelling(spelling, small);

      await expectRefused(archive);
    });

    it('keeps flattening the namesakes of a photo that cannot make its copies', async () => {
      const {
        original,
        copies: [medium, small],
      } = await modernPhotoWithCopies();
      const damaged = readUpload(original);
      damaged.fill(0x2c, Math.floor((damaged.length * 3) / 4));
      fs.writeFileSync(uploadedFile(original), damaged);
      for (const name of [medium, small]) fs.rmSync(uploadedFile(name));
      const folder = await withPhotos(await exportBackup(), [`aa/${small}`, `${medium}/${medium}`]);
      const archive = withRawEntryName(folder, `uploads/aa/${small}`, `uploads/../${small}`);

      const res = await restoreInto(archive);

      expect(res.status).toBe(200);
      expect(res.body.skippedFiles).toBe(0);
      expect(uploadTree().filter((name) => name.includes('/'))).toEqual([]);
      expect(uploadTree()).toEqual(expect.arrayContaining([original, medium, small]));
    });

    it.each([
      ['EILSEQ', 400],
      ['EINVAL', 400],
      ['EACCES', 500],
      ['ENOSPC', 500],
    ])('answers a folder the volume fails to make with %s by %i', async (code, status) => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      await writeNamesakes([`sub/${small}`]);
      const archive = await exportBackup();
      const before = uploadTree();
      const mkdir = fs.mkdirSync;
      vi.spyOn(fs, 'mkdirSync').mockImplementation(((
        file: string,
        options?: fs.MakeDirectoryOptions,
      ) => {
        if (path.basename(file) === 'sub') throw Object.assign(new Error(code), { code });
        return mkdir(file, options);
      }) as typeof fs.mkdirSync);

      expect((await importBackup(archive)).status).toBe(status);

      expect(uploadTree()).toEqual(before);
      expect(restoreLeftovers()).toEqual([]);
    });

    it('keeps the live data when a namesake cannot be written back', async () => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      await writeNamesakes([`sub/${small}`]);
      const archive = await exportBackup();
      const before = uploadTree();
      const contents = before.map(readUpload);
      const write = fs.writeFileSync;
      vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
        if (typeof file === 'string' && file.endsWith(path.join('sub', small)))
          throw Object.assign(new Error('Disk full'), { code: 'ENOSPC' });
        write(file, data, options);
      });

      expect((await importBackup(archive)).status).toBe(500);

      expect(uploadTree()).toEqual(before);
      expect(before.map(readUpload)).toEqual(contents);
      expect(restoreLeftovers()).toEqual([]);
    });

    it('counts the files it leaves out as before, beside namesakes it puts back', async () => {
      const {
        original,
        copies: [, small],
      } = await modernPhotoWithCopies();
      await writeStoredPhoto('extra.png');
      await writeNamesakes([`sub/${small}`, 'sub/extra.png']);
      fs.writeFileSync(uploadedFile('sub/notes.txt'), 'notes');
      fs.symlinkSync('../extra.png', uploadedFile('sub/link.png'));
      const archive = await exportBackup();

      const res = await restoreInto(archive);

      // The note, the link and the second extra.png
      expect(res.body.skippedFiles).toBe(3);
      expect(uploadTree()).toEqual(
        [original, ...derivedVariantNames(original), 'extra.png', `sub/${small}`].sort(),
      );
    });

    it('never follows a live link in the place of a folder it makes', async () => {
      const {
        copies: [, small],
      } = await modernPhotoWithCopies();
      await writeNamesakes([`sub/${small}`]);
      const expected = readUpload(`sub/${small}`);
      const archive = await exportBackup();
      emptyUploadDir();
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-outside-'));
      try {
        fs.symlinkSync(outside, uploadedFile('sub'));

        expect((await importBackup(archive)).status).toBe(200);

        expect(fs.readdirSync(outside)).toEqual([]);
        expect(fs.lstatSync(uploadedFile('sub')).isDirectory()).toBe(true);
        expect(readUpload(`sub/${small}`)).toEqual(expected);
      } finally {
        fs.rmSync(outside, { recursive: true, force: true });
      }
    });

    it('rolls a failed switch back over folders on both sides', async () => {
      const { copies } = await modernPhotoWithCopies();
      await writeNamesakes(nestedCopies(copies));
      const archive = await exportBackup();
      emptyUploadDir();
      await writeStoredPhoto('live.jpg');
      await writeNamesakes(['sub/live.webp', 'other']);
      const before = uploadTree();
      const contents = before.map(readUpload);
      vi.spyOn(prisma, '$connect').mockRejectedValueOnce(new Error('connect failed'));

      expect((await importBackup(archive)).status).toBe(500);

      expect(uploadTree()).toEqual(before);
      expect(before.map(readUpload)).toEqual(contents);
      expect(restoreLeftovers()).toEqual([]);
      // No recovery is required: the instance still answers
      expect((await request.get('/api/cocktails').set(await currentSessionHeader())).status).toBe(
        200,
      );
    });
  });
});

describe('backup in WAL mode', () => {
  it('should export writes that are still in the WAL file', async () => {
    await seedIngredient({ name: 'Lime' });

    const backup = await exportBackup();

    expect(await ingredientNamesInBackup(backup)).toEqual(['Lime']);
  });

  it('should restore a backup over newer writes, and keep the restore after later writes', async () => {
    await seedIngredient({ name: 'Lime' });
    const backup = await exportBackup();
    await seedIngredient({ name: 'Mint' });
    await seedIngredient({ name: 'Sugar' });

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(await ingredientNames()).toEqual(['Lime']);

    await seedIngredient({ name: 'Basil' });
    // Reopening forces SQLite to read the file again, WAL included
    await prisma.$disconnect();
    expect(await ingredientNames()).toEqual(['Basil', 'Lime']);
    const [integrity] =
      await prisma.$queryRawUnsafe<{ integrity_check: string }[]>('PRAGMA integrity_check;');
    expect(integrity.integrity_check).toBe('ok');
  });
});

/** A refused restore and a successful retry must leave different rows, photos and access. */
async function exportThenReplaceCocktail() {
  const saved = await writeStoredPhoto('saved.jpg', await testImage());
  await seedCocktail({ name: 'Saved', imagePath: 'saved.jpg' });
  const backup = await exportBackup();
  await prisma.cocktail.deleteMany();
  emptyUploadDir();
  const live = await writeStoredPhoto('live.jpg', await testImage({ width: 100 }));
  const cocktail = await seedCocktail({ name: 'Live', imagePath: 'live.jpg' });
  const session = await currentSessionHeader();
  const { header: apiToken } = await seedApiToken();
  const copiesBefore = preRestoreCopies();
  const inode = fs.statSync(dbPath).ino;

  async function expectLive() {
    expect(fs.statSync(dbPath).ino).toBe(inode);
    expect(await prisma.cocktail.findMany()).toEqual([cocktail]);
    expect(uploadDirContent()).toEqual(['live.jpg']);
    expect(fs.readFileSync(uploadedFile('live.jpg'))).toEqual(live);
    await request.get('/api/auth/me').set(session).expect(200);
    expect(preRestoreCopies()).toEqual(copiesBefore);
    expect(fs.existsSync(sessionFloorPath(dbPath))).toBe(false);
    expect(restoreLeftovers()).toEqual([]);
  }

  return { backup, saved, session, apiToken, copiesBefore, inode, expectLive };
}

describe('restore and external writers', () => {
  const diagnostics = {
    delete: 'SQLite restore refused before replacement: the DELETE journal database is busy',
    wal: 'SQLite WAL checkpoint could not complete: the database is busy',
  };

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await configureSqlite(prisma, {});
  });

  it('restores normally in DELETE and leaves the database writable', async () => {
    vi.stubEnv('SQLITE_WAL', 'false');
    expect(await configureSqlite()).toBe('delete');
    await serveWithoutLockWait();
    await seedIngredient({ name: 'Lime' });
    const backup = await exportBackup();
    await seedIngredient({ name: 'Sugar' });
    expect((await importBackup(backup)).status).toBe(200);
    await seedIngredient({ name: 'Basil' });
    await prisma.$disconnect();
    expect(await ingredientNames()).toEqual(['Basil', 'Lime']);
    expect(await prisma.$queryRaw`PRAGMA main.journal_mode`).toEqual([{ journal_mode: 'delete' }]);
  });

  it('reports an invalid archive before checking for a DELETE writer', async () => {
    expect(await configureSqlite(prisma, { SQLITE_WAL: 'false' })).toBe('delete');
    await serveWithoutLockWait();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await withDatabaseLock('writer', async () => {
      expect((await importBackup(Buffer.from('not a zip archive'))).status).toBe(400);
      expect(log).not.toHaveBeenCalled();
    });
  });

  it.each(['delete', 'wal'] as const)(
    'checks the effective %s mode even if the configured mode differs',
    async (journal) => {
      vi.stubEnv('SQLITE_WAL', String(journal !== 'wal'));
      expect(await configureSqlite(prisma, { SQLITE_WAL: String(journal === 'wal') })).toBe(
        journal,
      );
      await serveWithoutLockWait();
      const backup = await exportBackup();
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await withDatabaseLock('writer', async () => {
        const res = await importBackup(backup);
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'Internal server error' });
        expect(log).toHaveBeenCalledExactlyOnceWith(new Error(diagnostics[journal]));
      });
    },
  );

  it.each([
    ['delete', 'commit'],
    ['delete', 'rollback'],
    ['wal', 'commit'],
    ['wal', 'rollback'],
  ] as const)(
    'preserves the live files and session through %s refusal and external %s',
    async (journal, finish) => {
      vi.stubEnv('SQLITE_WAL', String(journal === 'wal'));
      expect(await configureSqlite()).toBe(journal);
      await serveWithoutLockWait();
      const { backup, saved, session, apiToken, copiesBefore, inode, expectLive } =
        await exportThenReplaceCocktail();
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const restore = () =>
        request
          .post('/api/backup/import')
          .set(session)
          .set('Accept-Language', 'fr')
          .attach('backup', backup, 'backup.zip');

      await withDatabaseLock({ ingredient: 'Mint', finish }, async () => {
        const sideFile = dbPath + (journal === 'wal' ? '-wal' : '-journal');
        const before = fs.statSync(sideFile);
        const res = await restore();
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'Erreur interne du serveur' });
        expect(res.headers).not.toHaveProperty('retry-after');
        expect(log).toHaveBeenCalledExactlyOnceWith(new Error(diagnostics[journal]));
        expect(fs.statSync(sideFile)).toMatchObject({ ino: before.ino, size: before.size });
        expect(await ingredientNames()).toEqual([]);
        await expectLive();
        expect(await prisma.$queryRaw`PRAGMA busy_timeout`).toEqual([{ timeout: 0n }]);
      });

      const expected = finish === 'commit' ? ['Mint'] : [];
      await expectLive();
      expect(await prisma.$queryRaw`PRAGMA busy_timeout`).toEqual([{ timeout: 0n }]);
      expect(await ingredientNames()).toEqual(expected);
      await request.get('/api/units').set(apiToken).expect(200);

      await restore().expect(200);
      await backfillImageVariants(prisma);
      const copy = await withNewCopy(copiesBefore, (client) => client.ingredient.findMany());
      expect(copy.map((item) => item.name)).toEqual(expected);
      expect(fs.statSync(dbPath).ino).not.toBe(inode);
      expect(await prisma.$queryRaw`PRAGMA busy_timeout`).toEqual([{ timeout: 0n }]);
      await request.get('/api/auth/me').set(session).expect(401);
      await request.get('/api/units').set(apiToken).expect(401);
      await prisma.$disconnect();
      expect(await cocktailNames()).toEqual(['Saved']);
      expect(await ingredientNames()).toEqual([]);
      expect(await prisma.$queryRaw`PRAGMA integrity_check`).toEqual([{ integrity_check: 'ok' }]);
      expect(fs.readFileSync(uploadedFile('saved.jpg'))).toEqual(saved);
      expect(fs.existsSync(uploadedFile('live.jpg'))).toBe(false);
    },
  );
});

describe('pre-restore retention', () => {
  const saved = preRestoreDir + '-saved';
  const entry = (name: string) => path.join(preRestoreDir, name);
  const file = (name: string) =>
    name.endsWith('.copy') ? path.join(entry(name), 'copy.db') : entry(name);
  const hash = (name: string) => crypto.hash('sha256', fs.readFileSync(file(name)));
  const nameAt = (ms: number) => `pre-restore-20261229-080000${String(ms).padStart(3, '0')}.db`;
  const generation = (ms: number, suffix = '') => nameAt(ms).slice(0, -3) + suffix + '.v1.copy';
  const legacy = (ms: number, suffix = '') => nameAt(ms).slice(0, -3) + suffix + '.copy';
  const proof = (name: string) =>
    fs.readdirSync(entry(name)).find((item) => item.startsWith('owner-'))!;
  const marker = (name: string) => path.join(entry(name), 'complete');
  const now = new Date('2026-12-29T08:00:00.500Z');

  beforeEach(() => {
    // Other restore tests may already have filled the quota in this test database.
    if (fs.existsSync(preRestoreDir)) fs.renameSync(preRestoreDir, saved);
    fs.mkdirSync(preRestoreDir);
    vi.useFakeTimers({ toFake: ['Date'], now });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fs.rmSync(preRestoreDir, { recursive: true });
    if (fs.existsSync(saved)) fs.renameSync(saved, preRestoreDir);
  });

  function populate(archive: string | Buffer, start = 100) {
    const bytes = new AdmZip(archive).getEntry('database.db')!.getData();
    const names = Array.from({ length: 10 }, (_, i) => nameAt(start + i));
    for (const name of names) fs.writeFileSync(file(name), bytes);
    return { names, bytes };
  }

  async function checkCopy(name: string, cocktail: string) {
    const { result } = await withDatabaseFile(fs.readFileSync(file(name)), async (client) => {
      expect(await client.$queryRaw`PRAGMA integrity_check`).toEqual([{ integrity_check: 'ok' }]);
      return client.cocktail.findMany();
    });
    expect(result.map((row) => row.name)).toEqual([cocktail]);
  }

  function makeGeneration(name: string, bytes: Buffer) {
    fs.mkdirSync(entry(name));
    fs.writeFileSync(file(name), bytes, { flag: 'wx' });
    fs.mkdirSync(marker(name));
  }

  function publishSynthetic(bytes: Buffer) {
    const source = dbPath + '.synthetic.db';
    fs.writeFileSync(source, bytes, { flag: 'wx' });
    try {
      const copy = restoreCopies.publishRestoreCopy(source, '20261229-080000010');
      return path.basename(path.dirname(copy.file));
    } finally {
      fs.unlinkSync(source);
    }
  }

  it('keeps the installation ownership key out of exports', async () => {
    await withBackupFile(async (archive) => {
      publishSynthetic(new AdmZip(archive).getEntry('database.db')!.getData());
    });
    const key = fs.readFileSync(path.join(path.dirname(dbPath), '.carta-restore.key'));
    await withBackupFile(async (archive) => {
      for (const entry of new AdmZip(archive).getEntries()) {
        expect(entry.entryName).not.toContain('.carta-restore.key');
        expect(entry.getData().includes(key.subarray(0, 32))).toBe(false);
      }
    });
  });

  const installationKey = path.join(path.dirname(dbPath), '.carta-restore.key');

  function reportMultipleLinks(target: string, via: string, late: boolean) {
    const stat = fs.lstatSync;
    const fstat = fs.fstatSync;
    const active = () => !late || fs.existsSync(marker(generation(500)));
    if (via === 'path')
      return vi.spyOn(fs, 'lstatSync').mockImplementation((name, options) => {
        const info = stat(name, options);
        if (info && name === target && active())
          Object.assign(info, { nlink: options?.bigint ? 2n : 2 });
        return info;
      });
    return vi.spyOn(fs, 'fstatSync').mockImplementation((fd, options) => {
      const info = fstat(fd, options);
      const expected = stat(target, { bigint: true, throwIfNoEntry: false });
      if (expected && BigInt(info.ino) === expected.ino && active())
        Object.assign(info, { nlink: options?.bigint ? 2n : 2 });
      return info;
    });
  }

  describe.each(['first', 'reused'])('multiple links on %s publication', (phase) => {
    const savedKey = installationKey + '.saved';
    beforeEach(() => {
      if (fs.existsSync(installationKey)) fs.renameSync(installationKey, savedKey);
    });
    afterEach(() => {
      if (fs.existsSync(installationKey)) fs.unlinkSync(installationKey);
      if (fs.existsSync(savedKey)) fs.renameSync(savedKey, installationKey);
    });
    it.each([
      ['key', 'path', false],
      ['key', 'descriptor', false],
      ['copy', 'path', false],
      ['copy', 'descriptor', false],
      ['key', 'path', true],
      ['key', 'descriptor', true],
      ['copy', 'path', true],
      ['copy', 'descriptor', true],
    ] as const)(
      'rejects a signal on the %s via its %s (after marker: %s)',
      async (object, via, late) => {
        await withBackupFile(async (archive) => {
          const { names, bytes } = populate(archive);
          if (phase === 'reused') names.unshift(publishSynthetic(bytes));
          const before = names.map(hash);
          const key = phase === 'reused' ? fs.readFileSync(installationKey) : undefined;
          expect(fs.existsSync(installationKey)).toBe(phase === 'reused');
          await seedCocktail({ name: 'Previous' });
          const inode = fs.statSync(dbPath).ino;
          const current = generation(500);
          const target = object === 'key' ? installationKey : file(current);
          const signal = reportMultipleLinks(target, via, late);
          const diagnostic = object === 'key' ? 'installation key' : 'new copy';
          await expect(restoreBackup(archive)).rejects.toEqual(
            new Error(
              `Pre-restore copy failed before replacement. Multiple links reported for the ${diagnostic}.`,
            ),
          );
          signal.mockRestore();
          expect(fs.statSync(dbPath).ino).toBe(inode);
          expect(await cocktailNames()).toEqual(['Previous']);
          await request.get('/api/health').expect(200);
          expect(writesPaused()).toBe(false);
          expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...names, current].sort());
          expect(names.map(hash)).toEqual(before);
          expect(fs.existsSync(marker(current))).toBe(false);
          expect(fs.existsSync(file(current))).toBe(true);
          if (key) expect(fs.readFileSync(installationKey).equals(key)).toBe(true);
        });
      },
    );
  });

  it.each([0, undefined])('accepts a link count of %s for the key and new copy', async (count) => {
    await withBackupFile(async (archive) => {
      await seedCocktail({ name: 'Previous' });
      const stat = fs.lstatSync;
      vi.spyOn(fs, 'lstatSync').mockImplementation((name, options) => {
        const info = stat(name, options);
        if (info && (name === installationKey || name === file(generation(500))))
          Object.assign(info, { nlink: options?.bigint && count === 0 ? 0n : count });
        return info;
      });
      const fstat = fs.fstatSync;
      vi.spyOn(fs, 'fstatSync').mockImplementation((fd, options) => {
        const value = fstat(fd, options);
        if (value.isFile())
          Object.assign(value, { nlink: options?.bigint && count === 0 ? 0n : count });
        return value;
      });
      await restoreBackup(archive);
      expect(await cocktailNames()).toEqual([]);
      await checkCopy(generation(500), 'Previous');
    });
  });

  it.each(['path', 'descriptor'])('stops at a final proof link signal on the %s', async (via) => {
    const archive = await exportBackup();
    const { names, bytes } = populate(archive);
    const first = publishSynthetic(bytes);
    const receipt = proof(first);
    const before = [first, ...names].map(hash);
    const inode = fs.lstatSync(file(first), { bigint: true }).ino;
    const stat = fs.lstatSync;
    const fstat = fs.fstatSync;
    let reads = 0;
    function observe(info: fs.BigIntStats) {
      if (info.ino === inode && !fs.existsSync(marker(first)) && ++reads === 2) info.nlink = 2n;
    }
    if (via === 'path')
      vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
        const info = stat(target, options);
        if (info && options?.bigint) observe(info as fs.BigIntStats);
        return info;
      });
    else
      vi.spyOn(fs, 'fstatSync').mockImplementation((fd, options) => {
        const info = fstat(fd, options);
        if (options?.bigint) observe(info as fs.BigIntStats);
        return info;
      });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await seedCocktail({ name: 'Previous' });
    expect((await importBackup(archive)).status).toBe(200);
    expect(reads).toBe(2);
    expect
      .soft(warn.mock.calls)
      .toEqual([['Pre-restore retention failed. Check the backups directory.']]);
    expect(await cocktailNames()).toEqual([]);
    await request.get('/api/health').expect(200);
    expect(fs.readdirSync(preRestoreDir).sort()).toEqual([first, ...names, generation(500)]);
    expect(fs.readdirSync(entry(first)).sort()).toEqual(['copy.db', receipt]);
    expect(fs.readdirSync(path.join(entry(first), receipt))).toEqual([]);
    expect([first, ...names].map(hash)).toEqual(before);
    await checkCopy(generation(500), 'Previous');
  });

  const prepared = dbPath + '.restore-20261229-080000500';
  const staging = path.join(config.uploadDir, UPLOADS_STAGING_PREFIX + '20261229-080000500');
  const aside = path.join(config.uploadDir, '.pre-restore-20261229-080000500');

  it.each([
    ['database', prepared],
    ['journal', prepared + '-wal'],
    ['staging', staging],
    ['reserve', aside],
  ])('leaves the occupied %s path intact', async (_kind, occupied) => {
    const archive = await exportBackup();
    const directory = occupied === staging || occupied === aside;
    if (directory) fs.mkdirSync(occupied);
    const sentinel = directory ? path.join(occupied, 'private.jpg') : occupied;
    fs.writeFileSync(sentinel, 'secret');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await importBackup(archive)).status).toBe(500);
      expect(fs.readFileSync(sentinel, 'utf8')).toBe('secret');
      expect(String(log.mock.calls)).not.toContain(occupied);
      expect(fs.readdirSync(preRestoreDir)).toEqual([]);
      await request.get('/api/health').expect(200);
    } finally {
      fs.rmSync(occupied, { recursive: directory });
    }
  });
  const readOnly = () => Object.assign(new Error('EROFS private storage path'), { code: 'EROFS' });

  function failMarkerChanges(current: string) {
    const mkdir = fs.mkdirSync;
    const rmdir = fs.rmdirSync;
    vi.spyOn(fs, 'rmdirSync').mockImplementation((target) => {
      if (target === marker(current)) throw readOnly();
      rmdir(target);
    });
    vi.spyOn(fs, 'mkdirSync').mockImplementation((target, options) => {
      if (target === path.join(entry(current), 'rejected')) throw readOnly();
      return mkdir(target, options);
    });
  }

  it.each(['installation key', 'new copy'])(
    'keeps the late %s diagnostic on read-only storage',
    async (object) => {
      const archive = await exportBackup();
      const { names, bytes } = populate(archive);
      names.unshift(publishSynthetic(bytes));
      const key = fs.readFileSync(installationKey);
      const before = names.map(hash);
      await seedCocktail({ name: 'Previous' });
      const inode = fs.statSync(dbPath).ino;
      const current = generation(500);
      reportMultipleLinks(
        object === 'new copy' ? file(current) : installationKey,
        'descriptor',
        true,
      );
      failMarkerChanges(current);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const rm = fs.rmSync;
      const cleanup = vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        if (target === prepared || (target === prepared + '-wal' && fs.existsSync(marker(current))))
          throw readOnly();
        rm(target, options);
      });
      try {
        const response = await importBackup(archive);
        expect(response.status).toBe(500);
        expect(response.body).toEqual({ error: en.errors.serverError });
        expect
          .soft(error.mock.calls)
          .toEqual([
            [
              new Error(
                `Pre-restore copy failed before replacement. Multiple links reported for the ${object}.`,
              ),
            ],
          ]);
        expect
          .soft(warn.mock.calls)
          .toEqual([
            ['Could not withdraw the pre-restore marker. Isolate the generation.'],
            ['Restore cleanup failed for the prepared database.'],
            ['Restore cleanup failed for the prepared database side file.'],
          ]);
        const attempted = cleanup.mock.calls.map(([target]) => target);
        const start = attempted.indexOf(prepared);
        expect(attempted.slice(start, start + 5)).toEqual([
          prepared,
          prepared + '-wal',
          prepared + '-shm',
          prepared + '-journal',
          staging,
        ]);
        expect.soft(fs.existsSync(staging)).toBe(false);
        expect(fs.existsSync(prepared)).toBe(true);
        expect(fs.statSync(dbPath).ino).toBe(inode);
        expect(await cocktailNames()).toEqual(['Previous']);
        await request.get('/api/health').expect(200);
        expect(writesPaused()).toBe(false);
        expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...names, current]);
        expect(names.map(hash)).toEqual(before);
        expect(fs.readFileSync(installationKey).equals(key)).toBe(true);
        expect(fs.existsSync(marker(current))).toBe(true);
        await checkCopy(current, 'Previous');
      } finally {
        cleanup.mockRestore();
        rm(prepared, { force: true });
        rm(staging, { recursive: true, force: true });
      }
    },
  );

  it('keeps the committed restore and rotation on staging cleanup failure', async () => {
    const archive = await exportBackup();
    const { names } = populate(archive);
    const rm = fs.rmSync;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cleanup = vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
      if (target === staging) throw readOnly();
      rm(target, options);
    });
    try {
      await seedCocktail({ name: 'Previous' });
      expect((await importBackup(archive)).status).toBe(200);
      expect(warn.mock.calls).toEqual([['Restore cleanup failed for the staged uploads.']]);
      expect(await cocktailNames()).toEqual([]);
      expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...names.slice(1), generation(500)]);
      await checkCopy(generation(500), 'Previous');
    } finally {
      cleanup.mockRestore();
      rm(staging, { recursive: true, force: true });
    }
  });

  it.each([false, true])(
    'preserves the import outcome if ZIP cleanup fails (refused: %s)',
    async (refused) => {
      const archive = await exportBackup();
      await seedCocktail({ name: 'Previous' });
      if (refused) reportMultipleLinks(installationKey, 'path', false);
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const rm = fs.rmSync;
      let upload: string | undefined;
      const cleanup = vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        if (
          path.dirname(String(target)) === os.tmpdir() &&
          /^[a-f0-9]{32}$/.test(path.basename(String(target)))
        ) {
          upload = String(target);
          throw readOnly();
        }
        rm(target, options);
      });
      try {
        const response = await importBackup(archive);
        expect(upload).toBeDefined();
        expect(response.status).toBe(refused ? 500 : 200);
        expect(await cocktailNames()).toEqual(refused ? ['Previous'] : []);
        expect(warn.mock.calls).toEqual([['Restore cleanup failed for the uploaded ZIP.']]);
        if (refused) {
          expect(response.body).toEqual({ error: en.errors.serverError });
          expect(error.mock.calls).toEqual([
            [
              new Error(
                'Pre-restore copy failed before replacement. Multiple links reported for the installation key.',
              ),
            ],
          ]);
        } else expect(error).not.toHaveBeenCalled();
      } finally {
        cleanup.mockRestore();
        if (upload) rm(upload, { force: true });
      }
    },
  );

  it('keeps live data and permits a retry when the key reports multiple links', async () => {
    await withBackupFile(async (archive) => {
      await seedCocktail({ name: 'Previous' });
      const count = reportMultipleLinks(installationKey, 'path', false);
      await expect(restoreBackup(archive)).rejects.toThrow('Pre-restore copy failed');
      count.mockRestore();
      expect(await cocktailNames()).toEqual(['Previous']);
      expect(fs.readdirSync(entry(generation(500)))).toEqual(['copy.db']);
      const before = hash(generation(500));
      await restoreBackup(archive);
      expect(await cocktailNames()).toEqual([]);
      expect(hash(generation(500))).toBe(before);
      await checkCopy(generation(500, '-000001'), 'Previous');
    });
  });

  it('reserves across formats and ranks complete generations together with historical files', async () => {
    await withBackupFile(async (zipPath) => {
      const { names, bytes } = populate(zipPath);
      fs.writeFileSync(file(nameAt(500)), bytes);
      const interrupted = legacy(500, '-000002');
      fs.mkdirSync(entry(interrupted));
      fs.writeFileSync(file(interrupted), 'private');
      makeGeneration(legacy(500, '-000001'), bytes);
      const next = generation(500, '-000003');
      await restoreBackup(zipPath);
      expect(fs.readdirSync(preRestoreDir).sort()).toEqual(
        [...names.slice(2), nameAt(500), legacy(500, '-000001'), interrupted, next].sort(),
      );
      expect(fs.readFileSync(file(interrupted), 'utf8')).toBe('private');
      expect(fs.existsSync(marker(interrupted))).toBe(false);
    });
  });

  it('does not let an unsigned namesake block valid retention', async () => {
    await withBackupFile(async (zipPath) => {
      const { names, bytes } = populate(zipPath);
      makeGeneration(generation(100), bytes);
      const before = [...names.slice(1), generation(100)];
      const digests = before.map(hash);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await restoreBackup(zipPath);
      expect(warn.mock.calls).toEqual([['Pre-restore retention skipped questionable copies.']]);
      expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...before, generation(500)].sort());
      expect(before.map(hash)).toEqual(digests);
      expect(fs.readdirSync(marker(generation(100)))).toEqual([]);
    });
  });

  it('excludes incomplete, enriched and linked generations on both sides of the cutoff', async () => {
    await withBackupFile(async (zipPath) => {
      const { names, bytes } = populate(zipPath);
      const protectedNames: string[] = [];
      for (const start of [10, 200]) {
        const group = Array.from({ length: 8 }, (_, i) => legacy(start + i));
        protectedNames.push(...group);
        const [incomplete, extra, journal, marked, linked, alias, other, folder] = group;
        for (const name of group.slice(0, -1)) makeGeneration(name, bytes);
        fs.rmdirSync(marker(incomplete));
        fs.writeFileSync(path.join(entry(extra), 'manual.zip'), 'private');
        fs.writeFileSync(file(journal) + '-wal', 'private');
        fs.writeFileSync(path.join(marker(marked), 'manual'), 'private');
        fs.unlinkSync(file(linked));
        fs.symlinkSync(file(names[5]), file(linked));
        fs.linkSync(file(alias), file('manual-' + start));
        fs.rmdirSync(marker(other));
        fs.symlinkSync(marker(alias), marker(other));
        fs.symlinkSync(entry(alias), entry(folder));
      }
      const original = protectedNames.map(hash);
      const snapshot = () =>
        protectedNames.map((name) => [
          fs.lstatSync(entry(name)).isSymbolicLink(),
          fs.readdirSync(entry(name)),
          fs.lstatSync(file(name)).isSymbolicLink(),
          fs.lstatSync(marker(name), { throwIfNoEntry: false })?.isSymbolicLink(),
          fs.existsSync(marker(name)) && fs.readdirSync(marker(name)),
        ]);
      const before = snapshot();
      await restoreBackup(zipPath);
      expect(protectedNames.map(hash)).toEqual(original);
      expect(snapshot()).toEqual(before);
      expect(fs.existsSync(file(names[0]))).toBe(false);
      for (const name of names.slice(1)) expect(fs.existsSync(file(name))).toBe(true);
    });
  });

  it.each(['marker', 'payload', 'folder'])(
    'stops pruning on %s removal failure and ignores debris on retry',
    async (failure) => {
      await withBackupFile(async (zipPath) => {
        const { names, bytes } = populate(zipPath);
        const first = publishSynthetic(bytes);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const rmdir = fs.rmdirSync;
        const unlink = fs.unlinkSync;
        vi.spyOn(fs, 'rmdirSync').mockImplementation((target) => {
          if (
            (failure === 'marker' && target === marker(first)) ||
            (failure === 'folder' && target === entry(first))
          )
            throw new Error('private');
          return rmdir(target);
        });
        vi.spyOn(fs, 'unlinkSync').mockImplementation((target) => {
          if (target === file(first)) {
            expect(fs.existsSync(marker(first))).toBe(false);
            if (failure === 'payload') throw new Error('private');
          }
          unlink(target);
        });
        await restoreBackup(zipPath);
        expect(warn.mock.calls).toEqual([
          ['Pre-restore retention failed. Check the backups directory.'],
        ]);
        expect(fs.existsSync(marker(first))).toBe(failure === 'marker');
        expect(fs.existsSync(file(first))).toBe(failure !== 'folder');
        expect(fs.existsSync(file(names[0]))).toBe(true);
        vi.restoreAllMocks();
        await restoreBackup(zipPath);
        expect(fs.existsSync(entry(first))).toBe(failure !== 'marker');
        expect(fs.existsSync(file(first))).toBe(failure === 'payload');
        expect(preRestoreCopies()).toHaveLength(10);
      });
    },
  );

  it('cancels pruning when a generation changes during validation', async () => {
    await withBackupFile(async (zipPath) => {
      const { names, bytes } = populate(zipPath);
      const first = publishSynthetic(bytes);
      const copy = fs.promises.copyFile;
      const manual = path.join(entry(first), 'manual.zip');
      vi.spyOn(fs.promises, 'copyFile').mockImplementation(async (source, ...args) => {
        await copy(source, ...args);
        if (source === file(first)) fs.writeFileSync(manual, 'private');
      });
      await restoreBackup(zipPath);
      expect(fs.readFileSync(manual, 'utf8')).toBe('private');
      expect(preRestoreCopies().sort()).toEqual([...names, first, generation(500)].sort());
    });
  });

  function simulateRenumbering() {
    const stat = fs.lstatSync;
    const fstat = fs.fstatSync;
    const inodes = new Set<bigint>();
    for (const name of fs.readdirSync(preRestoreDir)) {
      inodes.add(stat(file(name), { bigint: true }).ino);
    }
    expect(inodes.size).toBe(10);
    expect(inodes.has(0n)).toBe(false);
    function renumber(info: fs.BigIntStats) {
      if (inodes.has(info.ino)) info.ino += 10000000000n;
    }
    vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
      const value = stat(target, options);
      if (value && options?.bigint) renumber(value as fs.BigIntStats);
      return value;
    });
    vi.spyOn(fs, 'fstatSync').mockImplementation((fd, options) => {
      const value = fstat(fd, options);
      if (options?.bigint) renumber(value as fs.BigIntStats);
      return value;
    });
  }

  function simulateStorage(mode: string) {
    if (mode === 'normal' || mode === 'wal') return;
    if (mode === 'unsupported links' || mode === 'renumbering between imports') {
      vi.spyOn(fs, 'linkSync').mockImplementation(() => {
        throw Object.assign(new Error('private'), { code: 'ENOTSUP' });
      });
      return;
    }
    const stat = fs.lstatSync;
    const nlink = mode.startsWith('zero') ? 0n : 1n;
    vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
      const value = stat(target, options);
      if (!value || !options?.bigint || !String(target).startsWith(preRestoreDir)) return value;
      if (mode === 'zero inode') Object.assign(value, { ino: 0n });
      if (value.isFile()) {
        Object.assign(value, { nlink: mode === 'missing count' ? undefined : nlink });
        if (
          mode === 'marker change' &&
          fs.existsSync(path.join(path.dirname(String(target)), 'complete'))
        ) {
          const current = value as fs.BigIntStats;
          current.ino += 100000n;
          current.ctimeNs += 1n;
        }
      }
      return value;
    });
  }

  it.each(['ino', 'ctimeNs', 'substitution'])(
    'checks closed payload bytes despite volatile %s',
    async (mode) => {
      await withBackupFile(async (zipPath) => {
        await seedCocktail({ name: 'Previous' });
        const current = generation(500);
        const stat = fs.lstatSync;
        let before: fs.BigIntStats | undefined;
        let changed = false;
        vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
          const value = stat(target, options);
          if (target === file(current) && options?.bigint && value) {
            before ??= value as fs.BigIntStats;
            if (fs.existsSync(marker(current))) {
              changed = true;
              if (mode === 'substitution')
                Object.assign(value, { ctimeNs: before.ctimeNs, mtimeNs: before.mtimeNs });
              else Object.assign(value, { [mode]: before[mode as 'ino' | 'ctimeNs'] + 1n });
            }
          }
          return value;
        });
        if (mode === 'substitution') {
          const mkdir = fs.mkdirSync;
          vi.spyOn(fs, 'mkdirSync').mockImplementation((target, options) => {
            const result = mkdir(target, options);
            if (target === marker(current)) {
              const bytes = fs.readFileSync(file(current));
              bytes[bytes.length - 1] ^= 1;
              fs.writeFileSync(file(current), bytes);
            }
            return result;
          });
          await expect(restoreBackup(zipPath)).rejects.toThrow('Pre-restore copy failed');
          expect(await cocktailNames()).toEqual(['Previous']);
        } else {
          await restoreBackup(zipPath);
          expect(await cocktailNames()).toEqual([]);
          await checkCopy(current, 'Previous');
        }
        expect(before).toBeDefined();
        expect(changed).toBe(true);
      });
    },
  );

  it.each([
    'normal',
    'wal',
    'unsupported links',
    'zero count',
    'constant count',
    'missing count',
    'zero inode',
    'marker change',
    'renumbering between imports',
  ])('physically keeps ten distinct states after twelve successes with %s', async (mode) => {
    simulateStorage(mode);
    const journal = mode === 'wal' ? 'wal' : 'delete';
    vi.stubEnv('SQLITE_WAL', String(mode === 'wal'));
    try {
      expect(await configureSqlite()).toBe(journal);
      await serveWithoutLockWait();
      await withBackupFile(async (zipPath) => {
        const expected: string[] = [];
        const hashes = new Map<string, string>();
        for (let i = 0; i < 12; i++) {
          if (i === 10 && mode === 'renumbering between imports') simulateRenumbering();
          await seedCocktail({ name: `State ${i}` });
          await restoreBackup(zipPath);
          const suffix = i ? `-${String(i).padStart(6, '0')}` : '';
          expected.push(generation(500, suffix));
          expect(fs.readdirSync(entry(expected[i])).sort()).toEqual([
            'complete',
            'copy.db',
            expect.stringMatching(/^owner-[0-9a-f]{32}-[0-9a-f]{64}$/),
          ]);
          expect(fs.readdirSync(marker(expected[i]))).toEqual([]);
          expect(fs.readdirSync(path.join(entry(expected[i]), proof(expected[i])))).toEqual([]);
          hashes.set(expected[i], hash(expected[i]));
          expect.soft(fs.readdirSync(preRestoreDir).sort()).toEqual(expected.slice(-10).sort());
        }
        for (let i = 2; i < 12; i++) {
          expect(hash(expected[i])).toBe(hashes.get(expected[i]));
          await checkCopy(expected[i], `State ${i}`);
        }
        expect(await cocktailNames()).toEqual([]);
        expect(await prisma.$queryRaw`PRAGMA journal_mode`).toEqual([{ journal_mode: journal }]);
        if (['unsupported links', 'renumbering between imports'].includes(mode))
          expect(fs.linkSync).not.toHaveBeenCalled();
      });
    } finally {
      vi.unstubAllEnvs();
      await configureSqlite(prisma, {});
      await serveWithoutLockWait();
    }
  });

  const tokenVersion = '20261011120000_user_token_version';
  const beforeToken = migrationNames[migrationNames.indexOf(tokenVersion) - 1];
  const latest = migrationNames[migrationNames.length - 1];

  function initialCopy(name: string, change?: string, through?: string) {
    const db = new DatabaseSync(file(name));
    try {
      if (through) {
        expect(migrationNames).toContain(through);
        db.exec(MIGRATIONS_TABLE);
        for (const migration of migrationNames) {
          const sql = migrationScript(migration);
          db.exec(sql);
          db.prepare(
            `INSERT INTO _prisma_migrations
            (id, checksum, migration_name, finished_at, applied_steps_count)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP, 1)`,
          ).run(crypto.randomUUID(), crypto.hash('sha256', sql), migration);
          if (migration === through) break;
        }
      } else db.exec(migrationScript('0_init'));
      if (change) db.exec(change);
      expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
      expect(db.prepare('PRAGMA foreign_key_check').get()).toBeUndefined();
    } finally {
      db.close();
    }
  }

  it.each([8, 207])('protects the four-table impostor at %i ms without counting it', async (ms) => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      const impostor = nameAt(ms);
      fs.writeFileSync(
        file(impostor),
        await sqliteFileWith([
          'CREATE TABLE User(id, email, passwordHash)',
          'CREATE TABLE Cocktail(id, name, imagePath)',
          'CREATE TABLE Bottle(id, categoryId, capacityMl)',
          'CREATE TABLE Menu(id, name, slug)',
        ]),
      );
      const protectedFiles = [...names.slice(1), impostor];
      const hashes = protectedFiles.map(hash);
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([...protectedFiles, generation(500)].sort());
      expect(protectedFiles.map(hash)).toEqual(hashes);
    });
  });

  it('keeps damaged baseline schemas out of the quota on both sides of the cutoff', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      const protectedFiles = names.slice(1);
      const changes = [
        'DROP TABLE SiteSettings',
        'ALTER TABLE Bottle DROP COLUMN name',
        // Same columns but no relationship to Cocktail.
        `DROP TABLE CocktailInstruction;
         CREATE TABLE CocktailInstruction (
           id INTEGER NOT NULL PRIMARY KEY, cocktailId INTEGER NOT NULL,
           stepNumber INTEGER NOT NULL, text TEXT NOT NULL
         )`,
      ];
      for (const start of [10, 210]) {
        for (const [index, sql] of changes.entries()) {
          const name = nameAt(start + index);
          initialCopy(name, sql);
          protectedFiles.push(name);
        }
      }
      const hashes = protectedFiles.map(hash);
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([...protectedFiles, generation(500)].sort());
      expect(protectedFiles.map(hash)).toEqual(hashes);
    });
  });

  async function expectOutsideQuota(ms: number, change: string, through?: string) {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      const suspect = nameAt(ms);
      initialCopy(suspect, change, through);
      const protectedFiles = [...names.slice(1), suspect];
      const hashes = protectedFiles.map(hash);
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([...protectedFiles, generation(500)].sort());
      expect(protectedFiles.map(hash)).toEqual(hashes);
    });
  }

  it.each([8, 207])('protects a copy missing email uniqueness at %i ms', async (ms) => {
    await expectOutsideQuota(
      ms,
      `DROP INDEX User_email_key;
      INSERT INTO User(email, passwordHash) VALUES ('same@example.test', 'a'), ('same@example.test', 'b')`,
    );
  });

  it.each([8, 207])('protects a copy missing the applied token version at %i ms', async (ms) => {
    await expectOutsideQuota(ms, 'ALTER TABLE User DROP COLUMN tokenVersion', tokenVersion);
  });

  describe.each([
    tokenVersion,
    '20261225120000_menu_composition_version',
    '20261126120000_app_state',
  ])('pending migration with a surviving addition (%s)', (migration) => {
    it.each([8, 207])('protects a rolled-back attempt at %i ms', async (ms) => {
      await expectOutsideQuota(
        ms,
        `UPDATE _prisma_migrations SET rolled_back_at = CURRENT_TIMESTAMP WHERE migration_name = '${migration}'`,
        migration,
      );
    });
    it.each([8, 207])('protects a missing attempt at %i ms', async (ms) => {
      await expectOutsideQuota(
        ms,
        `DELETE FROM _prisma_migrations WHERE migration_name = '${migration}'`,
        migration,
      );
    });
  });

  describe.each([
    ['20261124120000_category_type_relation', 'new_Category'],
    ['20261010173910_schema_integrity', 'new_Bottle'],
    ['20261010173910_schema_integrity', 'new_CocktailIngredient'],
    ['20261010173910_schema_integrity', 'new_CocktailPreferredBottle'],
  ])('pending rebuild %s leaving %s', (migration, table) => {
    it.each([
      [8, false],
      [207, false],
      [8, true],
      [207, true],
    ] as const)(
      'keeps the residual table outside the quota at %i ms (rolled back: %s)',
      async (ms, rolledBack) => {
        const sql = migrationScript(migration);
        const start = sql.indexOf('\nCREATE TABLE "' + table + '"');
        expect(start).toBeGreaterThan(0);
        const create = sql.slice(start, sql.indexOf(';', start) + 1);
        const history = rolledBack
          ? `INSERT INTO _prisma_migrations
          (id, checksum, migration_name, rolled_back_at)
          VALUES ('attempt', 'test', '${migration}', CURRENT_TIMESTAMP)`
          : '';
        await expectOutsideQuota(
          ms,
          create + history,
          migrationNames[migrationNames.indexOf(migration) - 1],
        );
      },
    );
  });

  it.each([
    [8, 'CREATE INDEX NEW_CATEGORY ON User(email)'],
    [207, 'CREATE VIEW new_category AS SELECT * FROM Category'],
  ] as const)('protects a conflicting rebuild name at %i ms', async (ms, change) => {
    await expectOutsideQuota(ms, change, tokenVersion);
  });

  const integrityMigration = '20261010173910_schema_integrity';
  function throughIndex(name: string) {
    const sql = migrationScript(integrityMigration);
    const start = sql.indexOf('CREATE INDEX "' + name + '"');
    expect(start).toBeGreaterThan(0);
    return sql.slice(0, sql.indexOf(';', start) + 1);
  }

  it.each([
    [8, false],
    [207, false],
    [8, true],
    [207, true],
  ] as const)(
    'protects a surviving Category_type_idx at %i ms (rolled back: %s)',
    async (ms, rolledBack) => {
      const history = rolledBack
        ? `INSERT INTO _prisma_migrations
          (id, checksum, migration_name, rolled_back_at)
          VALUES ('attempt', 'test', '${integrityMigration}', CURRENT_TIMESTAMP)`
        : '';
      await expectOutsideQuota(ms, throughIndex('Category_type_idx') + history, '0_init');
    },
  );

  it.each([
    ['CREATE INDEX BOTTLE_categoryId_idx ON User(email)', '0_init'],
    ['CREATE VIEW Category_name_key AS SELECT * FROM User', '0_init'],
    ['CREATE TABLE Unit_abbreviation_key (id)', '0_init'],
    ['CREATE INDEX MenuBottleExclusion_bottleId_idx ON Category(name)', tokenVersion],
    ['CREATE UNIQUE INDEX ApiToken_tokenHash_key ON User(email)', tokenVersion],
  ])('protects another pending index conflict (%s)', async (sql, through) => {
    await expectOutsideQuota(207, sql, through);
  });

  it('accepts indexes removed by the pending rebuild before recreation', async () => {
    await withBackupFile(async (archive) => {
      const { names } = populate(archive);
      initialCopy(nameAt(7), throughIndex('CocktailIngredient_unitId_idx'), '0_init');
      initialCopy(nameAt(8), undefined, tokenVersion);
      await restoreBackup(archive);
      expect(preRestoreCopies().sort()).toEqual([...names.slice(1), generation(500)]);
    });
  });

  it('accepts conditional indexes and unrelated tables', async () => {
    await withBackupFile(async (archive) => {
      const { names } = populate(archive);
      initialCopy(
        nameAt(7),
        'CREATE UNIQUE INDEX Category_name_key ON Category(name); CREATE TABLE new_Other(id)',
        '0_init',
      );
      await restoreBackup(archive);
      expect(preRestoreCopies().sort()).toEqual([...names.slice(1), generation(500)]);
    });
  });

  it('requires complete unique column groups on the right table', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      const protectedFiles = names.slice(1);
      const replacements = [
        'CREATE INDEX User_email_key ON User(email)',
        'CREATE UNIQUE INDEX User_email_key ON User(email) WHERE id > 0',
        'CREATE UNIQUE INDEX User_email_key ON User(email COLLATE NOCASE)',
        'CREATE UNIQUE INDEX User_email_key ON User(email, id)',
        'CREATE UNIQUE INDEX User_email_key ON User(email, lower(email))',
        'CREATE TABLE Other(email TEXT); CREATE UNIQUE INDEX User_email_key ON Other(email)',
      ];
      for (const [i, sql] of replacements.entries()) {
        const name = nameAt(200 + i);
        initialCopy(name, 'DROP INDEX User_email_key; ' + sql);
        protectedFiles.push(name);
      }
      initialCopy(
        nameAt(7),
        'DROP INDEX MenuBottle_menuId_bottleId_key; CREATE UNIQUE INDEX swapped ON MenuBottle(bottleId, menuId)',
      );
      initialCopy(
        nameAt(8),
        'DROP INDEX MenuCocktail_menuId_cocktailId_key; CREATE UNIQUE INDEX wrong ON MenuCocktail(menuId, cocktailId, position)',
      );
      protectedFiles.push(nameAt(8));
      const hashes = protectedFiles.map(hash);
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([...protectedFiles, generation(500)].sort());
      expect(protectedFiles.map(hash)).toEqual(hashes);
    });
  });

  const rolledBack = `INSERT INTO _prisma_migrations
    (id, checksum, migration_name, finished_at, rolled_back_at)
    VALUES ('attempt', 'test', '${tokenVersion}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`;

  it('counts completed history before and after tokenVersion and ignores rolled-back attempts', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      initialCopy(nameAt(10), undefined, beforeToken);
      initialCopy(nameAt(11), rolledBack, beforeToken);
      initialCopy(nameAt(12), rolledBack, tokenVersion);
      initialCopy(nameAt(13), undefined, tokenVersion);
      initialCopy(nameAt(14), undefined, latest);
      initialCopy(
        nameAt(15),
        rolledBack + "; UPDATE _prisma_migrations SET finished_at = NULL WHERE id = 'attempt'",
        beforeToken,
      );
      const read = vi.spyOn(fs, 'readFileSync');
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([...names.slice(1), generation(500)]);
      for (const migration of migrationNames) {
        const script = path.join(PRISMA_DIR, 'migrations', migration, 'migration.sql');
        expect(read.mock.calls.filter(([source]) => source === script)).toHaveLength(1);
      }
    });
  });

  it('preserves ambiguous history and contradictions in later migrations', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      const protectedFiles = names.slice(1);
      const changes = [
        `UPDATE _prisma_migrations SET migration_name = '0_init' WHERE migration_name = '${tokenVersion}'`,
        "UPDATE _prisma_migrations SET finished_at = NULL WHERE migration_name = '0_init'",
        "DELETE FROM _prisma_migrations WHERE migration_name = '0_init'",
        "UPDATE _prisma_migrations SET migration_name = '../untrusted' WHERE migration_name = '0_init'",
        'DELETE FROM _prisma_migrations',
        'UPDATE _prisma_migrations SET rolled_back_at = CURRENT_TIMESTAMP',
        'ALTER TABLE _prisma_migrations RENAME TO ledger; CREATE VIEW _prisma_migrations AS SELECT * FROM ledger',
        'ALTER TABLE _prisma_migrations DROP COLUMN rolled_back_at',
        'DROP INDEX ApiToken_tokenHash_key',
        'ALTER TABLE Menu DROP COLUMN compositionVersion',
        'DROP TABLE AppState',
      ];
      for (const [i, sql] of changes.entries()) {
        const name = nameAt(200 + i);
        initialCopy(name, sql, latest);
        protectedFiles.push(name);
      }
      const hashes = protectedFiles.map(hash);
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([...protectedFiles, generation(500)].sort());
      expect(protectedFiles.map(hash)).toEqual(hashes);
    });
  });

  it('only reads the required migration scripts once the quota is exceeded', async () => {
    await withBackupFile(async (zipPath) => {
      initialCopy(nameAt(50), undefined, beforeToken);
      const read = vi.spyOn(fs, 'readFileSync');
      const scripts = () =>
        read.mock.calls
          .map(([source]) => String(source))
          .filter((source) => path.basename(source) === 'migration.sql');
      await restoreBackup(zipPath);
      expect(scripts()).toEqual([]);
      populate(zipPath);
      await restoreBackup(zipPath);
      expect(scripts()).toEqual(
        migrationNames.map((name) => path.join(PRISMA_DIR, 'migrations', name, 'migration.sql')),
      );
      expect(fs.existsSync(file(nameAt(50)))).toBe(false);
    });
  });

  it.each(['missing tables', 'missing indexes'])(
    'preserves every copy when the bundled baseline is incomplete (%s)',
    async (missing) => {
      await withBackupFile(async (zipPath) => {
        const { names } = populate(zipPath);
        const hashes = names.map(hash);
        const baselinePath = path.join(PRISMA_DIR, 'migrations/0_init/migration.sql');
        const truncated =
          missing === 'missing tables'
            ? 'CREATE TABLE User(id INTEGER);'
            : migrationScript('0_init').split('-- CreateIndex')[0];
        const read = fs.readFileSync;
        vi.spyOn(fs, 'readFileSync').mockImplementation((source, options) =>
          source === baselinePath ? truncated : read(source, options),
        );
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await restoreBackup(zipPath);
        expect(warn.mock.calls).toEqual([
          ['Pre-restore retention failed. Check the backups directory.'],
        ]);
        expect(preRestoreCopies().sort()).toEqual([...names, generation(500)]);
        expect(names.map(hash)).toEqual(hashes);
        expect(writesPaused()).toBe(false);
      });
    },
  );

  it('counts an unsuffixed 0_init copy without migration history until it ages out', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      const original = nameAt(99);
      initialCopy(original);
      const digest = hash(original);
      // Eight newer existing copies, plus the next restore, leave one slot.
      fs.renameSync(file(names[0]), file(nameAt(97)));
      fs.renameSync(file(names[1]), file(nameAt(98)));
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([original, ...names.slice(2), generation(500)]);
      expect(hash(original)).toBe(digest);
      vi.setSystemTime(new Date(now.getTime() + 1));
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([
        ...names.slice(2),
        generation(500),
        generation(501),
      ]);
    });
  });

  it('refuses a saturated timestamp even if earlier numbers are free', async () => {
    await withBackupFile(async (zipPath) => {
      const saturated = 'pre-restore-20261229-080000500-999999.db';
      fs.writeFileSync(file(saturated), 'unknown');
      const digest = hash(saturated);
      await seedCocktail({ name: 'Previous' });
      await expect(restoreBackup(zipPath)).rejects.toThrow('Pre-restore copy failed');
      expect(fs.readdirSync(preRestoreDir)).toEqual([saturated]);
      expect(hash(saturated)).toBe(digest);
      expect(await cocktailNames()).toEqual(['Previous']);
      vi.setSystemTime(new Date(now.getTime() + 1));
      await restoreBackup(zipPath);
      await checkCopy(generation(501), 'Previous');
      expect(hash(saturated)).toBe(digest);
    });
  });

  it('orders by valid UTC names and leaves questionable entries and their journals untouched', async () => {
    await withBackupFile(async (zipPath) => {
      const { names, bytes } = populate(zipPath);
      fs.utimesSync(file(names[0]), now, new Date('2030-01-01'));
      const foreign = await sqliteFileWith(['CREATE TABLE Other (id INTEGER PRIMARY KEY)']);
      const namesakes = await sqliteFileWith(
        ['User', 'Cocktail', 'Bottle', 'Menu'].map((name) => `CREATE TABLE ${name} (id INTEGER)`),
      );
      const corrupt = await withDatabaseFile(bytes, (client) =>
        runStatements(client, breakIntegrity),
      );
      const broken = await withDatabaseFile(bytes, (client) =>
        runStatements(client, [
          'PRAGMA foreign_keys = OFF',
          'CREATE TABLE Missing (id INTEGER REFERENCES User(id))',
          'INSERT INTO Missing VALUES (-1)',
        ]),
      );
      const untouched = new Map([
        ['pre-migrate-20261229-080000.db', bytes],
        ['pre-restore-manual.db', bytes],
        ['pre-restore-20260230-080000000.db', bytes],
        ['pre-restore-20261229-250000000.db', bytes],
        ['pre-restore-20261229-080000000-000000.db', bytes],
        ['archive.zip', fs.readFileSync(zipPath)],
        [nameAt(1), foreign],
        [nameAt(2), bytes],
        [nameAt(3), broken.bytes],
        [nameAt(6), namesakes],
        [nameAt(7), corrupt.bytes],
        [nameAt(200), Buffer.alloc(0)],
        [nameAt(201), bytes.subarray(0, bytes.length - 1)],
        [nameAt(202), Buffer.concat([bytes, Buffer.from('extra')])],
        [nameAt(203), foreign],
        [nameAt(204), broken.bytes],
        [nameAt(205), Buffer.alloc(bytes.length, 1)],
        [nameAt(206), corrupt.bytes],
      ]);
      for (const [i, suffix] of ['-wal', '-shm', '-journal'].entries()) {
        untouched.set(nameAt(210 + i), bytes);
        untouched.set(nameAt(210 + i) + suffix, Buffer.from('private journal'));
      }
      for (const [name, content] of untouched) fs.writeFileSync(file(name), content);
      fs.linkSync(file(nameAt(2)), file(nameAt(220)));
      fs.symlinkSync(file(names[5]), file(nameAt(4)));
      fs.symlinkSync(file(names[5]), file(nameAt(221)));
      fs.mkdirSync(file(nameAt(5)));
      const before = fs.readdirSync(preRestoreDir);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await restoreBackup(zipPath);

      expect(fs.readdirSync(preRestoreDir).sort()).toEqual(
        [...before.filter((name) => name !== names[0]), generation(500)].sort(),
      );
      for (const [name, content] of untouched)
        expect(fs.readFileSync(file(name)).equals(content)).toBe(true);
      expect(fs.lstatSync(file(nameAt(4))).isSymbolicLink()).toBe(true);
      expect(fs.lstatSync(file(nameAt(2))).nlink).toBe(2);
      expect(warn.mock.calls).toEqual([['Pre-restore retention skipped questionable copies.']]);
    });
  });

  it('refuses a linked backup directory before replacing anything', async () => {
    await withBackupFile(async (zipPath) => {
      await seedCocktail({ name: 'Previous' });
      const other = fs.mkdtempSync(preRestoreDir + '-other-');
      fs.rmdirSync(preRestoreDir);
      fs.symlinkSync(other, preRestoreDir);
      try {
        await expect(restoreBackup(zipPath)).rejects.toThrow();
        expect(fs.readdirSync(other)).toEqual([]);
        expect(await cocktailNames()).toEqual(['Previous']);
        expect(writesPaused()).toBe(false);
      } finally {
        fs.rmSync(other, { recursive: true });
      }
    });
  });

  it('skips an occupied sidecar and rolls back from the suffixed copy', async () => {
    await withBackupFile(async (zipPath) => {
      const journal = file(nameAt(500) + '-wal');
      fs.writeFileSync(journal, 'private');
      await seedCocktail({ name: 'Previous' });
      vi.spyOn(prisma, '$connect').mockRejectedValueOnce(new Error('connect failed'));
      await expect(restoreBackup(zipPath)).rejects.toThrow('Previous database and photos restored');
      expect(fs.readFileSync(journal, 'utf8')).toBe('private');
      expect(fs.existsSync(file(nameAt(500)))).toBe(false);
      await checkCopy(generation(500, '-000001'), 'Previous');
      expect(await cocktailNames()).toEqual(['Previous']);
    });
  });

  it('publishes only a complete file and never overwrites a name taken during publication', async () => {
    await withBackupFile(async (zipPath) => {
      await seedCocktail({ name: 'Previous' });
      const reserved = entry(generation(500));
      const next = generation(500, '-000001');
      const mkdir = fs.mkdirSync;
      let published = false;
      vi.spyOn(fs, 'mkdirSync').mockImplementation((target, options) => {
        if (target === reserved) fs.writeFileSync(reserved, 'private', { flag: 'wx' });
        if (target === marker(next)) {
          expect(fs.readFileSync(file(next)).equals(fs.readFileSync(dbPath))).toBe(true);
          expect(preRestoreCopies()).toEqual([]);
          expect(options).not.toEqual(expect.objectContaining({ recursive: true }));
          published = true;
        }
        return mkdir(target, options);
      });
      const copy = vi.spyOn(fs, 'copyFileSync');
      await restoreBackup(zipPath);
      expect(published).toBe(true);
      expect(copy).toHaveBeenCalledWith(dbPath, file(next), fs.constants.COPYFILE_EXCL);
      expect(fs.readFileSync(reserved, 'utf8')).toBe('private');
      await checkCopy(generation(500, '-000001'), 'Previous');
    });
  });

  it.each(['unsupported links', 'constant count', 'zero count', 'hidden alias'])(
    'restores without pruning with %s',
    async (failure) => {
      await withBackupFile(async (zipPath) => {
        const { names } = populate(zipPath);
        await seedCocktail({ name: 'Previous' });
        fs.unlinkSync(file(names[1]));
        fs.linkSync(file(names[0]), file(names[1]));
        const digests = names.map(hash);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        if (failure === 'unsupported links') {
          vi.spyOn(fs, 'linkSync').mockImplementation(() => {
            throw Object.assign(new Error('private'), { code: 'ENOTSUP' });
          });
        } else {
          const stat = fs.lstatSync;
          vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
            const value = stat(target, options);
            if (
              value?.isFile() &&
              options?.bigint &&
              String(target).startsWith(preRestoreDir) &&
              (failure !== 'hidden alias' ||
                path.basename(String(target)).startsWith('pre-restore-'))
            ) {
              Object.assign(value, { nlink: failure === 'zero count' ? 0n : 1n });
            }
            return value;
          });
        }
        await restoreBackup(zipPath);
        expect(await cocktailNames()).toEqual([]);
        expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...names, generation(500)]);
        expect(names.map(hash)).toEqual(digests);
        expect(warn.mock.calls).toEqual([
          [
            failure === 'hidden alias'
              ? 'Pre-restore retention failed. Check the backups directory.'
              : 'Pre-restore retention skipped unverified historical copies.',
          ],
        ]);
        await checkCopy(generation(500), 'Previous');
      });
    },
  );

  it.each(['write', 'short copy', 'publication', 'occupied marker', 'occupied payload'])(
    'recovers without a purge after failed %s',
    async (failure) => {
      await withBackupFile(async (zipPath) => {
        const { names } = populate(zipPath);
        await seedCocktail({ name: 'Previous' });
        const first = generation(500);
        if (failure === 'publication' || failure === 'occupied marker') {
          const mkdir = fs.mkdirSync;
          vi.spyOn(fs, 'mkdirSync').mockImplementation((target, options) => {
            if (target === marker(first)) {
              if (failure === 'publication') throw new Error('marker failed');
              fs.writeFileSync(target, 'private', { flag: 'wx' });
            }
            return mkdir(target, options);
          });
        } else {
          const copy = fs.copyFileSync;
          vi.spyOn(fs, 'copyFileSync').mockImplementationOnce((from, to, mode) => {
            fs.writeFileSync(to, 'partial');
            if (failure === 'occupied payload') return copy(from, to, mode);
            if (failure === 'write') throw new Error('disk full');
          });
        }
        await expect(restoreBackup(zipPath)).rejects.toThrow(
          'Pre-restore copy failed before replacement. Check the backups directory.',
        );
        expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...names, first]);
        if (failure === 'occupied marker')
          expect(fs.readFileSync(marker(first), 'utf8')).toBe('private');
        else expect(fs.existsSync(marker(first))).toBe(false);
        if (failure === 'occupied payload')
          expect(fs.readFileSync(file(first), 'utf8')).toBe('partial');
        expect(await cocktailNames()).toEqual(['Previous']);
        expect(writesPaused()).toBe(false);
        await restoreBackup(zipPath);
        await checkCopy(generation(500, '-000001'), 'Previous');
        expect(fs.existsSync(file(first))).toBe(true);
      });
    },
  );

  it('keeps every previous copy and the rollback source when reconnection fails', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      await seedCocktail({ name: 'Previous' });
      vi.spyOn(prisma, '$connect').mockRejectedValueOnce(new Error('connect failed'));
      await expect(restoreBackup(zipPath)).rejects.toThrow('Previous database and photos restored');
      expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...names, generation(500)]);
      await checkCopy(generation(500), 'Previous');
      expect(await cocktailNames()).toEqual(['Previous']);
      expect(writesPaused()).toBe(false);
    });
  });

  it('keeps the current copy when the clock goes backwards', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath, 501);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await seedCocktail({ name: 'Previous' });
      await restoreBackup(zipPath);
      expect(warn).toHaveBeenCalledOnce();
      expect(fs.readdirSync(preRestoreDir).sort()).toEqual([generation(500), ...names]);
      await checkCopy(generation(500), 'Previous');
    });
  });

  it.each(['listing fails', 'validation copy fails', 'rollback copy changes'])(
    'preserves all files after reconnect if %s',
    async (failure) => {
      await withBackupFile(async (zipPath) => {
        const { names, bytes } = populate(zipPath);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const duplicate = vi.spyOn(fs.promises, 'copyFile');
        const reconnect = prisma.$connect.bind(prisma);
        vi.spyOn(prisma, '$connect').mockImplementationOnce(async () => {
          await reconnect();
          if (failure === 'listing fails') {
            const read = fs.readdirSync;
            vi.spyOn(fs, 'readdirSync').mockImplementation((dir, options) => {
              if (dir === preRestoreDir) throw new Error('private');
              return read(dir, options);
            });
          } else if (failure === 'validation copy fails') {
            duplicate.mockRejectedValueOnce(new Error('private'));
          } else {
            fs.renameSync(file(generation(500)), file('saved.db'));
            fs.writeFileSync(file(generation(500)), bytes);
          }
        });
        await seedCocktail({ name: 'Previous' });
        await restoreBackup(zipPath);
        expect(warn.mock.calls).toEqual([
          ['Pre-restore retention failed. Check the backups directory.'],
        ]);
        if (failure === 'validation copy fails') expect(duplicate).toHaveBeenCalledOnce();
        for (const [, target] of duplicate.mock.calls)
          expect(fs.existsSync(path.dirname(String(target)))).toBe(false);
        vi.restoreAllMocks();
        expect(preRestoreCopies().sort()).toEqual([...names, generation(500)]);
        expect(await cocktailNames()).toEqual([]);
        expect(writesPaused()).toBe(false);
      });
    },
  );

  it.each([false, true])(
    'rejects concurrent backups before authentication throughout retention (deletion fails: %s)',
    async (fail) => {
      const stale = await currentSessionHeader();
      const backup = await exportBackup();
      const { names } = populate(backup);
      const checking = gate();
      const copy = fs.promises.copyFile;
      vi.spyOn(fs.promises, 'copyFile').mockImplementationOnce(async (...args) => {
        await checking.wait();
        return copy(...args);
      });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      if (fail) {
        const unlink = fs.unlinkSync;
        vi.spyOn(fs, 'unlinkSync').mockImplementation((target) => {
          if (target === file(names[0])) throw new Error('private');
          unlink(target);
        });
      }
      const restoring = importBackup(backup);
      try {
        await Promise.race([
          checking.held,
          restoring.then(() => {
            throw new Error('Retention did not start');
          }),
        ]);
        const fresh = await currentSessionHeader();
        expect(fs.existsSync(dbPath + '.restore-pending')).toBe(false);
        await request.get('/api/health').expect(200);
        await request.get('/api/cocktails').set(fresh).expect(200);
        await request.put('/api/settings').set(fresh).send({ siteName: 'Available' }).expect(200);
        expect(() => beginExport()).toThrow('errors.restoreInProgress');
        const auth = vi.spyOn(prisma.user, 'findUnique');
        const upload = vi.spyOn(fs, 'createWriteStream');
        for (const [headers, language, message] of [
          [stale, 'fr', fr.errors.restoreInProgress],
          [fresh, 'en', en.errors.restoreInProgress],
        ] as const) {
          const second = await request
            .post('/api/backup/import')
            .set(headers)
            .set('Accept-Language', language)
            .attach('backup', backup, 'backup.zip');
          const download = await request
            .get('/api/backup/export')
            .set(headers)
            .set('Accept-Language', language);
          for (const response of [second, download]) {
            expect.soft(response.status).toBe(409);
            expect.soft(response.body).toEqual({ error: message });
          }
        }
        expect.soft(auth).not.toHaveBeenCalled();
        expect.soft(upload).not.toHaveBeenCalled();
      } finally {
        checking.release();
        expect((await restoring).status).toBe(200);
      }
      expect(warn).toHaveBeenCalledTimes(fail ? 1 : 0);
      expect(preRestoreCopies()).toHaveLength(fail ? 11 : 10);
      expect((await prisma.siteSettings.findFirstOrThrow()).siteName).toBe('Available');
      vi.restoreAllMocks();
      expect((await requestExport()).status).toBe(200);
      expect((await importBackup(backup)).status).toBe(200);
      expect(preRestoreCopies()).toHaveLength(10);
    },
  );

  it('resumes service before pruning and retries a failed deletion on the next success', async () => {
    await withBackupFile(async (zipPath) => {
      const { names } = populate(zipPath);
      await seedCocktail({ name: 'Previous' });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const unlink = fs.unlinkSync;
      let paused: boolean | undefined;
      let overlap: Promise<unknown> | undefined;
      vi.spyOn(fs, 'unlinkSync').mockImplementation((target) => {
        if (target !== file(names[0])) return unlink(target);
        paused = writesPaused();
        overlap = restoreBackup(zipPath).catch((error: unknown) => error);
        throw new Error('private');
      });
      await restoreBackup(zipPath);
      expect(paused).toBe(false);
      expect(await overlap).toMatchObject({ status: 409 });
      expect(warn.mock.calls).toEqual([
        ['Pre-restore retention failed. Check the backups directory.'],
      ]);
      expect(await cocktailNames()).toEqual([]);
      expect(fs.readdirSync(preRestoreDir).sort()).toEqual([...names, generation(500)]);
      await checkCopy(generation(500), 'Previous');
      vi.restoreAllMocks();
      vi.setSystemTime(new Date(now.getTime() + 1));
      await restoreBackup(zipPath);
      expect(preRestoreCopies().sort()).toEqual([
        ...names.slice(2),
        generation(500),
        generation(501),
      ]);
    });
  });
});

describe('backup restore', () => {
  it('should bring back deleted data and answer without a restart', async () => {
    const cocktail = await seedCocktail({ name: 'Mojito' });
    const backup = await exportBackup();
    await prisma.cocktail.delete({ where: { id: cocktail.id } });
    const copiesBefore = preRestoreCopies();

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(expectContract(BackupRestoreResult, res.body)).toEqual({
      message: 'Backup restored successfully',
      skippedFiles: 0,
      restartRecommended: true,
    });
    expect(await cocktailNames()).toEqual(['Mojito']);
    const list = await request.get('/api/cocktails').set(await currentSessionHeader());
    expect(list.status).toBe(200);
    expect(preRestoreCopies().filter((name) => !copiesBefore.includes(name))).toHaveLength(1);
    expect(restoreLeftovers()).toEqual([]);
  });

  it.each([
    ['without appVersion', { version: 1, createdAt: '2025-01-01T00:00:00.000Z' }],
    [
      'with an appVersion that is not a string',
      { version: 1, appVersion: 12, schemaVersion: null },
    ],
  ])('should restore a backup of an older version, %s', async (_label, metadata) => {
    const cocktail = await seedCocktail({ name: 'Mojito' });
    const zip = new AdmZip(await exportBackup());
    zip.updateFile('metadata.json', Buffer.from(JSON.stringify(metadata)));
    await prisma.cocktail.delete({ where: { id: cocktail.id } });

    const res = await importBackup(zip.toBuffer());

    expect(res.status).toBe(200);
    expect(await cocktailNames()).toEqual(['Mojito']);
  });

  it('should keep a copy of the replaced database', async () => {
    const backup = await exportBackup();
    await seedCocktail({ name: 'Replaced' });
    const copiesBefore = preRestoreCopies();

    await importBackup(backup);

    const copy = await withNewCopy(copiesBefore, (client) => client.cocktail.findMany());
    expect(copy.map((c) => c.name)).toEqual(['Replaced']);
  });

  it('should restore only image files, flattened, and count the others', async () => {
    const backup = withEntries(await exportBackup(), {
      'uploads/sub/a.png': 'png bytes',
      'uploads/evil.html': '<script>alert(1)</script>',
      'uploads/ok.webp': 'webp bytes',
      'uploads/PHOTO.JPG': 'jpg bytes',
    });
    fs.writeFileSync(path.join(config.uploadDir, 'old.jpg'), 'old bytes');

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(res.body.skippedFiles).toBe(1);
    expect(uploadDirContent()).toEqual(['PHOTO.JPG', 'a.png', 'ok.webp']);
    expect(fs.readFileSync(path.join(config.uploadDir, 'a.png'), 'utf8')).toBe('png bytes');
  });

  it('should add the smaller copies of the photos of an older backup', async () => {
    // A backup made before the copies existed holds the photo alone
    await writeStoredPhoto('1700000000-42.jpg');
    await seedCocktail({ name: 'Old', imagePath: '1700000000-42.jpg' });
    const backup = await exportBackup();
    emptyUploadDir();

    const res = await importBackup(backup);
    // Queued after the backfill the restore started, so it ends once that one has
    expect(await backfillImageVariants(prisma)).toEqual({ created: 0, failed: 0 });

    expect(res.status).toBe(200);
    expect(uploadDirContent()).toEqual(
      ['1700000000-42.jpg', ...derivedVariantNames('1700000000-42.jpg')].sort(),
    );
  });

  it('should keep an image with a traversal name inside the uploads folder', async () => {
    const backup = withRawEntryName(
      withEntries(await exportBackup(), { 'uploads/xx/xx/escaped.jpg': 'jpg bytes' }),
      'uploads/xx/xx/escaped.jpg',
      'uploads/../../escaped.jpg',
    );
    expect(new AdmZip(backup).getEntries().map((entry) => entry.entryName)).toContain(
      'uploads/../../escaped.jpg',
    );

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(uploadDirContent()).toEqual(['escaped.jpg']);
    expect(fs.existsSync(path.resolve(config.uploadDir, '../../escaped.jpg'))).toBe(false);
  });

  it('should keep the first of two images with the same name and count the other', async () => {
    const backup = withEntries(await exportBackup(), {
      'uploads/a/same.jpg': 'first',
      'uploads/b/same.jpg': 'second',
    });

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(res.body.skippedFiles).toBe(1);
    expect(fs.readFileSync(path.join(config.uploadDir, 'same.jpg'), 'utf8')).toBe('first');
  });

  it('should replace an uploads folder that contains a sub-folder', async () => {
    const backup = withEntries(await exportBackup(), { 'uploads/restored.jpg': 'jpg bytes' });
    fs.mkdirSync(path.join(config.uploadDir, 'cocktails'));
    fs.writeFileSync(path.join(config.uploadDir, 'cocktails', 'old.jpg'), 'old bytes');

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(uploadDirContent()).toEqual(['restored.jpg']);
  });

  it('should not recommend a restart when the backup has the current schema', async () => {
    await recordMigration(latestAppMigration()!);
    const backup = await exportBackup();

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(res.body.restartRecommended).toBe(false);
  });

  it('should keep a finished restore when the previous uploads cannot be deleted', async () => {
    const backup = withEntries(await exportBackup(), { 'uploads/restored.jpg': 'restored bytes' });
    await seedCocktail({ name: 'Replaced' });
    fs.writeFileSync(path.join(config.uploadDir, 'old.jpg'), 'old bytes');
    const rmSync = fs.rmSync;
    const spy = vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
      if (path.basename(String(target)).startsWith('.pre-restore-')) throw new Error('rm failed');
      rmSync(target, options);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const res = await importBackup(backup);

      expect(res.status).toBe(200);
      expect(await cocktailNames()).toEqual([]);
      expect((await request.get('/api/cocktails').set(await currentSessionHeader())).status).toBe(
        200,
      );
      const leftover = uploadDirContent().filter((name) => name.startsWith('.pre-restore-'));
      expect(leftover).toHaveLength(1);
      expect(uploadDirContent().filter((name) => !name.startsWith('.'))).toEqual(['restored.jpg']);
      expect(warn.mock.calls).toEqual([['Restore cleanup failed for the previous uploads.']]);
    } finally {
      spy.mockRestore();
      warn.mockRestore();
    }

    // Nor does a later export send it
    expect(uploadEntries(await exportBackup())).toEqual(['uploads/restored.jpg']);
    // The leftover folder is not served, and the next restore removes it
    expect((await request.get(`/uploads/${uploadDirContent()[0]}/old.jpg`)).status).toBe(404);
    expect((await importBackup(backup)).status).toBe(200);
    expect(uploadDirContent()).toEqual(['restored.jpg']);
  });

  describe('when the switch fails after the database rename', () => {
    let backup: Buffer;

    beforeEach(async () => {
      backup = withEntries(await exportBackup(), {
        'uploads/restored-1.jpg': 'restored bytes',
        'uploads/restored-2.jpg': 'restored bytes',
      });
      await seedCocktail({ name: 'Kept', imagePath: 'kept.jpg' });
      fs.writeFileSync(path.join(config.uploadDir, 'kept.jpg'), 'kept bytes');
      fs.mkdirSync(path.join(config.uploadDir, 'cocktails'));
      fs.writeFileSync(path.join(config.uploadDir, 'cocktails', 'nested.jpg'), 'nested bytes');
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    async function expectPreviousStateBack(res: { status: number }): Promise<void> {
      expect(res.status).toBe(500);
      expect(await cocktailNames()).toEqual(['Kept']);
      expect((await request.get('/api/cocktails').set(authHeader())).status).toBe(200);
      expect((await prisma.cocktail.findFirstOrThrow()).imagePath).toBe('kept.jpg');
      expect(uploadDirContent()).toEqual(['cocktails', 'kept.jpg']);
      expect(fs.readFileSync(path.join(config.uploadDir, 'kept.jpg'), 'utf8')).toBe('kept bytes');
      expect(fs.readdirSync(path.join(config.uploadDir, 'cocktails'))).toEqual(['nested.jpg']);
      expect(restoreLeftovers()).toEqual([]);
    }

    it('reconnects to the live database when its replacement cannot be renamed', async () => {
      const reconnect = vi.spyOn(prisma, '$connect');
      const rename = fs.renameSync;
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        if (to === dbPath) throw new Error('rename failed');
        rename(from, to);
      });
      const result = await importBackup(backup);
      expect(reconnect).toHaveBeenCalledOnce();
      await expectPreviousStateBack(result);
    });

    it('should put the previous database and uploads back when moving the restored files fails', async () => {
      const renameSync = fs.renameSync;
      let stagedMoves = 0;
      // Let the first restored file in, then fail: both halves of the swap must be undone
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        const fromStaging = path.basename(path.dirname(String(from))).startsWith('.restore-');
        if (fromStaging && ++stagedMoves === 2) throw new Error('rename failed');
        renameSync(from, to);
      });

      await expectPreviousStateBack(await importBackup(backup));
    });

    it('should put the previous database and uploads back when reconnecting fails', async () => {
      const reconnect = prisma.$connect.bind(prisma);
      const rollback = gate();
      vi.spyOn(prisma, '$connect')
        .mockRejectedValueOnce(new Error('connect failed'))
        .mockImplementationOnce(async () => {
          await rollback.wait();
          await reconnect();
        });
      const restoring = importBackup(backup);
      try {
        await rollback.held;
        await request.get('/uploads/kept.jpg').expect(503);
        await request.get('/api/public/menus').expect(503);
        await request
          .put('/api/settings')
          .set(authHeader())
          .send({ siteName: 'During recovery' })
          .expect(503);
      } finally {
        rollback.release();
        await expectPreviousStateBack(await restoring);
      }
      await request.get('/uploads/kept.jpg').expect(200);
      await request
        .put('/api/settings')
        .set(authHeader())
        .send({ siteName: 'Recovered' })
        .expect(200);
    });
  });
});

describe('slow backup restore upload', () => {
  // Stands for Node's default of 300 s, which cut a restore sent over a slow uplink
  const OLD_REQUEST_TIMEOUT_MS = 200;
  const BOUNDARY = 'carta-slow-upload';

  /** The multipart body the frontend sends: the archive in the "backup" field. */
  function multipartBody(backup: Buffer): Buffer {
    return Buffer.concat([
      Buffer.from(
        `--${BOUNDARY}\r\n` +
          'Content-Disposition: form-data; name="backup"; filename="backup.zip"\r\n' +
          'Content-Type: application/zip\r\n\r\n',
      ),
      backup,
      Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
    ]);
  }

  /** Sends `body` in pieces spread over `durationMs`, and resolves to the status of the answer. */
  async function postSlowly(
    port: number,
    body: Buffer,
    durationMs: number,
  ): Promise<number | undefined> {
    const pieces = 10;
    const pieceSize = Math.ceil(body.length / pieces);
    const client = http.request({
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: '/api/backup/import',
      headers: {
        ...(await currentSessionHeader()),
        'Content-Type': `multipart/form-data; boundary=${BOUNDARY}`,
        'Content-Length': body.length,
      },
    });
    const answer = new Promise<number | undefined>((resolve, reject) => {
      client.on('response', (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      client.on('error', reject);
    });
    for (let offset = 0; offset < body.length; offset += pieceSize) {
      client.write(body.subarray(offset, offset + pieceSize));
      await new Promise((resolve) => setTimeout(resolve, durationMs / pieces));
    }
    client.end();
    return answer;
  }

  it("should restore an archive whose upload lasts longer than Node's default request timeout", async () => {
    await seedCocktail({ name: 'Mojito' });
    const backup = await exportBackup();
    await prisma.cocktail.deleteMany();
    const server = await listenWithShortTimeouts(OLD_REQUEST_TIMEOUT_MS);
    try {
      const status = await postSlowly(
        server.port,
        multipartBody(backup),
        5 * OLD_REQUEST_TIMEOUT_MS,
      );

      expect(status).toBe(200);
      expect(await cocktailNames()).toEqual(['Mojito']);
    } finally {
      server.close();
    }
  });
});

describe('concurrent backup restores and exports', () => {
  const IN_PROGRESS_EN =
    'A backup restore is already in progress: wait for it to finish, then reload the page and sign in again (the restore ends every session)';
  const IN_PROGRESS_FR =
    'Une restauration de sauvegarde est déjà en cours : attendez qu’elle se termine, puis rechargez la page et reconnectez-vous (la restauration ferme toutes les sessions)';
  const EXPORT_IN_PROGRESS_EN =
    'A backup is being exported: wait for its download to finish, then start the restore again';
  const EXPORT_IN_PROGRESS_FR =
    'Une sauvegarde est en cours d’export : attendez la fin de son téléchargement, puis relancez la restauration';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Holds the next restore right before it closes the live database (after its
   * checks and extraction, before the switch), until `release()` is called.
   */
  function holdNextRestore(): Hold {
    const { held, release, wait } = gate();
    const disconnect = prisma.$disconnect.bind(prisma);
    vi.spyOn(prisma, '$disconnect').mockImplementationOnce(async () => {
      await wait();
      return disconnect();
    });
    return { held, release };
  }

  it('simulates an evening on each side of a restore but never during the switch', async () => {
    const saved = await seedBottle({ capacityMl: 600, remainingPercent: 100 });
    const unit = await seedUnit();
    const source = { sourceType: 'BOTTLE' as const, bottleId: saved.id };
    const a = await seedCocktailUsing('A', unit.id, [{ ...source, quantity: 5 }]);
    const b = await seedCocktailUsing('B', unit.id, [{ ...source, quantity: 4 }]);
    const recipes = [
      { cocktailId: a.id, glasses: 4 },
      { cocktailId: b.id, glasses: 3 },
    ];
    const simulate = (headers: { Authorization: string }) =>
      request.post('/api/availability/evening').set(headers).send({ recipes });
    const session = await currentSessionHeader();
    const reader = await seedApiToken({ scope: 'READ_ONLY' });
    const writer = await seedApiToken({ scope: 'READ_WRITE' });

    await withBackupFile(async (archive) => {
      const live = await prisma.bottle.update({
        where: { id: saved.id },
        data: { remainingPercent: 50 },
      });
      const switching = holdNextRestore();
      const retaining = gate();
      const retain = restoreCopies.retainRestoreCopies;
      vi.spyOn(restoreCopies, 'retainRestoreCopies').mockImplementationOnce(async (copy) => {
        await retaining.wait();
        await retain(copy);
      });
      // Keep preparation waiting for a previously admitted write.
      const finishWrite = requireAccess('write');
      const restoring = restoreBackup(archive);
      try {
        expect(writesPaused()).toBe(true);
        const prepared = await simulate(session);
        expect.soft(prepared.status).toBe(200);
        expect.soft(prepared.body).toMatchObject({
          feasible: false,
          volumes: [{ sourceId: saved.id, requiredMl: 320, availableMl: 300, missingMl: 20 }],
        });
        expectDocumentedResponse(prepared);
        for (const token of [reader, writer]) {
          expectDocumentedResponse(await simulate(token.header).expect(403));
        }
        expect(await prisma.bottle.findMany()).toEqual([live]);
        finishWrite();

        await Promise.race([switching.held, restoring]);
        const auth = vi.spyOn(prisma.user, 'findUnique');
        const calculation = vi.spyOn(availability, 'simulateEvening');
        const blocked = await simulate(session).expect(503);
        expectDocumentedResponse(blocked);
        for (const token of [reader, writer]) await simulate(token.header).expect(403);
        expect(auth).not.toHaveBeenCalled();
        expect(calculation).not.toHaveBeenCalled();
        switching.release();

        await Promise.race([retaining.held, restoring]);
        expect(restoreInProgress()).toBe(true);
        expect(writesPaused()).toBe(false);
        expectDocumentedResponse(await simulate(session).expect(401));
        for (const token of [reader, writer]) await simulate(token.header).expect(403);
        const fresh = await currentSessionHeader();
        const restored = await simulate(fresh).expect(200);
        expect(calculation).toHaveBeenCalledTimes(1);
        expectDocumentedResponse(restored);
        expect(restored.body).toMatchObject({
          feasible: true,
          volumes: [{ sourceId: saved.id, requiredMl: 320, availableMl: 600, missingMl: 0 }],
        });
        expect(await prisma.bottle.findMany()).toEqual([saved]);
        await request.get('/api/backup/export').set(fresh).expect(409);
      } finally {
        finishWrite();
        switching.release();
        retaining.release();
        await restoring;
      }
    });
  });

  it('refuses writes and photo replacements during the switch', async () => {
    const imagePath = await storeUploadedImage(await testImage());
    const cocktail = await seedCocktail({ imagePath });
    const bytes = fs.readFileSync(uploadedFile(imagePath));
    const backup = await exportBackup();
    const headers = await currentSessionHeader();
    const restore = holdNextRestore();
    const restoring = importBackup(backup);
    try {
      await restore.held;
      const user = vi.spyOn(prisma.user, 'findUnique');
      const health = vi.spyOn(prisma, '$queryRaw');
      const put = await request.put('/api/settings').set(headers).send({ siteName: 'Concurrent' });
      const photo = await request
        .post(`/api/cocktails/${cocktail.id}/image`)
        .set(headers)
        .attach('image', await testImage(), 'new.jpg');
      expect([put.status, photo.status]).toEqual([503, 503]);
      expectContract(ApiError, put.body);
      await request.get('/api/public/menus').expect(503);
      await request.get('/api/settings').set(headers).expect(503);
      await request.options('/api/settings').set(headers).expect(503);
      await request.post('/api/mcp').set(headers).send({}).expect(503);
      await request.get('/api/health').expect(503, { status: 'unavailable' });
      await request.get(`/uploads/${imagePath}`).expect(503);
      await request.head(`/uploads/${imagePath}`).expect(503);
      expect(user).not.toHaveBeenCalled();
      expect(health).not.toHaveBeenCalled();
    } finally {
      restore.release();
      expect((await restoring).status).toBe(200);
    }
    await request.get('/api/health').expect(200);
    await request.get('/api/settings').set(headers).expect(401);
    await request
      .put('/api/settings')
      .set(await currentSessionHeader())
      .send({ siteName: 'New' })
      .expect(200);
    const restored = await prisma.cocktail.findUniqueOrThrow({ where: { id: cocktail.id } });
    expect(restored.imagePath).toBe(imagePath);
    expect((await request.get(`/uploads/${imagePath}`).expect(200)).body).toEqual(bytes);
    await backfillImageVariants(prisma);
  });

  it('keeps the switch closed after the restoring client disconnects', async () => {
    await seedCocktail({ name: 'Recovered' });
    const archive = await exportBackup();
    await prisma.cocktail.deleteMany();
    const server = http.createServer(app);
    const listener = await listenOnLoopback(server);
    const closed = new Promise<void>((resolve) => {
      server.once('request', (_req, res: http.ServerResponse) => res.once('close', resolve));
    });
    const body = new FormData();
    body.append('backup', new Blob([new Uint8Array(archive)]), 'backup.zip');
    const controller = new AbortController();
    const restore = holdNextRestore();
    const client = fetch(`http://127.0.0.1:${listener.port}/api/backup/import`, {
      method: 'POST',
      headers: authHeader(),
      body,
      signal: controller.signal,
    });
    try {
      await restore.held;
      controller.abort();
      await expect(client).rejects.toMatchObject({ name: 'AbortError' });
      await closed;
      await request.get('/api/public/menus').expect(503);
      await request
        .put('/api/settings')
        .set(authHeader())
        .send({ siteName: 'Too early' })
        .expect(503);
    } finally {
      restore.release();
      listener.close();
      await vi.waitFor(async () => {
        await request.get('/api/health').expect(200);
      });
      // Health resumes before retention. The disconnected client has no
      // response left to await, so explicitly drain the restore before teardown.
      await vi.waitFor(() => expect(restoreInProgress()).toBe(false));
    }
    expect(await cocktailNames()).toEqual(['Recovered']);
    expect(restoreLeftovers()).toEqual([]);
  });

  it.each(['get', 'options'] as const)(
    'waits for %s already in authentication before checkpointing',
    async (method) => {
      await withBackupFile(async (zipPath) => {
        // Neither validation failures nor unmatched paths reach a handler.
        await request.put('/api/settings').set(authHeader()).send({ siteName: 42 }).expect(400);
        await request.get('/api/settings').expect(401);
        await request.get('/api/unmatched').expect(404);
        await request.options('/api/public/menus').expect(200);
        const reading = holdNextAuthentication();
        const response = request[method]('/api/settings')
          .set(authHeader())
          .then((res) => res);
        await reading.held;
        const checkpoint = vi.spyOn(prisma, '$queryRawUnsafe');
        const restore = restoreBackup(zipPath);
        try {
          await vi.waitFor(async () => {
            await request.get('/api/public/menus').expect(503);
          });
          expect(checkpoint).not.toHaveBeenCalled();
        } finally {
          reading.release();
          await restore;
        }
        expect((await response).status).toBe(200);
        expect(checkpoint).toHaveBeenCalledWith('PRAGMA wal_checkpoint(TRUNCATE);');
        await request.get('/api/public/menus').expect(200);
      });
    },
  );

  /** Pause just before or just after SQLite writes the snapshot, before any photo lookup. */
  function holdNextSnapshot(when: 'before' | 'after' = 'before'): Hold {
    const { held, release, wait } = gate();
    const executeRawUnsafe = prisma.$executeRawUnsafe.bind(prisma);
    async function snapshot(...args: Parameters<typeof executeRawUnsafe>) {
      if (when === 'before') await wait();
      const rows = await executeRawUnsafe(...args);
      if (when === 'after') await wait();
      return rows;
    }
    vi.spyOn(prisma, '$executeRawUnsafe').mockImplementationOnce(
      snapshot as typeof executeRawUnsafe,
    );
    return { held, release };
  }

  /**
   * Starts a download on a server of its own, through a client that reads nothing:
   * `closed` resolves when the server side of the response closes.
   */
  async function startUnreadDownload(downloadPath = '/api/backup/export') {
    const server = http.createServer(app);
    const listener = await listenOnLoopback(server);
    const closed = new Promise<void>((resolve) => {
      server.on('request', (_req, res: http.ServerResponse) => res.on('close', resolve));
    });
    const client = http.get({
      host: '127.0.0.1',
      port: listener.port,
      path: downloadPath,
      headers: await currentSessionHeader(),
    });
    // The test destroys the request on purpose
    client.on('error', () => {});
    const response = new Promise<http.IncomingMessage>((resolve) =>
      client.on('response', (res) => {
        res.pause();
        resolve(res);
      }),
    );
    const stop = () => {
      client.destroy();
      listener.close();
    };
    return { response, closed, stop, leave: () => client.destroy() };
  }

  it('drains an open photo stream before the switch and releases it on disconnect', async () => {
    await withBackupFile(async (zipPath) => {
      // Larger than the socket buffers: express.static is still streaming.
      fs.writeFileSync(uploadedFile('large.jpg'), Buffer.alloc(16 * 1024 * 1024));
      const download = await startUnreadDownload('/uploads/large.jpg');
      try {
        expect((await download.response).statusCode).toBe(200);
        const checkpoint = vi.spyOn(prisma, '$queryRawUnsafe');
        const restore = restoreBackup(zipPath);
        try {
          await vi.waitFor(async () => {
            await request.get('/api/public/menus').expect(503);
          });
          expect(checkpoint).not.toHaveBeenCalled();
        } finally {
          download.leave();
          await download.closed;
          await restore;
        }
        await request.get('/uploads/large.jpg').expect(404);
      } finally {
        download.stop();
      }
    });
  });

  /** Every file a restore writes or moves: the uploads, the copies of the database, the files next to it. */
  function restoreFiles() {
    return {
      uploads: uploadDirContent(),
      preRestoreCopies: preRestoreCopies(),
      nextToDatabase: fs.readdirSync(path.dirname(dbPath)).sort(),
    };
  }

  it('compares the ZIP against the snapshot when a real upload replaces a photo after VACUUM', async () => {
    const photo = await storeUploadedImage(await testImage());
    const cocktail = await seedCocktail({ imagePath: photo });
    const { held, release } = holdNextSnapshot('after');
    const exporting = requestExport();
    try {
      await held;
      const replacement = await request
        .post(`/api/cocktails/${cocktail.id}/image`)
        .set(await currentSessionHeader())
        .attach('image', await testImage({ width: 120 }), 'new.jpg');
      expect(replacement.status).toBe(200);
      expect(replacement.body.imagePath).not.toBe(photo);
      expect(fs.existsSync(uploadedFile(photo))).toBe(false);
    } finally {
      release();
    }

    const res = await exporting;
    expect(res.status).toBe(400);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(JSON.parse(String(res.body)).details).toEqual({ missingPhotos: 1 });
    const current = await prisma.cocktail.findUniqueOrThrow({ where: { id: cocktail.id } });
    expect(uploadEntries(await exportBackup())).toEqual([`uploads/${current.imagePath}`]);
  });

  it('explains a file disappearing between listing the uploads and opening it', async () => {
    await writeStoredPhoto('gone.jpg');
    await seedCocktail({ imagePath: 'gone.jpg' });
    const open = fs.promises.open;
    vi.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
      if (args[0] === uploadedFile('gone.jpg')) fs.unlinkSync(args[0]);
      return open(...args);
    });

    const res = await requestExport();
    expect(res.status).toBe(409);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(JSON.parse(String(res.body)).error).toMatch(/disappeared/);
  });

  it('should refuse a second restore with a translated 409 that touches nothing, and let the first one finish', async () => {
    await seedCocktail({ name: 'Restored' });
    const backup = withEntries(await exportBackup(), { 'uploads/first.jpg': 'first bytes' });
    const secondBackup = withEntries(backup, { 'uploads/second.jpg': 'second bytes' });
    await prisma.cocktail.deleteMany();
    await seedCocktail({ name: 'Live' });
    fs.writeFileSync(path.join(config.uploadDir, 'live.jpg'), 'live bytes');
    const { held, release } = holdNextRestore();

    const firstResponse = importBackup(backup);
    let first: Awaited<typeof firstResponse>;
    try {
      await held;
      const filesWhileHeld = restoreFiles();
      const write = vi.spyOn(fs, 'createWriteStream');

      const second = await importBackup(secondBackup);
      const secondInFrench = await request
        .post('/api/backup/import')
        .set(await currentSessionHeader())
        .set('Accept-Language', 'fr')
        .attach('backup', secondBackup, 'backup.zip');

      expect(second.status).toBe(409);
      expect(second.body).toEqual({ error: IN_PROGRESS_EN });
      expect(secondInFrench.status).toBe(409);
      expect(secondInFrench.body).toEqual({ error: IN_PROGRESS_FR });
      expect(restoreFiles()).toEqual(filesWhileHeld);
      expect(await cocktailNames()).toEqual(['Live']);
      // Refused before multer opens a temporary archive.
      expect(write).not.toHaveBeenCalled();
    } finally {
      // Even after a failed assertion: the next test must not start while this restore runs
      release();
      first = await firstResponse;
    }

    expect(first.status).toBe(200);
    expect(await cocktailNames()).toEqual(['Restored']);
    expect(uploadDirContent()).toEqual(['first.jpg']);
    expect(restoreLeftovers()).toEqual([]);
  });

  it('should refuse a second call made before the first one reached its first await', async () => {
    await withBackupFile(async (zipPath) => {
      const first = restoreBackup(zipPath);
      const second = restoreBackup(zipPath);

      await expect(second).rejects.toMatchObject({
        status: 409,
        i18nKey: 'errors.restoreInProgress',
      });
      await expect(first).resolves.toEqual({ skippedFiles: 0, restartRecommended: true });
    });
  });

  it('should refuse an export with a translated 409 while a restore runs, and let the restore finish', async () => {
    const backup = withEntries(await exportBackup(), { 'uploads/restored.jpg': 'restored bytes' });
    const { held, release } = holdNextRestore();

    const restoreResponse = importBackup(backup);
    let restored: Awaited<typeof restoreResponse>;
    try {
      await held;
      const createDir = vi.spyOn(fs, 'mkdtempSync');

      const exported = await requestExport();
      const exportedInFrench = await requestExport({ 'Accept-Language': 'fr' });

      expect(exported.status).toBe(409);
      expect(JSON.parse(String(exported.body))).toEqual({ error: IN_PROGRESS_EN });
      expect(exportedInFrench.status).toBe(409);
      expect(JSON.parse(String(exportedInFrench.body))).toEqual({ error: IN_PROGRESS_FR });
      // Refused before it copied the database
      expect(createDir).not.toHaveBeenCalled();
    } finally {
      release();
      restored = await restoreResponse;
    }

    expect(restored.status).toBe(200);
    expect(uploadDirContent()).toEqual(['restored.jpg']);
    expect(uploadEntries(await exportBackup())).toEqual(['uploads/restored.jpg']);
  });

  it('should refuse a restore with a translated 409 from the start of an export until its response closes', async () => {
    const backup = await exportBackup();
    // More than the socket buffers hold: the archive is still reading it while the client reads nothing
    fs.writeFileSync(
      path.join(config.uploadDir, 'large.jpg'),
      crypto.randomBytes(32 * 1024 * 1024),
    );
    const snapshot = holdNextSnapshot();
    const createDir = vi.spyOn(fs, 'mkdtempSync');
    const unreadExport = await startUnreadDownload();

    try {
      await snapshot.held;
      const whileCopyingDatabase = await importBackup(backup);
      snapshot.release();
      expect((await unreadExport.response).statusCode).toBe(200);
      const whileSending = await request
        .post('/api/backup/import')
        .set(await currentSessionHeader())
        .set('Accept-Language', 'fr')
        .attach('backup', backup, 'backup.zip');

      expect(whileCopyingDatabase.status).toBe(409);
      expect(whileCopyingDatabase.body).toEqual({ error: EXPORT_IN_PROGRESS_EN });
      expect(whileSending.status).toBe(409);
      expect(whileSending.body).toEqual({ error: EXPORT_IN_PROGRESS_FR });
      expect(uploadDirContent()).toEqual(['large.jpg']);

      // A client leaving mid-download must release the lock and discard the ZIP.
      unreadExport.leave();
      await unreadExport.closed;
      await vi.waitFor(() => expect(fs.existsSync(createDir.mock.results[0].value)).toBe(false));
      expect((await importBackup(backup)).status).toBe(200);
    } finally {
      snapshot.release();
      unreadExport.stop();
    }
  });

  it('removes the working directory when the client leaves during preparation', async () => {
    const backup = await exportBackup();
    const snapshot = holdNextSnapshot();
    const createDir = vi.spyOn(fs, 'mkdtempSync');
    const unreadExport = await startUnreadDownload();
    try {
      await snapshot.held;
      const dir = createDir.mock.results[0].value;
      expect(fs.existsSync(dir)).toBe(true);
      unreadExport.leave();
      await unreadExport.closed;
      snapshot.release();
      await vi.waitFor(() => expect(fs.existsSync(dir)).toBe(false));
      expect((await importBackup(backup)).status).toBe(200);
    } finally {
      snapshot.release();
      unreadExport.stop();
    }
  });

  it('keeps the export lock until a pending photo read settles after cancellation', async () => {
    const backup = await exportBackup();
    const photo = await writeStoredPhoto('pending.jpg');
    const reading = gate();
    const open = fs.promises.open;
    vi.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
      if (args[0] === uploadedFile('pending.jpg')) await reading.wait();
      return open(...args);
    });
    const writing = vi.spyOn(fs, 'createWriteStream');
    const download = await startUnreadDownload();
    try {
      await reading.held;
      const output = writing.mock.results[0].value;
      const closed = new Promise<void>((resolve) => output.once('close', resolve));
      download.leave();
      await closed;
      expect((await importBackup(backup)).status).toBe(409);
      expect(fs.readFileSync(uploadedFile('pending.jpg'))).toEqual(photo);
    } finally {
      reading.release();
      download.stop();
    }
    await vi.waitFor(() => expect(fs.existsSync(writing.mock.calls[0][0])).toBe(false));
    expect((await importBackup(backup)).status).toBe(200);
  });

  it('discards the partial ZIP when the connection closes during compression', async () => {
    const backup = await exportBackup();
    fs.writeFileSync(uploadedFile('large.jpg'), crypto.randomBytes(1024 * 1024));
    const createDir = vi.spyOn(fs, 'mkdtempSync');
    const unreadExport = await startUnreadDownload();
    const addZipBytes = BackupBudget.prototype.addZipBytes;
    const writing = vi
      .spyOn(BackupBudget.prototype, 'addZipBytes')
      .mockImplementationOnce(function (this: BackupBudget, size: number) {
        addZipBytes.call(this, size);
        unreadExport.leave();
      });
    try {
      await unreadExport.closed;
      expect(writing).toHaveBeenCalled();
      const dir = createDir.mock.results[0].value;
      await vi.waitFor(() => expect(fs.existsSync(dir)).toBe(false));
      expect((await importBackup(backup)).status).toBe(200);
    } finally {
      unreadExport.stop();
    }
  });

  it('should end an export whose client left before the handler ran, and keep no copy of the database', async () => {
    const backup = await exportBackup();
    const authentication = holdNextAuthentication();
    const unreadExport = await startUnreadDownload();
    const createDir = vi.spyOn(fs, 'mkdtempSync');

    try {
      await authentication.held;
      unreadExport.leave();
      await unreadExport.closed;
      authentication.release();
      expect((await importBackup(backup)).status).toBe(200);
      // The successful import creates its own staging and validation directories.
      expect(
        createDir.mock.calls.map(([prefix]) => path.basename(String(prefix))),
      ).not.toContainEqual(expect.stringMatching(/^carta-snapshot-/));
    } finally {
      authentication.release();
      unreadExport.stop();
    }
  });

  it('should let exports run together, and accept a restore once every one of them has ended', async () => {
    const endFirst = beginExport();
    const endSecond = beginExport();

    try {
      await withBackupFile(async (zipPath) => {
        const refused = { status: 409, i18nKey: 'errors.exportInProgress' };
        await expect(restoreBackup(zipPath)).rejects.toMatchObject(refused);
        endFirst();
        // Ending the same export twice must not end the other one
        endFirst();
        await expect(restoreBackup(zipPath)).rejects.toMatchObject(refused);
        endSecond();
        await expect(restoreBackup(zipPath)).resolves.toEqual({
          skippedFiles: 0,
          restartRecommended: true,
        });
      });
    } finally {
      endFirst();
      endSecond();
    }
  });

  it('should refuse an export as soon as a restore has started, before its first await', async () => {
    await withBackupFile(async (zipPath) => {
      const restoring = restoreBackup(zipPath);

      expect(() => beginExport()).toThrow('errors.restoreInProgress');
      await expect(restoring).resolves.toEqual({ skippedFiles: 0, restartRecommended: true });
      const endExport = beginExport();
      endExport();
    });
  });

  it.each([
    ['succeeded', 200, async (backup: Buffer) => backup],
    ['was refused for an invalid archive', 400, async () => Buffer.from('not a zip archive')],
    [
      'failed and was rolled back',
      500,
      async (backup: Buffer) => {
        vi.spyOn(prisma, '$connect').mockRejectedValueOnce(new Error('connect failed'));
        return backup;
      },
    ],
  ])('should accept a new restore after one that %s', async (_label, status, prepareFirst) => {
    const backup = await exportBackup();

    expect((await importBackup(await prepareFirst(backup))).status).toBe(status);
    const next = await importBackup(backup);

    expect(next.status).toBe(200);
  });
});

describe('backup restore and sessions', () => {
  const TOKEN_VERSION_MIGRATION = path.resolve(
    __dirname,
    '../../prisma/migrations/20261011120000_user_token_version/migration.sql',
  );
  const ADMIN_PASSWORD = 'testpass123';

  function tokenHeader(tokenVersion: number) {
    return { Authorization: `Bearer ${getAuthToken(1, { tokenVersion })}` };
  }

  function requestWithTokenVersion(tokenVersion: number) {
    return request.get('/api/cocktails').set(tokenHeader(tokenVersion));
  }

  /** Statuses of GET /api/cocktails for the tokens of versions `from` to `to`. */
  async function statusesForVersions(from: number, to: number): Promise<number[]> {
    const statuses: number[] = [];
    for (let version = from; version <= to; version++)
      statuses.push((await requestWithTokenVersion(version)).status);
    return statuses;
  }

  async function setTokenVersion(tokenVersion: number): Promise<void> {
    await prisma.user.update({ where: { id: 1 }, data: { tokenVersion } });
  }

  async function storedTokenVersion(): Promise<number> {
    return (await prisma.user.findUniqueOrThrow({ where: { id: 1 } })).tokenVersion;
  }

  /** What the restart does after the restore of a backup made before the column existed. */
  async function applyTokenVersionMigration(): Promise<void> {
    await prisma.$executeRawUnsafe(fs.readFileSync(TOKEN_VERSION_MIGRATION, 'utf8'));
  }

  /** A backup as v1.10.0 and older wrote it: no User.tokenVersion column. */
  async function backupWithoutTokenVersion(): Promise<Buffer> {
    return withDatabaseChanged(await exportBackup(), [
      'ALTER TABLE "User" DROP COLUMN "tokenVersion"',
    ]);
  }

  function login(password: string) {
    return request.post('/api/auth/login').send({ email: 'admin@test.local', password });
  }

  it('should refuse the tokens revoked after the backup was made, and the restoring one', async () => {
    const backup = await exportBackup();
    // Password changes or "log out everywhere" since the backup
    await setTokenVersion(3);

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(await storedTokenVersion()).toBe(4);
    expect(await statusesForVersions(0, 4)).toEqual([401, 401, 401, 401, 200]);
    expect(fs.existsSync(sessionFloorPath(dbPath))).toBe(false);
  });

  it('should refuse every earlier token when the backup has a higher version than the live database', async () => {
    await setTokenVersion(5);
    const backup = await exportBackup();
    await setTokenVersion(2);

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(await storedTokenVersion()).toBe(6);
    expect((await requestWithTokenVersion(2)).status).toBe(401);
    expect((await requestWithTokenVersion(5)).status).toBe(401);
    expect((await requestWithTokenVersion(6)).status).toBe(200);
  });

  it('should bring back the password of the backup', async () => {
    const backup = await exportBackup();
    const newPassword = 'a-newer-password';
    const change = await request
      .put('/api/settings/profile')
      .set(tokenHeader(0))
      .send({ currentPassword: ADMIN_PASSWORD, newPassword });
    expect(change.status).toBe(200);

    expect((await importBackup(backup)).status).toBe(200);

    expect((await login(newPassword)).status).toBe(401);
    expect((await login(ADMIN_PASSWORD)).status).toBe(200);
  });

  it('should raise the version above 0 when the live database has no user', async () => {
    await withBackupFile(async (zipPath) => {
      await prisma.user.deleteMany();
      await restoreBackup(zipPath);
    });

    expect(await storedTokenVersion()).toBe(1);
  });

  it('should keep the live database and its sessions when raising the restored version fails', async () => {
    const backup = await withDatabaseChanged(await exportBackup(), [
      'CREATE TRIGGER block_user_update BEFORE UPDATE ON "User" BEGIN SELECT RAISE(ABORT, \'blocked\'); END',
    ]);
    await seedCocktail({ name: 'Kept' });
    const copiesBefore = preRestoreCopies();

    const res = await importBackup(backup);

    expect(res.status).toBe(500);
    expect(await cocktailNames()).toEqual(['Kept']);
    expect((await requestWithTokenVersion(0)).status).toBe(200);
    expect(restoreLeftovers()).toEqual([]);
    // Nothing was replaced: no copy of the live database to keep
    expect(preRestoreCopies()).toEqual(copiesBefore);
  });

  describe('for a backup made before the tokenVersion column existed', () => {
    afterEach(async () => {
      // The next tests need the column, even when an assertion failed before the migration
      if (!(await hasTokenVersionColumn())) await applyTokenVersionMigration();
    });

    it.each([undefined, 1])(
      'preserves a session floor of %s on a DELETE writer refusal',
      async (floor) => {
        const backup = await backupWithoutTokenVersion();
        await setTokenVersion(3);
        if (floor !== undefined) writeSessionFloor(dbPath, floor);
        const file = sessionFloorPath(dbPath);
        const copies = preRestoreCopies();
        try {
          expect(await configureSqlite(prisma, { SQLITE_WAL: 'false' })).toBe('delete');
          await serveWithoutLockWait();
          await withDatabaseLock('writer', async () => {
            expect((await importBackup(backup)).status).toBe(500);
            expect(preRestoreCopies()).toEqual(copies);
            expect(fs.existsSync(file + '.tmp')).toBe(false);
            if (floor === undefined) expect(fs.existsSync(file)).toBe(false);
            else expect(fs.readFileSync(file, 'utf8')).toBe('1\n');
            expect(await storedTokenVersion()).toBe(3);
            expect(await statusesForVersions(2, 3)).toEqual([401, 200]);
          });
          expect((await importBackup(backup)).status).toBe(200);
          expect(fs.readFileSync(file, 'utf8')).toBe('3\n');
        } finally {
          await configureSqlite(prisma, {});
        }
      },
    );

    it('should refuse every earlier token once the next start has applied the session floor', async () => {
      const backup = await backupWithoutTokenVersion();
      await setTokenVersion(3);

      const res = await importBackup(backup);

      expect(res.status).toBe(200);
      expect(await hasTokenVersionColumn()).toBe(false);
      expect(fs.readFileSync(sessionFloorPath(dbPath), 'utf8').trim()).toBe('3');

      // Next start: the entrypoint migrates, then main() applies the floor
      await applyTokenVersionMigration();
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      await applySessionFloor(dbPath);
      log.mockRestore();

      expect(fs.existsSync(sessionFloorPath(dbPath))).toBe(false);
      expect(await storedTokenVersion()).toBe(4);
      expect(await statusesForVersions(0, 4)).toEqual([401, 401, 401, 401, 200]);

      // Versions keep going up: a password change does not revive a token issued before the restore
      const change = await request
        .put('/api/settings/profile')
        .set(tokenHeader(4))
        .send({ currentPassword: ADMIN_PASSWORD, newPassword: 'a-newer-password' });
      expect(change.status).toBe(200);
      expect(await statusesForVersions(0, 4)).toEqual([401, 401, 401, 401, 401]);
      expect(
        (await request.get('/api/cocktails').set({ Authorization: `Bearer ${change.body.token}` }))
          .status,
      ).toBe(200);
    });

    it('should keep the session floor when the restore is rolled back: one more sign-out, nothing else', async () => {
      const backup = withEntries(await backupWithoutTokenVersion(), {
        'uploads/restored.jpg': 'restored bytes',
      });
      const renameSync = fs.renameSync;
      // Fails after the database rename, when the restored files move in
      const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        if (path.basename(path.dirname(String(from))).startsWith('.restore-'))
          throw new Error('rename failed');
        renameSync(from, to);
      });

      try {
        expect((await importBackup(backup)).status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      expect(await hasTokenVersionColumn()).toBe(true);
      expect(await cocktailNames()).toEqual([]);
      expect((await requestWithTokenVersion(0)).status).toBe(200);
      expect(fs.readFileSync(sessionFloorPath(dbPath), 'utf8').trim()).toBe('0');

      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      await applySessionFloor(dbPath);
      log.mockRestore();
      expect(await statusesForVersions(0, 1)).toEqual([401, 200]);
    });
  });
});

describe('backup restore and the upgrade guide', () => {
  const APP_STATE_MIGRATION = path.resolve(
    __dirname,
    '../../prisma/migrations/20261126120000_app_state/migration.sql',
  );
  // A required action for 1.7.0: a false upgrade from the backup's 1.5.0 would show it
  const NOTES_1_7_0 =
    '---\nversion: 1.7.0\nrequired_actions:\n  - when: after\n    action: "Check the menus."\n---\n';
  let notesDir: string;

  function appState() {
    return prisma.appState.findUnique({ where: { id: 1 } });
  }

  /** The next start: the version runs again and logs what it found. */
  async function restartAs170(): Promise<{ actions: unknown[]; warnings: unknown[][] }> {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      return { actions: await recordStartup(prisma, '1.7.0', notesDir), warnings: warn.mock.calls };
    } finally {
      warn.mockRestore();
    }
  }

  beforeEach(() => {
    notesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-releases-'));
    fs.writeFileSync(path.join(notesDir, 'v1.7.0.md'), NOTES_1_7_0);
  });

  afterEach(async () => {
    fs.rmSync(notesDir, { recursive: true, force: true });
    // The next tests need the table, even when an assertion failed before the migration
    const tables = await prisma.$queryRawUnsafe<{ name: string }[]>(
      "SELECT name FROM sqlite_master WHERE name = 'AppState'",
    );
    if (tables.length === 0)
      await prisma.$executeRawUnsafe(fs.readFileSync(APP_STATE_MIGRATION, 'utf8'));
  });

  it('should keep the live state, not the one of the backup: no false notice at the next start', async () => {
    await seedAppState({ lastRunVersion: '1.5.0' });
    const backup = await exportBackup();
    await seedAppState({
      lastRunVersion: '1.7.0',
      pendingNoticeFrom: '1.6.0',
      pendingNoticeTo: '1.7.0',
    });
    const liveState = await appState();

    expect((await importBackup(backup)).status).toBe(200);

    expect(await appState()).toEqual(liveState);
    expect(await restartAs170()).toEqual({ actions: [], warnings: [] });
    expect(await appState()).toEqual(liveState);
  });

  it('should keep no state when the live database has none', async () => {
    await seedAppState({ lastRunVersion: '1.5.0' });
    const backup = await exportBackup();
    await prisma.appState.deleteMany();

    expect((await importBackup(backup)).status).toBe(200);

    expect(await appState()).toBeNull();
  });

  it('should record the running version without a notice after a backup made before the table existed', async () => {
    await seedAppState({ lastRunVersion: '1.7.0' });
    const backup = await withDatabaseChanged(await exportBackup(), ['DROP TABLE "AppState"']);

    expect((await importBackup(backup)).status).toBe(200);

    // Next start: the entrypoint migrates, then main() records the version
    await prisma.$executeRawUnsafe(fs.readFileSync(APP_STATE_MIGRATION, 'utf8'));
    expect(await restartAs170()).toEqual({ actions: [], warnings: [] });
    expect(await appState()).toMatchObject({ lastRunVersion: '1.7.0', pendingNoticeFrom: null });
  });
});

describe('backup and API tokens', () => {
  const API_TOKENS_MIGRATION = path.resolve(
    __dirname,
    '../../prisma/migrations/20261127180000_api_tokens/migration.sql',
  );

  async function unitsStatus(header: { Authorization: string }): Promise<number> {
    return (await request.get('/api/units').set(header)).status;
  }

  /** What the next start does: the migration creates the table, empty. One statement per call. */
  async function applyApiTokensMigration(): Promise<void> {
    const statements = fs.readFileSync(API_TOKENS_MIGRATION, 'utf8').split(';');
    for (const statement of statements.filter((sql) => sql.trim())) {
      await prisma.$executeRawUnsafe(statement);
    }
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    // The next tests need the table, even when an assertion failed before it came back
    const tables = await prisma.$queryRawUnsafe<{ name: string }[]>(
      "SELECT name FROM sqlite_master WHERE name = 'ApiToken'",
    );
    if (tables.length === 0) await applyApiTokensMigration();
  });

  it('should export no token, not even in the free pages of the database file', async () => {
    const { header, token } = await seedApiToken();
    const { tokenHash } = await prisma.apiToken.findFirstOrThrow();

    const databaseBytes = new AdmZip(await exportBackup()).getEntry('database.db')!.getData();

    const { result: exportedTokens } = await withDatabaseFile(databaseBytes, (client) =>
      client.apiToken.count(),
    );
    expect(exportedTokens).toBe(0);
    expect(databaseBytes.includes(tokenHash)).toBe(false);
    expect(databaseBytes.includes(token)).toBe(false);
    // The live token is untouched
    expect(await unitsStatus(header)).toBe(200);
  });

  it('should fail the export and delete the copy of the database when the tokens cannot be removed from it', async () => {
    await seedApiToken();
    // Copied into the snapshot by VACUUM INTO: the deletion fails there
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER "keep_api_tokens" BEFORE DELETE ON "ApiToken" BEGIN SELECT RAISE(ABORT, 'kept'); END`,
    );
    const rmSync = vi.spyOn(fs, 'rmSync');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await requestExport();

      expect(res.status).toBe(500);
      const snapshotPath = rmSync.mock.calls
        .map(([file]) => String(file))
        .find((file) => path.basename(file).startsWith('carta-snapshot-'));
      expect(snapshotPath).toBeDefined();
      expect(fs.existsSync(snapshotPath!)).toBe(false);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER "keep_api_tokens"');
    }
  });

  it('should revoke every token, those created before and after the backup', async () => {
    const before = await seedApiToken({ scope: 'READ_ONLY' });
    const backup = await exportBackup();
    const after = await seedApiToken({ scope: 'READ_WRITE' });

    expect((await importBackup(backup)).status).toBe(200);

    expect(await prisma.apiToken.count()).toBe(0);
    expect([await unitsStatus(before.header), await unitsStatus(after.header)]).toEqual([401, 401]);
  });

  it('should revoke the tokens of a database file that carries some', async () => {
    const { header, token } = await seedApiToken();
    const { tokenHash, expiresAt } = await prisma.apiToken.findFirstOrThrow();
    // A database copied by hand rather than exported by Carta
    const backup = await withDatabaseChanged(await exportBackup(), [
      `INSERT INTO "ApiToken" ("userId", "name", "tokenHash", "lastFour", "scope", "expiresAt")
       VALUES (1, 'Copied', '${tokenHash}', '${token.slice(-4)}', 'READ_WRITE', ${expiresAt.getTime()})`,
    ]);

    expect((await importBackup(backup)).status).toBe(200);

    expect(await prisma.apiToken.count()).toBe(0);
    expect(await unitsStatus(header)).toBe(401);
  });

  it('should restore a backup made before the table existed', async () => {
    const { header } = await seedApiToken();
    // The manual audit flags these names, but neither breaks a foreign key.
    await seedCategory({ name: 'Rum' });
    await seedCategory({ name: 'RUM' });
    const menu = await seedMenu();
    const cocktail = await seedCocktail();
    const entry = await addCocktailToMenu(menu.id, cocktail.id, { menuSectionId: null });
    const backup = await withDatabaseChanged(await exportBackup(), ['DROP TABLE "ApiToken"']);
    await prisma.menuCocktail.deleteMany();
    await prisma.category.deleteMany();

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(res.body.restartRecommended).toBe(true);
    expect(await prisma.menuCocktail.findMany()).toEqual([entry]);
    expect(await prisma.category.count()).toBe(2);
    // Before the restart: "Sign out everywhere" still ends the sessions, without the table
    const session = await currentSessionHeader();
    const logoutAll = await request.post('/api/auth/logout-all').set(session);
    expect(logoutAll.status).toBe(200);
    expect(await unitsStatus(session)).toBe(401);
    // Next start: the migration creates the table, empty
    await applyApiTokensMigration();
    expect(await unitsStatus(header)).toBe(401);
  });
});

describe('backup and the Code Mode setting', () => {
  const CODE_MODE_MIGRATION = path.resolve(
    __dirname,
    '../../prisma/migrations/20261127200000_site_code_mode/migration.sql',
  );

  async function codeModeColumns(): Promise<number> {
    const columns = await prisma.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM pragma_table_info('SiteSettings') WHERE name = 'codeModeEnabled'`,
    );
    return columns.length;
  }

  /** What the next start does: the migration adds the column, off. */
  async function applyCodeModeMigration(): Promise<void> {
    await prisma.$executeRawUnsafe(fs.readFileSync(CODE_MODE_MIGRATION, 'utf8'));
  }

  async function codeModeEnabled(): Promise<boolean> {
    const res = await request.get('/api/settings').set(await currentSessionHeader());
    expect(res.status).toBe(200);
    return res.body.codeModeEnabled as boolean;
  }

  afterEach(async () => {
    // The next tests need the column, even when an assertion failed before the migration
    if ((await codeModeColumns()) === 0) await applyCodeModeMigration();
  });

  it('should turn Code Mode off, even when the backup and the live instance had it on', async () => {
    await prisma.siteSettings.update({ where: { id: 1 }, data: { codeModeEnabled: true } });
    const backup = await exportBackup();

    expect((await importBackup(backup)).status).toBe(200);

    expect(await codeModeEnabled()).toBe(false);
  });

  it('should keep Code Mode off after restoring a backup made before the setting existed', async () => {
    await prisma.siteSettings.update({ where: { id: 1 }, data: { codeModeEnabled: true } });
    const backup = await withDatabaseChanged(await exportBackup(), [
      'ALTER TABLE "SiteSettings" DROP COLUMN "codeModeEnabled"',
    ]);

    expect((await importBackup(backup)).status).toBe(200);
    expect(await codeModeColumns()).toBe(0);
    // Next start: the migration adds the column, off
    await applyCodeModeMigration();
    expect(await codeModeEnabled()).toBe(false);
  });
});

describe('backup and the plurals of units (E-69)', () => {
  const UNIT_MIGRATION = path.resolve(
    __dirname,
    '../../prisma/migrations/20261201120000_unit_plural_menu_display/migration.sql',
  );
  const NEW_COLUMNS = [
    'menuDisplay',
    'pluralName',
    'pluralNameTranslations',
    'abbreviationTranslations',
  ];

  async function newUnitColumns(): Promise<number> {
    const columns = await prisma.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM pragma_table_info('Unit') WHERE name IN (${NEW_COLUMNS.map((name) => `'${name}'`).join(', ')})`,
    );
    return columns.length;
  }

  /** What the next start does: the migration adds the columns and fills those of the default units. */
  async function applyUnitMigration(): Promise<void> {
    const statements = fs.readFileSync(UNIT_MIGRATION, 'utf8').split(';');
    for (const statement of statements.filter((sql) => sql.trim())) {
      await prisma.$executeRawUnsafe(statement);
    }
  }

  async function unitByAbbreviation(abbreviation: string) {
    const res = await request.get('/api/public/units');
    expect(res.status).toBe(200);
    return (res.body as { abbreviation: string }[]).find(
      (unit) => unit.abbreviation === abbreviation,
    );
  }

  afterEach(async () => {
    // The next tests need the columns, even when an assertion failed before the migration
    if ((await newUnitColumns()) === 0) await applyUnitMigration();
  });

  it('should bring back the plural, the translations and the menu display of a unit', async () => {
    await seedUnit({
      name: 'Feuille',
      abbreviation: 'feuille',
      conversionFactorToMl: null,
      pluralName: 'Feuilles',
      pluralNameTranslations: JSON.stringify({ en: 'Leaves' }),
      abbreviationTranslations: JSON.stringify({ en: 'leaf' }),
    });
    const backup = await exportBackup();
    await prisma.unit.update({
      where: { abbreviation: 'feuille' },
      data: { pluralName: null, pluralNameTranslations: null, menuDisplay: 'NONE' },
    });

    expect((await importBackup(backup)).status).toBe(200);

    expect(await unitByAbbreviation('feuille')).toMatchObject({
      menuDisplay: 'NAME',
      pluralName: 'Feuilles',
      pluralNameTranslations: { en: 'Leaves' },
      abbreviationTranslations: { en: 'leaf' },
    });
  });

  it('should fill the plurals of the default units at the next start after restoring a backup made before them', async () => {
    await seedUnit({
      name: 'Pièce',
      abbreviation: 'pce',
      conversionFactorToMl: null,
      nameTranslations: JSON.stringify({ fr: 'Pièce', en: 'Piece' }),
    });
    await seedUnit({ name: 'Dose', abbreviation: 'dose', conversionFactorToMl: 40 });
    const backup = await withDatabaseChanged(
      await exportBackup(),
      NEW_COLUMNS.map((column) => `ALTER TABLE "Unit" DROP COLUMN "${column}"`),
    );

    const res = await importBackup(backup);

    expect(res.status).toBe(200);
    expect(res.body.restartRecommended).toBe(true);
    expect(await newUnitColumns()).toBe(0);
    // Next start: the migration adds the columns
    await applyUnitMigration();
    expect(await unitByAbbreviation('pce')).toMatchObject({
      menuDisplay: 'NONE',
      pluralName: 'Pièces',
      pluralNameTranslations: { fr: 'Pièces', en: 'Pieces' },
      abbreviationTranslations: { en: 'pc' },
    });
    expect(await unitByAbbreviation('dose')).toMatchObject({
      menuDisplay: 'ABBREVIATION',
      pluralName: null,
    });
  });
});

describe('backup import validation', () => {
  const validMetadata = JSON.stringify({ version: 1 });
  const migrationsDir = path.join(PRISMA_DIR, 'migrations');

  function traceMigrationReads(firstFailure?: Error) {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn');
    const read = fs.readdirSync;
    const phases: string[] = [];
    vi.spyOn(fs, 'readdirSync').mockImplementation((dir, options) => {
      // Trace ZIP validation only. Retention lists scripts independently after reconnect.
      if (dir === migrationsDir && writesPaused()) {
        // Only the second lookup sees the photo staging directory.
        const staged = read(config.uploadDir).some((name) =>
          name.startsWith(UPLOADS_STAGING_PREFIX),
        );
        phases.push(staged ? 'after staging' : 'before staging');
        if (firstFailure && phases.length === 1 && !staged) throw firstFailure;
      }
      return read(dir, options);
    });

    return {
      error,
      expectReads(...expected: string[]) {
        expect(phases).toEqual(expected);
        expect(warn).not.toHaveBeenCalled();
      },
    };
  }

  // Multer gives the received archive a temporary name of 32 hex digits.
  function isReceivedArchive(file: string): boolean {
    return /^[0-9a-f]{32}$/.test(path.basename(file));
  }

  function trackReceivedArchive() {
    const stat = vi.spyOn(fs, 'statSync');
    return () => {
      const received = stat.mock.calls.map(([file]) => String(file)).find(isReceivedArchive);
      expect(received).toBeDefined();
      expect(fs.existsSync(received!)).toBe(false);
    };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['temporary folder', 'final folder', 'root alias'])(
    'keeps live data on a transient encoder failure before a %s and permits retry',
    async (obstacle) => {
      const modern = await storeUploadedImage(await testImage());
      await seedCocktail({ imagePath: modern });
      const { backup, saved, session, apiToken, expectLive } = await exportThenReplaceCocktail();
      const copy = 'saved-480.webp';
      const alias = copy.toUpperCase();
      const folder = obstacle === 'final folder' ? copy : `.${copy}.partial`;
      const name =
        obstacle === 'root alias' ? alias : `${folder}/${derivedVariantNames(modern)[0]}`;
      const blocked = withEntries(backup, { [`uploads/${name}`]: 'different bytes' });
      if (obstacle === 'root alias') foldSpelling(alias, copy);
      const failure = new Error('Encoder failed on /private/photo');
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const expectRemoved = trackReceivedArchive();
      vi.spyOn(sharp.prototype, 'webp').mockImplementationOnce(() => {
        throw failure;
      });

      const refused = await importBackup(blocked);
      if (refused.status === 200) await backfillImageVariants(prisma);
      expect(refused.status).toBe(500);
      expect(refused.body).toEqual({ error: en.errors.serverError });
      expect(log).toHaveBeenCalledExactlyOnceWith(failure);
      expectRemoved();
      expect(writesPaused()).toBe(false);
      await expectLive();
      await request.get('/api/units').set(apiToken).expect(200);

      const retry = await importBackup(blocked);
      expect(retry.status).toBe(400);
      expect(retry.body.error).toBe(
        obstacle === 'root alias'
          ? en.errors.backupPhotoNameCollision
          : en.errors.backupPhotoPathConflict,
      );
      await expectLive();
      await request.get('/api/units').set(apiToken).expect(200);
      const restored = await importBackup(backup);
      expect(restored.status).toBe(200);
      await backfillImageVariants(prisma);
      expect(fs.readFileSync(uploadedFile('saved.jpg'))).toEqual(saved);
      expect(await sharp(uploadedFile(copy)).metadata()).toMatchObject({
        format: 'webp',
        width: 64,
      });
      await request.get('/api/auth/me').set(session).expect(401);
      await request.get('/api/units').set(apiToken).expect(401);
      expect(restoreLeftovers()).toEqual([]);
    },
  );

  it('should answer 400 JSON without a file', async () => {
    const res = await request.post('/api/backup/import').set(authHeader());

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No file uploaded');
  });

  it.each([
    ['that is not a zip', async () => Buffer.from('not a zip archive')],
    [
      'whose central directory is broken',
      async () => {
        const zip = zipWith({ 'metadata.json': validMetadata, 'database.db': 'x' });
        zip.writeUInt32LE(0, zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])));
        return zip;
      },
    ],
    ['without metadata.json', async () => zipWith({ 'database.db': 'x' })],
    [
      'with an unreadable metadata.json',
      async () => zipWith({ 'metadata.json': '{not json', 'database.db': 'x' }),
    ],
    [
      'with a null metadata.json',
      async () => zipWith({ 'metadata.json': 'null', 'database.db': 'x' }),
    ],
    ['without database.db', async () => zipWith({ 'metadata.json': validMetadata })],
    [
      'with an unsupported metadata version',
      async () => zipWith({ 'metadata.json': '{"version":2}', 'database.db': 'x' }),
    ],
    [
      'whose database.db data is corrupt',
      async () =>
        withBadCrc(
          zipWith({ 'metadata.json': validMetadata, 'database.db': 'x'.repeat(1000) }),
          'database.db',
        ),
    ],
    [
      'whose database.db is plain text',
      async () => zipWith({ 'metadata.json': validMetadata, 'database.db': 'plain text' }),
    ],
    [
      'whose database.db only has a SQLite header',
      async () =>
        zipWith({
          'metadata.json': validMetadata,
          'database.db': Buffer.concat([
            Buffer.from('SQLite format 3\0', 'latin1'),
            Buffer.alloc(200, 7),
          ]),
        }),
    ],
    [
      'whose database fails the integrity check',
      async () => {
        const backup = await withDatabaseChanged(await exportBackup(), breakIntegrity);
        const bytes = new AdmZip(backup).getEntry('database.db')!.getData();
        const { result } = await withDatabaseFile(
          bytes,
          (client) => client.$queryRaw`PRAGMA integrity_check`,
        );
        expect(result).toEqual([{ integrity_check: 'CHECK constraint failed in Checked' }]);
        return backup;
      },
    ],
    [
      'whose database misses the application tables',
      async () =>
        zipWith({
          'metadata.json': validMetadata,
          'database.db': await sqliteFileWith(['CREATE TABLE Other (id INTEGER)']),
        }),
    ],
  ])('should answer 400 and keep the data for a backup %s', async (_label, buildBackup) => {
    const backup = await buildBackup();
    await seedCocktail({ name: 'Mojito' });
    fs.writeFileSync(path.join(config.uploadDir, 'kept.jpg'), 'kept bytes');
    const { expectReads, error } = traceMigrationReads();

    const res = await importBackup(backup);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error:
        'This file is not a Carta Cocktail backup: choose the ZIP archive downloaded with "Export Backup" from this application',
    });
    expectReads();
    expect(error).not.toHaveBeenCalled();
    expect(await cocktailNames()).toEqual(['Mojito']);
    expect(uploadDirContent()).toEqual(['kept.jpg']);
    expect(restoreLeftovers()).toEqual([]);
  });

  it.each([
    [
      'too many entries',
      /5,000 ZIP entries/,
      () => {
        const files: Record<string, string> = {
          'metadata.json': validMetadata,
          'database.db': 'x',
        };
        for (let i = 0; i < 4999; i++) files[`uploads/${i}.jpg`] = '';
        return zipWith(files);
      },
    ],
    [
      'too many extracted bytes',
      /500 MiB after extraction/,
      () =>
        withClaimedSize(
          zipWith({ 'metadata.json': validMetadata, 'database.db': 'x' }),
          250 * 1024 ** 2 + 1,
        ),
    ],
  ])('explains %s before extraction and keeps the live data', async (_label, error, build) => {
    await seedCocktail({ name: 'Live' });
    await writeStoredPhoto('live.jpg');
    const res = await importBackup(build());

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(error);
    expect(await cocktailNames()).toEqual(['Live']);
    expect(uploadDirContent()).toEqual(['live.jpg']);
    expect(restoreLeftovers()).toEqual([]);
  });

  it.each([
    ['en', 'Internal server error'],
    ['fr', 'Erreur interne du serveur'],
  ])(
    'keeps live data and sessions when reading the uploaded ZIP fails (%s)',
    async (language, message) => {
      const backup = await exportBackup();
      const photo = await writeStoredPhoto('live.jpg', await testImage());
      await seedCocktail({ name: 'Live', imagePath: 'live.jpg' });
      const session = await currentSessionHeader();
      const { header: apiToken } = await seedApiToken();
      const copiesBefore = preRestoreCopies();
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failure = Object.assign(new Error('Cannot read uploaded ZIP'), { code: 'EACCES' });
      let received: string | undefined;
      const read = fs.readFileSync;
      vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) => {
        if (typeof file === 'string' && isReceivedArchive(file)) {
          received = file;
          throw failure;
        }
        return read(file, options);
      });

      const res = await importBackup(backup, language);

      expect(received).toBeDefined();
      expect(fs.existsSync(received!)).toBe(false);
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: message });
      expect(log).toHaveBeenCalledExactlyOnceWith(failure);
      expect(await cocktailNames()).toEqual(['Live']);
      expect(uploadDirContent()).toEqual(['live.jpg']);
      expect(fs.readFileSync(uploadedFile('live.jpg'))).toEqual(photo);
      await request.get('/api/auth/me').set(session).expect(200);
      await request.get('/api/units').set(apiToken).expect(200);
      expect(preRestoreCopies()).toEqual(copiesBefore);
      expect(restoreLeftovers()).toEqual([]);
      expect(fs.existsSync(sessionFloorPath(dbPath))).toBe(false);
    },
  );

  // Each placeholder has the length of the name it takes: adm-zip cannot write a name twice
  it.each([
    ['uploads/bb.jpg', 'uploads/aa.jpg', 'en', /not a Carta Cocktail backup/],
    ['database.dx', 'database.db', 'fr', /n'est pas une sauvegarde de Carta Cocktail/],
    ['metadata.jsox', 'metadata.json', 'en', /not a Carta Cocktail backup/],
  ])(
    'should answer 400 and keep data and accesses when %s repeats %s (%s)',
    async (placeholder, name, language, message) => {
      const jpeg = await writeStoredPhoto('aa.jpg');
      await seedCocktail({ name: 'Archived', imagePath: 'aa.jpg' });
      const valid = await exportBackup();
      const backup = withRawEntryName(
        withEntries(valid, { [placeholder]: 'other bytes' }),
        placeholder,
        name,
      );
      expect(() => new AdmZip(backup).getEntries()).toThrow('Duplicate entry name');
      const session = await currentSessionHeader();
      const { header: apiToken } = await seedApiToken();
      await seedCocktail({ name: 'Live' });
      const copiesBefore = preRestoreCopies();
      const disconnect = vi.spyOn(prisma, '$disconnect');
      const expectArchiveRemoved = trackReceivedArchive();

      const res = await importBackup(backup, language);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: expect.stringMatching(message) });
      expect(disconnect).not.toHaveBeenCalled();
      expectArchiveRemoved();
      expect(await cocktailNames()).toEqual(['Archived', 'Live']);
      expect(uploadDirContent()).toEqual(['aa.jpg']);
      expect(fs.readFileSync(uploadedFile('aa.jpg'))).toEqual(jpeg);
      expect((await request.get('/api/units').set(session)).status).toBe(200);
      expect((await request.get('/api/units').set(apiToken)).status).toBe(200);
      expect(restoreLeftovers()).toEqual([]);
      expect(preRestoreCopies()).toEqual(copiesBefore);
      expect(fs.existsSync(sessionFloorPath(dbPath))).toBe(false);

      // The refusal released the restore: the archive without the second name goes through
      expect((await importBackup(valid)).status).toBe(200);
      expect(await cocktailNames()).toEqual(['Archived']);
      // Queued after the backfill this restore started: keep that one out of the next test
      await backfillImageVariants(prisma);
    },
  );

  it.each([
    [
      'en',
      'Restore refused. Foreign key violations: 3. No data was replaced. Check a copy of the backup as described in docs/operations.md.',
    ],
    [
      'fr',
      'Restauration refusée. Nombre de violations de clés étrangères : 3. Aucune donnée remplacée. Vérifiez une copie de la sauvegarde en suivant docs/operations.md.',
    ],
  ])(
    'refuses broken foreign keys before switching and accepts a healthy retry (%s)',
    async (language, error) => {
      const { backup, saved, session, apiToken, expectLive } = await exportThenReplaceCocktail();
      // Two missing parents on one row count separately. Only the extracted copy is damaged.
      const broken = await withDatabaseChanged(backup, [
        'PRAGMA foreign_keys = OFF',
        'INSERT INTO MenuCocktail (menuId, cocktailId) VALUES (91001, 91002)',
        "INSERT INTO CocktailInstruction (cocktailId, stepNumber, text) VALUES (91003, 1, 'Private recipe')",
      ]);
      await withDatabaseFile(
        new AdmZip(broken).getEntry('database.db')!.getData(),
        async (client) => {
          expect(await client.$queryRaw`PRAGMA integrity_check`).toEqual([
            { integrity_check: 'ok' },
          ]);
          expect(await client.$queryRaw`PRAGMA foreign_key_check`).toHaveLength(3);
        },
      );
      const expectArchiveRemoved = trackReceivedArchive();
      const disconnect = vi.spyOn(prisma, '$disconnect');

      const refused = await importBackup(broken, language);

      expect(refused.status).toBe(400);
      expect(expectContract(ApiError, refused.body)).toEqual({
        error,
        details: { foreignKeyViolations: 3 },
      });
      expect(disconnect).not.toHaveBeenCalled();
      expectArchiveRemoved();
      await expectLive();
      await request.get('/api/units').set(apiToken).expect(200);

      const restored = await importBackup(backup, language);
      await backfillImageVariants(prisma);
      expect(restored.status).toBe(200);
      expect(await cocktailNames()).toEqual(['Saved']);
      expect(fs.readFileSync(uploadedFile('saved.jpg'))).toEqual(saved);
      await request.get('/api/auth/me').set(session).expect(401);
      await request.get('/api/units').set(apiToken).expect(401);
      expect(restoreLeftovers()).toEqual([]);
    },
  );

  it('detects an orphan before token removal even if a table shadows the SQLite check', async () => {
    const backup = await withDatabaseChanged(await exportBackup(), [
      'CREATE TABLE pragma_foreign_key_check (id INTEGER)',
      'PRAGMA foreign_keys = OFF',
      `INSERT INTO ApiToken (userId, name, tokenHash, lastFour, scope, expiresAt)
       VALUES (91001, 'Private name', 'unused', '0000', 'READ_ONLY', 0)`,
    ]);

    const res = await importBackup(backup);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: en.errors.backupForeignKeyViolations.replace('{{foreignKeyViolations}}', '1'),
      details: { foreignKeyViolations: 1 },
    });
  });

  it('skips both enumerations when the migrations folder is missing', async () => {
    await recordMigration(latestAppMigration()!);
    const backup = await exportBackup();
    const exists = fs.existsSync;
    const checks = vi
      .spyOn(fs, 'existsSync')
      .mockImplementation((file) => (file === migrationsDir ? false : exists(file)));
    const { expectReads, error } = traceMigrationReads();

    const res = await importBackup(backup);
    await backfillImageVariants(prisma);

    expect(checks.mock.calls.filter(([file]) => file === migrationsDir)).toHaveLength(2);
    expectReads();
    expect(error).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: en.backup.restored,
      skippedFiles: 0,
      restartRecommended: false,
    });
  });

  it('keeps the existing invalid backup response for a different migration read error', async () => {
    const backup = await exportBackup();
    const failure = Object.assign(new Error('Read failed'), { code: 'EIO' });
    const { expectReads, error } = traceMigrationReads(failure);

    const res = await importBackup(backup);

    expectReads('before staging');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: en.errors.invalidBackup });
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ['en', en],
    ['fr', fr],
  ] as const)(
    'reports denied migration access before replacement and accepts a manual retry (%s)',
    async (language, messages) => {
      await recordMigration(latestAppMigration()!);
      const { backup, saved, session, apiToken, expectLive } = await exportThenReplaceCocktail();
      await expectLive();
      await request.get('/api/units').set(apiToken).expect(200);
      const failure = Object.assign(new Error('Access denied to /private/migrations'), {
        code: 'EACCES',
        path: '/private/migrations',
      });
      const { expectReads, error } = traceMigrationReads(failure);
      const expectArchiveRemoved = trackReceivedArchive();
      const open = vi.spyOn(fs, 'openSync');
      const mkdir = vi.spyOn(fs, 'mkdirSync');
      const disconnect = vi.spyOn(prisma, '$disconnect');
      const log = vi.spyOn(console, 'log');
      const refused = await importBackup(backup, language);

      expectReads('before staging');
      expect.soft(refused.status).toBe(500);
      expect.soft(refused.body).toEqual({ error: messages.errors.serverError });
      expect(error).toHaveBeenCalledExactlyOnceWith(
        new Error(
          'Restore validation failed before replacement: access denied listing migrations (EACCES)',
        ),
      );
      expect(error.mock.calls[0][0]).not.toHaveProperty('cause');
      expect(error.mock.calls[0][0]).not.toHaveProperty('path');
      expect(log).not.toHaveBeenCalled();
      expect(mkdir.mock.calls.map(([dir]) => String(dir))).not.toContainEqual(
        expect.stringContaining(UPLOADS_STAGING_PREFIX),
      );
      expect(disconnect).not.toHaveBeenCalled();
      expectArchiveRemoved();
      expect(open).toHaveBeenCalledWith(expect.stringContaining(`${dbPath}.restore-`), 'r');
      await expectLive();
      await request.get('/api/units').set(apiToken).expect(200);

      // The same bytes now reach both lookups and replace the live data.
      const restored = await importBackup(backup, language);
      await backfillImageVariants(prisma);
      expectReads('before staging', 'before staging', 'after staging');
      expect(error).toHaveBeenCalledTimes(1);
      expect(restored.status).toBe(200);
      expect(restored.body).toEqual({
        message: messages.backup.restored,
        skippedFiles: 0,
        restartRecommended: false,
      });
      expect(await cocktailNames()).toEqual(['Saved']);
      expect(fs.readFileSync(uploadedFile('saved.jpg'))).toEqual(saved);
      expect(fs.existsSync(uploadedFile('live.jpg'))).toBe(false);
      await request.get('/api/auth/me').set(session).expect(401);
      await request.get('/api/units').set(apiToken).expect(401);
      expect(restoreLeftovers()).toEqual([]);
    },
  );

  it('should answer 400 for a backup made by a newer version of the application', async () => {
    await recordMigration('99999999999999_future');
    const backup = await exportBackup();
    await prisma.$executeRawUnsafe('DROP TABLE _prisma_migrations');
    await seedCocktail({ name: 'Mojito' });
    const { expectReads, error } = traceMigrationReads();

    const res = await importBackup(backup);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: en.errors.backupSchemaTooNew });
    expectReads('before staging');
    expect(error).not.toHaveBeenCalled();
    expect(await cocktailNames()).toEqual(['Mojito']);
  });
});
