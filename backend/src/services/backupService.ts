import fs from 'fs';
import os from 'os';
import path from 'path';
import { once } from 'events';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { ZipArchive } from 'archiver';
import AdmZip from 'adm-zip';
import type { AppState, PrismaClient } from '../generated/prisma/client';
import { appVersion, config } from '../config';
import { PRISMA_DIR, resolveDatabasePath } from '../lib/databasePath';
import {
  checkpointWal,
  checkRestoreWriter,
  configureSqlite,
  createPrismaClient,
  prisma,
  serveWithoutLockWait,
} from '../lib/prisma';
import { BadRequestError, ConflictError } from '../errors';
import {
  beginSwitch,
  needsRecovery,
  requireRecovery,
  restoreInProgress,
  withRestore,
} from './maintenance';
import {
  assertNoPendingRestore,
  markRestorePending,
  RecoveryRequired,
} from '../bootstrap/restoreGuard';
import { sameCopy, verifiedBytes } from './restoreCopyFiles';
import {
  fileTimestamp,
  publishRestoreCopy,
  type RestoreCopy,
  retainRestoreCopies,
  SQLITE_SIDE_FILE_SUFFIXES,
} from './restoreCopies';
import { hasTokenVersionColumn, writeSessionFloor } from './sessionFloor';
import { hasApiTokenTable } from './apiTokenService';
import { countForeignKeyViolations } from './integrityService';
import {
  UPLOADS_STAGING_PREFIX,
  UPLOADS_ASIDE_PREFIX,
  isRestoreFolder,
  ambiguousReference,
  countMissingPhotos,
  referencedPhotos,
  photoReferences,
} from './photoInventory';
import { APP_STATE_ID } from './upgradeNoticeService';
import { BACKUP_LIMITS, BackupBudget } from '../validation/backup';
import { MAX_IMAGE_BYTES } from './cocktail/cocktailImage';
import {
  backfillImageVariants,
  canDecodeStoredPhoto,
  canMakeVariants,
  derivedVariantNames,
  partialName,
} from './cocktail/imageVariants';

/** Format of the backup archive, written to metadata.json. Every published version wrote 1. */
export const BACKUP_FORMAT_VERSION = 1;

/**
 * Largest backup archive the import accepts, this size included (multer's fileSize, see
 * backend/AGENTS.md). Keep in line with frontend/nginx.conf.template and
 * frontend/src/pages/admin/SettingsPage.tsx.
 */
export const MAX_BACKUP_UPLOAD_BYTES = BACKUP_LIMITS.zipBytes;

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1');
const REQUIRED_TABLES = ['User', 'Cocktail', 'Bottle', 'Menu'];
// The image types the cocktail upload accepts. Anything else in uploads/ would be
// served from the admin's origin (an .html or .js file), so it is never restored.
const RESTORABLE_UPLOAD_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const MIGRATIONS_DIR = path.join(PRISMA_DIR, 'migrations');

export interface BackupMetadata {
  version: number;
  createdAt: string;
  appVersion: string;
  schemaVersion: string | null;
}

export interface RestoreResult {
  /** Files of uploads/ that were not restored: not an image, or a name already restored. */
  skippedFiles: number;
  /**
   * The backup has an older schema: the database migrations run at startup
   * (C-01 entrypoint), which refuses schemas older than the `0_init` baseline.
   */
  restartRecommended: boolean;
}

async function listTables(client: PrismaClient): Promise<string[]> {
  const rows = await client.$queryRawUnsafe<{ name: string }[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  return rows.map((row) => row.name);
}

/**
 * Deletes every API token of a database (F-16): a backup never carries them, and a restore
 * revokes them all, like the sessions. secure_delete overwrites the deleted rows, so that
 * their hashes do not stay in the free pages of the file. A database made before the table
 * existed has nothing to delete.
 */
async function removeApiTokens(client: PrismaClient): Promise<void> {
  if (!(await hasApiTokenTable(client))) return;
  // The pragma returns a row, so it needs $queryRaw rather than $executeRaw
  await client.$queryRawUnsafe('PRAGMA secure_delete = ON');
  await client.$executeRawUnsafe('DELETE FROM "ApiToken"');
}

/** VACUUM INTO includes the WAL and reads one consistent transaction snapshot. */
async function createSnapshot(snapshotPath: string): Promise<Set<string>> {
  const quotedPath = snapshotPath.replace(/'/g, "''");
  await prisma.$executeRawUnsafe(`VACUUM INTO '${quotedPath}'`);
  const client = createPrismaClient(`file:${snapshotPath}`);
  try {
    await removeApiTokens(client);
    return new Set(await referencedPhotos(client));
  } finally {
    await client.$disconnect();
    removeSqliteSideFiles(snapshotPath);
  }
}

/**
 * Last Prisma migration applied to a database, or null when it has none
 * (database created before migrations, or by `prisma db push`).
 */
export async function readSchemaVersion(client: PrismaClient): Promise<string | null> {
  const tables = await listTables(client);
  if (!tables.includes('_prisma_migrations')) return null;
  const rows = await client.$queryRawUnsafe<{ migration_name: string }[]>(
    // Ties on finished_at (same second) fall back to the name order, which is the apply order
    'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC, migration_name DESC LIMIT 1',
  );
  return rows[0]?.migration_name ?? null;
}

class MigrationAccessDenied extends Error {}

/**
 * Newest migration shipped with this version of the application. Migration
 * folders are named `<timestamp>_<name>` (plus the `0_init` baseline), so the
 * alphabetical order is the order in which they apply.
 */
export function latestAppMigration(
  migrationsDir: string = MIGRATIONS_DIR,
  { validatingRestore = false } = {},
): string | null {
  if (!fs.existsSync(migrationsDir)) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(migrationsDir, { withFileTypes: true });
  } catch (error) {
    if (validatingRestore && (error as NodeJS.ErrnoException)?.code === 'EACCES') {
      // The filesystem error can contain a private path. Log only the operation and cause.
      throw new MigrationAccessDenied(
        'Restore validation failed before replacement: access denied listing migrations (EACCES)',
      );
    }
    throw error;
  }
  const migrations = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return migrations[migrations.length - 1] ?? null;
}

export async function buildMetadata(client: PrismaClient = prisma): Promise<BackupMetadata> {
  return {
    version: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    appVersion: appVersion(),
    schemaVersion: await readSchemaVersion(client),
  };
}

function openArchive(zipPath: string): AdmZip {
  // A server-side read failure says nothing about the validity of the archive.
  const bytes = fs.readFileSync(zipPath);
  try {
    const zip = new AdmZip(bytes);
    // The entry table is read on first use: a repeated name or a broken header only throws there
    zip.getEntries();
    return zip;
  } catch {
    throw new BadRequestError('errors.invalidBackup');
  }
}

/** Inflates an entry: corrupt data (bad CRC, invalid deflate stream) is a client error. */
function readEntry(entry: AdmZip.IZipEntry): Buffer {
  try {
    return entry.getData();
  } catch {
    throw new BadRequestError('errors.invalidBackup');
  }
}

function parseMetadata(zip: AdmZip): unknown {
  const entry = zip.getEntry('metadata.json');
  if (!entry) throw new BadRequestError('errors.invalidBackup');
  try {
    return JSON.parse(readEntry(entry).toString('utf8'));
  } catch {
    throw new BadRequestError('errors.invalidBackup');
  }
}

/** Rejects archives that are not a Carta Cocktail backup, or too big to extract safely. */
function checkArchive(zip: AdmZip, budget: BackupBudget): AdmZip.IZipEntry {
  for (const entry of zip.getEntries()) budget.addEntry(entry.header.size);
  const metadata = parseMetadata(zip);
  const version = (metadata as { version?: unknown } | null)?.version;
  if (version !== BACKUP_FORMAT_VERSION) throw new BadRequestError('errors.invalidBackup');

  const databaseEntry = zip.getEntry('database.db');
  if (!databaseEntry) throw new BadRequestError('errors.invalidBackup');
  return databaseEntry;
}

function hasSqliteHeader(filePath: string): boolean {
  const header = Buffer.alloc(SQLITE_HEADER.length);
  const fd = fs.openSync(filePath, 'r');
  try {
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    return bytesRead === header.length && header.equals(SQLITE_HEADER);
  } finally {
    fs.closeSync(fd);
  }
}

function removeSqliteSideFiles(dbPath: string): void {
  for (const suffix of SQLITE_SIDE_FILE_SUFFIXES) {
    fs.rmSync(dbPath + suffix, { force: true });
  }
}

/** Older backups need only the constraints declared in their own schema. */
async function requireValidForeignKeys(client: PrismaClient): Promise<void> {
  const foreignKeyViolations = await countForeignKeyViolations(client);
  if (foreignKeyViolations) {
    throw new BadRequestError('errors.backupForeignKeyViolations', { foreignKeyViolations });
  }
}

/**
 * Checks that the extracted file is a sound Carta Cocktail database this version
 * can run. Read the photo references here while this database is open.
 */
async function validateDatabase(dbPath: string) {
  if (!hasSqliteHeader(dbPath)) throw new BadRequestError('errors.invalidBackup');

  const client = createPrismaClient(`file:${dbPath}`);
  try {
    const [integrity] =
      await client.$queryRawUnsafe<{ integrity_check: string }[]>('PRAGMA integrity_check;');
    if (integrity?.integrity_check !== 'ok') throw new BadRequestError('errors.invalidBackup');

    const tables = await listTables(client);
    if (!REQUIRED_TABLES.every((table) => tables.includes(table))) {
      throw new BadRequestError('errors.invalidBackup');
    }

    const schemaVersion = await readSchemaVersion(client);
    const appSchemaVersion = latestAppMigration(MIGRATIONS_DIR, { validatingRestore: true });
    if (schemaVersion && appSchemaVersion && schemaVersion > appSchemaVersion) {
      throw new BadRequestError('errors.backupSchemaTooNew');
    }
    await requireValidForeignKeys(client);
    return { schemaVersion, originals: new Set(await referencedPhotos(client)) };
  } catch (err) {
    // A file with a valid header can still be unreadable (truncated, encrypted)
    if (err instanceof BadRequestError || err instanceof MigrationAccessDenied) throw err;
    throw new BadRequestError('errors.invalidBackup');
  } finally {
    await client.$disconnect();
    removeSqliteSideFiles(dbPath);
  }
}

/** Highest token version of the live database: every token it issued carries this version or a lower one. */
async function highestLiveTokenVersion(): Promise<number> {
  const { _max } = await prisma.user.aggregate({ _max: { tokenVersion: true } });
  return _max.tokenVersion ?? 0;
}

/** What the restored database takes from the live one, read right before the switch. */
interface LiveState {
  tokenVersion: number;
  appState: AppState | null;
}

async function readLiveState(): Promise<LiveState> {
  return {
    tokenVersion: await highestLiveTokenVersion(),
    appState: await prisma.appState.findUnique({ where: { id: APP_STATE_ID } }),
  };
}

/**
 * Raises the token version of every user of the restored database above both
 * its own and the live one, so that no token issued before the restore is
 * accepted after it. Otherwise the backup would bring back an older version and
 * revive the tokens revoked since (password change, "log out everywhere").
 *
 * Returns false for a backup made before the tokenVersion column existed: its
 * migration adds the column at the next start, and the session floor raises it then.
 */
async function raiseRestoredTokenVersion(
  client: PrismaClient,
  liveTokenVersion: number,
): Promise<boolean> {
  if (!(await hasTokenVersionColumn(client))) return false;
  await client.$executeRaw`UPDATE "User" SET "tokenVersion" = MAX("tokenVersion", ${liveTokenVersion}) + 1`;
  return true;
}

/**
 * Puts the live AppState row in the restored database. It describes the
 * running instance, not its content: the version of the backup would show a
 * false upgrade notice, or a downgrade warning, at the next start. A backup
 * made before the table existed gets it, empty, from its migration at the next
 * start, which then records the running version without a notice.
 */
async function keepLiveAppState(
  client: PrismaClient,
  liveAppState: AppState | null,
): Promise<void> {
  if (!(await listTables(client)).includes('AppState')) return;
  await client.$transaction([
    client.appState.deleteMany(),
    ...(liveAppState ? [client.appState.create({ data: liveAppState })] : []),
  ]);
}

/**
 * Turns Code Mode of the MCP server off in the restored database, whatever the backup held: a
 * setting that lets API tokens run code on the server never comes back silently from another
 * instance or another time, as the API tokens do not. A backup made before the column existed
 * gets it, off, from its migration at the next start.
 */
async function turnCodeModeOff(client: PrismaClient): Promise<void> {
  const columns = await client.$queryRawUnsafe<{ name: string }[]>(
    `SELECT name FROM pragma_table_info('SiteSettings') WHERE name = 'codeModeEnabled'`,
  );
  if (columns.length === 0) return;
  await client.$executeRawUnsafe('UPDATE "SiteSettings" SET "codeModeEnabled" = false');
}

/** Returns false when the token version is left to the session floor (see raiseRestoredTokenVersion). */
async function prepareRestoredDatabase(restoredDbPath: string, live: LiveState): Promise<boolean> {
  const client = createPrismaClient(`file:${restoredDbPath}`);
  try {
    await keepLiveAppState(client, live.appState);
    // A backup exported by Carta has none, but a database file copied by hand may
    await removeApiTokens(client);
    await turnCodeModeOff(client);
    const hasVersion = await raiseRestoredTokenVersion(client, live.tokenVersion);
    await checkpointWal(client);
    return hasVersion;
  } finally {
    await client.$disconnect();
  }
}

function isRestorablePhoto(name: string): boolean {
  // Archiver normalises backslashes to ZIP path separators.
  return !name.includes('\\') && RESTORABLE_UPLOAD_EXTENSIONS.has(path.extname(name).toLowerCase());
}

/** Match names only. A path from an uploaded database must never reach the file system. */
function requireOriginals(originals: ReadonlySet<string>, available: ReadonlySet<string>): void {
  const missingPhotos = countMissingPhotos(originals, (name) => available.has(name));
  if (missingPhotos) throw new BadRequestError('errors.backupMissingPhotos', { missingPhotos });
}

/** An image of uploads/. A ZIP symlink holds its target path as text: it cannot be a photo. */
function isRestorableEntry(entry: AdmZip.IZipEntry): boolean {
  const isLink = ((entry.attr >>> 16) & fs.constants.S_IFMT) === fs.constants.S_IFLNK;
  return !isLink && isRestorablePhoto(path.basename(entry.entryName));
}

function isRootUpload(entry: AdmZip.IZipEntry): boolean {
  return entry.entryName === `uploads/${path.basename(entry.entryName)}`;
}

/** Names of the images the archive holds directly in uploads/. */
function rootPhotoNames(entries: AdmZip.IZipEntry[]): Set<string> {
  return new Set(
    entries
      .filter((entry) => isRootUpload(entry) && isRestorableEntry(entry))
      .map((entry) => path.basename(entry.entryName)),
  );
}

/**
 * Names that only their root entry may restore, so that no nested namesake is
 * flattened over them: every referenced photo, and each smaller copy of one that
 * the archive holds at the root.
 */
function rootOnlyNames(
  rootPhotos: ReadonlySet<string>,
  originals: ReadonlySet<string>,
): Set<string> {
  const copies = [...originals].flatMap(derivedVariantNames);
  return new Set([...originals, ...copies.filter((name) => rootPhotos.has(name))]);
}

/**
 * Copies an export may leave out (see photoReferences) that the archive does not
 * hold at the root, each with its only original.
 */
function missingCopies(
  rootPhotos: ReadonlySet<string>,
  originals: ReadonlySet<string>,
): Map<string, string> {
  const { exclusiveCopies } = photoReferences(originals);
  return new Map([...exclusiveCopies].filter(([copy]) => !rootPhotos.has(copy)));
}

/**
 * Looks a file name up among others with the comparison rules of the restore
 * volume (case, Unicode): the one it stands for, or undefined. The names come from
 * the root of the archive, or are copies missingCopies() found: both are bare names.
 */
function createNameLookup(stagingDir: string, names: readonly string[]) {
  // A restore folder name: no entry of the archive can write there. A failed
  // restore removes it with the staging folder.
  const prefix = path.join(stagingDir, `${UPLOADS_STAGING_PREFIX}names-`);
  const dir = names.length > 0 ? fs.mkdtempSync(prefix) : undefined;
  for (const name of names) fs.writeFileSync(path.join(dir!, name), name);
  return {
    find(name: string): string | undefined {
      const file = dir && path.join(dir, name);
      return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
    },
    remove(): void {
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Checks again what the export checked before it left the copies out: the
 * archive may have been edited since, or come from another version.
 */
async function canMakeCopies(photo: AdmZip.IZipEntry): Promise<boolean> {
  const content = readEntry(photo);
  return content.length <= MAX_IMAGE_BYTES && canDecodeStoredPhoto(content);
}

/** The copies left out that a nested entry stands for, and that their photo can still make. */
async function copiesToProtect(
  entries: AdmZip.IZipEntry[],
  missing: ReadonlyMap<string, string>,
  copies: ReturnType<typeof createNameLookup>,
): Promise<Set<string>> {
  const nested = entries.filter((entry) => !isRootUpload(entry) && isRestorableEntry(entry));
  const named = nested.flatMap((entry) => copies.find(path.basename(entry.entryName)) ?? []);
  const roots = new Map(entries.filter(isRootUpload).map((entry) => [entry.entryName, entry]));
  const able = new Set<string>();
  for (const photo of new Set(named.map((copy) => missing.get(copy)!))) {
    if (await canMakeCopies(roots.get(`uploads/${photo}`)!)) able.add(photo);
  }
  return new Set(named.filter((copy) => able.has(missing.get(copy)!)));
}

function pathConflict(): BadRequestError {
  return new BadRequestError('errors.backupPhotoPathConflict');
}

/**
 * Folders and file name of a nested entry below uploads/. A path that can mean
 * another place (empty or dot segment, backslash, NUL, a restore folder) is refused.
 */
function ownPathSegments(entry: AdmZip.IZipEntry): string[] {
  const segments = entry.entryName.slice('uploads/'.length).split('/');
  const isPlain = segments.every((segment) => !['', '.', '..'].includes(segment));
  // Archiver writes a backslash as a separator, and no file system takes NUL
  if (!isPlain || /[\\\0]/.test(entry.entryName) || isRestoreFolder(segments[0])) {
    throw pathConflict();
  }
  return segments;
}

// The volume cannot hold this path next to what is already there, or not at all.
// Any other code is a failure of the volume itself.
const UNUSABLE_PATH_CODES = ['EEXIST', 'ENAMETOOLONG', 'EINVAL', 'EILSEQ'];

function rethrowPathError(error: unknown): never {
  if (UNUSABLE_PATH_CODES.includes((error as NodeJS.ErrnoException).code!)) throw pathConflict();
  throw error;
}

function createOwnPath(create: () => void): void {
  try {
    create();
  } catch (error) {
    rethrowPathError(error);
  }
}

/**
 * Writes namesakes back to their own folders, or refuses the restore. Folders are
 * made one level at a time: one already there without having been made under this
 * exact name is a restored file, or another spelling of a folder on this volume.
 */
function writeToOwnFolders(
  namesakes: AdmZip.IZipEntry[],
  targetDir: string,
  archiveFiles: ReadonlySet<string>,
): void {
  const folders = new Set<string>();
  for (const entry of namesakes) {
    const segments = ownPathSegments(entry);
    let folder = '';
    for (const segment of segments.slice(0, -1)) {
      folder = folder ? `${folder}/${segment}` : segment;
      if (folders.has(folder)) continue;
      // The archive also holds a file or a link of that name: which one is the folder?
      if (archiveFiles.has(`uploads/${folder}`)) throw pathConflict();
      createOwnPath(() => fs.mkdirSync(path.join(targetDir, folder)));
      folders.add(folder);
    }
    const content = readEntry(entry);
    createOwnPath(() =>
      fs.writeFileSync(path.join(targetDir, ...segments), content, { flag: 'wx' }),
    );
  }
}

function isFolder(file: string): boolean {
  return fs.existsSync(file) && fs.statSync(file).isDirectory();
}

/** Each obstacle needs all missing copies up to it to be encodable. */
function* copyObstacles(dir: string, photo: string, rootAliases: ReadonlySet<string>) {
  const missing: string[] = [];
  let skippedFolder = false;
  for (const copy of derivedVariantNames(photo)) {
    const file = path.join(dir, copy);
    if (!fs.existsSync(file)) {
      missing.push(copy);
      if (isFolder(path.join(dir, partialName(copy)))) {
        yield { copies: missing, error: pathConflict() };
        // A missing copy that fails stops the backfill for this photo.
        return;
      }
    } else if (fs.statSync(file).isDirectory()) {
      yield { copies: [...missing, copy], error: pathConflict() };
      // The backfill skips an existing final path, even a folder. That can
      // make a later copy reachable despite an earlier encoding failure.
      skippedFolder = true;
    } else if (skippedFolder && rootAliases.has(copy)) {
      yield {
        copies: [...missing, copy],
        error: new BadRequestError('errors.backupPhotoNameCollision'),
      };
    }
  }
}

/**
 * Refuses a root file in the place of a copy that one of its photos can make again,
 * legacy, shared and large photos included: the backfill would take it for the copy.
 * The archive has no root entry named exactly like that copy: the volume finds this
 * file under another spelling. A photo, or the copy of one, keeps its own name, and a
 * nested file is flattened as before. Runs once every flat file is written.
 */
async function requireFreeCopyNames(
  dir: string,
  rootPhotos: ReadonlySet<string>,
  rootOnly: ReadonlySet<string>,
  originals: ReadonlySet<string>,
): Promise<Set<string>> {
  const aliases = new Set<string>();
  const isThere = (name: string) => fs.existsSync(path.join(dir, name));
  // Most archives stop here: no copy they lack has its place taken
  const photos = [...originals].filter((photo) =>
    derivedVariantNames(photo).some((copy) => !rootPhotos.has(copy) && isThere(copy)),
  );
  if (photos.length === 0) return aliases;
  const others = createNameLookup(
    dir,
    [...rootPhotos].filter((name) => !rootOnly.has(name)),
  );
  for (const photo of photos) {
    const missing: string[] = [];
    let content: Buffer | undefined;
    for (const copy of derivedVariantNames(photo)) {
      if (!isThere(copy)) {
        missing.push(copy);
        continue;
      }
      if (others.find(copy) === undefined) continue;
      aliases.add(copy);
      content ??= await fs.promises.readFile(path.join(dir, photo));
      // Test each alias as if only it were removed. The backfill skips earlier
      // occupied paths, even when it could never encode those copies itself.
      if (await canMakeVariants(photo, [...missing, copy], content)) {
        throw new BadRequestError('errors.backupPhotoNameCollision');
      }
    }
  }
  others.remove();
  return aliases;
}

/**
 * Puts the namesakes kept aside back in their folders once every flat file is
 * written, or refuses the restore.
 */
async function putNamesakesBack(
  kept: AdmZip.IZipEntry[],
  targetDir: string,
  entries: AdmZip.IZipEntry[],
  originals: ReadonlySet<string>,
  rootAliases: ReadonlySet<string>,
): Promise<void> {
  if (kept.length === 0) return;
  writeToOwnFolders(kept, targetDir, new Set(entries.map((entry) => entry.entryName)));
  for (const photo of originals) {
    let content: Buffer | undefined;
    for (const { copies, error } of copyObstacles(targetDir, photo, rootAliases)) {
      content ??= await fs.promises.readFile(path.join(targetDir, photo));
      if (await canMakeVariants(photo, copies, content)) throw error;
    }
  }
}

/**
 * uploads.ts interpolates the original into src and srcset and the two WebP
 * widths into srcset. public.ts encodes the whole JPEG preview name instead.
 */
function* ambiguousUploads(originals: ReadonlySet<string>) {
  for (const original of originals) {
    if (!ambiguousReference(original)) continue;
    const [large, small, preview] = derivedVariantNames(original);
    yield { candidates: [small, large, original], preview };
  }
}

/** For comparisons in memory only. Never pass these strings to the filesystem. */
function uploadPathname(url: string) {
  try {
    return decodeURIComponent(url.split(/[?#]/, 1)[0]);
  } catch {
    // A malformed escape cannot request a file through express.static.
    return undefined;
  }
}

/** src is the fallback even when a srcset width exists. Require its own
 * unambiguous archive entry before flattening or backfill can supply a namesake. */
function mainUploadName(original: string) {
  const name = uploadPathname(original.replace(/[\t\r\n]/g, ''));
  // Static serving ignores hidden files. Reject ambiguous path segments too.
  if (
    !name ||
    name.split('/').some((part) => !part || part.startsWith('.')) ||
    /[\\\0]/.test(name)
  ) {
    throw pathConflict();
  }
  return 'uploads/' + name;
}

// HTML accepts a nonnegative density or a positive width, optionally paired
// with a positive height in either order. A bare URL is also a candidate.
function plausibleDescriptors(values: string[]) {
  if (values.length === 0) return true;
  const width = /^0*[1-9]\d*w$/;
  if (values.length === 2) {
    return values.some((v) => width.test(v)) && values.some((v) => /^0*[1-9]\d*h$/.test(v));
  }
  if (values.length !== 1) return false;
  const [value] = values;
  const density = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?x$/;
  return width.test(value) || (density.test(value) && Number(value.slice(0, -1)) >= 0);
}

/** Check the upload URL at the start of each getUploadSrcSet interpolation.
 * Commas inside the URL belong to it. A trailing comma ends it without
 * descriptors. After whitespace, even a comma inside parentheses already
 * follows an invalid descriptor, so only the prefix needs checking. */
function srcsetUploadName(name: string) {
  const [url] = name.split(/[ \t\r\n\f]/, 1);
  if (url === name) return url; // Only the generated width follows.
  if (url.endsWith(',')) return url.replace(/,+$/, '');
  const [prefix] = name.slice(url.length).split(',', 1);
  const descriptors = prefix.match(/[^ \t\r\n\f]+/g) ?? [];
  if (plausibleDescriptors(descriptors)) return url;
}

function requestedUploadNames(originals: ReadonlySet<string>) {
  const photos = new Set([...originals].map(mainUploadName));
  const requested = new Set(photos);
  for (const { candidates } of ambiguousUploads(originals)) {
    // Protect existing srcset candidates without requiring a hypothetical
    // token (e.g. the first word of a filename with spaces) to exist.
    for (const name of candidates) {
      const url = srcsetUploadName(name);
      if (!url) continue;
      const decoded = uploadPathname(url);
      if (!decoded) continue;
      requested.add('uploads/' + decoded);
      requested.add('uploads/' + path.posix.normalize(decoded).replace(/^\//, ''));
    }
  }
  return { photos, requested };
}

/** Probe only fixed names, never a path from a decoded recipe URL. */
function volumeSpelling(dir: string) {
  const probe = createNameLookup(dir, ['A.jpg', 'é.jpg']);
  try {
    const foldsCase = probe.find('a.jpg') !== undefined;
    const foldsNormalization = probe.find('e\u0301.jpg') !== undefined;
    return (name: string) => {
      const normalized = foldsNormalization ? name.normalize('NFC') : name;
      return foldsCase ? normalized.replace(/[A-Z]/g, (c) => c.toLowerCase()) : normalized;
    };
  } finally {
    probe.remove();
  }
}

function foldedSpelling(name: string) {
  return name.normalize('NFC').toLowerCase();
}

/** Require a root match for every missing main URL. A missing width candidate can
 * coexist with another spelling unless a nested entry could take its place.
 * Nested paths still require an exact match for every segment. */
function matchRequestedNames(
  entries: AdmZip.IZipEntry[],
  { requested, photos }: ReturnType<typeof requestedUploadNames>,
  dir: string,
) {
  const unresolved = new Set<string>();
  const names = new Set(entries.map((entry) => entry.entryName));
  const spellings = new Set([...names].map(foldedSpelling));
  const uncertain = [...requested].filter(
    (name) => !names.has(name) && (photos.has(name) || spellings.has(foldedSpelling(name))),
  );
  if (!uncertain.length) return unresolved;
  const key = volumeSpelling(dir);
  const roots = new Map<string, string | null>();
  for (const entry of entries.filter(isRootUpload)) {
    const spelling = key(entry.entryName);
    roots.set(spelling, roots.has(spelling) ? null : entry.entryName);
  }
  for (const name of uncertain) {
    const file = name.slice('uploads/'.length);
    if (file.includes('/')) throw pathConflict();
    const match = roots.get(key(name));
    // The literal name alone cannot guarantee access on the destination volume.
    if (match) {
      requested.add(match);
      if (photos.has(name)) photos.add(match);
    } else {
      if (match === null || photos.has(name)) throw pathConflict();
      unresolved.add(foldedSpelling(file));
    }
  }
  return unresolved;
}

/** Route only matching ZIP entries through the existing checked folder writer. */
function requestedNamesakes(
  entries: AdmZip.IZipEntry[],
  originals: ReadonlySet<string>,
  dir: string,
) {
  const nested = new Set<AdmZip.IZipEntry>();
  const roots = new Set<string>();
  const uploads = requestedUploadNames(originals);
  const unresolved = matchRequestedNames(entries, uploads, dir);
  const { requested } = uploads;
  // Determine root priority independently of the spelling of any nested file.
  for (const entry of entries) {
    if (!requested.has(entry.entryName)) continue;
    if (!isRestorableEntry(entry)) throw pathConflict();
    if (isRootUpload(entry)) roots.add(path.basename(entry.entryName));
    else nested.add(entry);
  }
  return { nested, roots, unresolved, photos: uploads.photos };
}

/**
 * Extracts the image files of uploads/ to a flat folder; returns how many were
 * skipped. Two entries with the same name in different sub-folders would
 * overwrite each other once flattened: one is kept, the others skipped. That is
 * the root entry for a protected name or requested alias, the first one for the others.
 * A nested photo requested by a recipe keeps its own path even when a root
 * namesake is present. When a copy is missing from the root and its
 * photo can make it again, the nested files this volume takes for that copy go
 * back to their own folders, so that none of them takes its place. The restore is
 * refused when one cannot, or when a root file in another spelling or a folder is
 * left where a copy goes.
 */
async function extractUploads(
  zip: AdmZip,
  targetDir: string,
  originals: ReadonlySet<string>,
): Promise<number> {
  const entries = zip
    .getEntries()
    .filter((entry) => !entry.isDirectory && entry.entryName.startsWith('uploads/'));
  const rootPhotos = rootPhotoNames(entries);
  // Before any work that grows with the references. From here on, each of these
  // names is one the archive holds at its root, never a path from the database.
  requireOriginals(originals, rootPhotos);
  const rootOnly = rootOnlyNames(rootPhotos, originals);
  const missing = missingCopies(rootPhotos, originals);
  // Only an archive with photos in sub-folders has names to look up
  const hasNested = entries.some((entry) => !isRootUpload(entry) && isRestorableEntry(entry));
  const copies = createNameLookup(targetDir, hasNested ? [...missing.keys()] : []);
  const regenerable = await copiesToProtect(entries, missing, copies);
  const requested = requestedNamesakes(entries, originals, targetDir);
  // Give requested roots priority without changing C-110's ownership check.
  const preferredRoots = new Set([...rootOnly, ...requested.roots]);
  const writtenNames = new Set<string>();
  const kept: AdmZip.IZipEntry[] = [];
  let skippedFiles = 0;

  // Only a flattened file or the first folder of a retained path reaches
  // the root. Ignored entries and unrelated destinations cannot shadow it.
  function checkNestedDestination(name: string) {
    if (requested.unresolved.size && requested.unresolved.has(foldedSpelling(name))) {
      throw pathConflict();
    }
  }

  function writeFlat(entry: AdmZip.IZipEntry): void {
    // basename: an entry named uploads/../../x cannot leave the target folder
    const fileName = path.basename(entry.entryName);
    if (!isRootUpload(entry)) checkNestedDestination(fileName);
    if (writtenNames.has(fileName)) {
      skippedFiles++;
      return;
    }
    const data = readEntry(entry);
    try {
      // Distinct names in the ZIP can refer to one file on this volume (case or Unicode).
      // Only an exclusive create tests the target file system's own comparison rules.
      fs.writeFileSync(path.join(targetDir, fileName), data, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST')
        throw new BadRequestError('errors.backupPhotoNameCollision');
      // Both the literal original and the file served at its URL are required.
      if (originals.has(fileName) || requested.photos.has(entry.entryName)) rethrowPathError(error);
      throw error;
    }
    writtenNames.add(fileName);
  }

  for (const entry of entries) {
    if (requested.nested.has(entry)) {
      kept.push(entry);
      continue;
    }
    const fileName = path.basename(entry.entryName);
    const shadowsRoot = preferredRoots.has(fileName) && !isRootUpload(entry);
    if (!isRestorableEntry(entry) || shadowsRoot) {
      skippedFiles++;
      continue;
    }
    const copy = isRootUpload(entry) ? undefined : copies.find(fileName);
    // Placed after every flat file, so that a folder never takes the name of one
    if (copy && regenerable.has(copy)) kept.push(entry);
    else writeFlat(entry);
  }
  // Keep the original collision diagnostic ahead of unrelated folder errors.
  const aliases = await requireFreeCopyNames(targetDir, rootPhotos, rootOnly, originals);
  kept.forEach((entry) => checkNestedDestination(entry.entryName.split('/', 2)[1]));
  await putNamesakesBack(kept, targetDir, entries, originals, aliases);
  copies.remove();
  return skippedFiles;
}

// Count actual bytes passing through the stream. Neither file stats nor a sum of
// the photo sizes accounts for compression, ZIP headers and the central directory.
function inspectChunks(inspect: (chunk: Buffer) => void): Transform {
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      try {
        inspect(chunk);
        callback(null, chunk);
      } catch (error) {
        callback(error as Error);
      }
    },
  });
}

/**
 * An ambiguous URL can serve a copy as a main photo even if its literal
 * filename is different. Only UUID copies (ASCII) can be omitted. Look for
 * possible names in src and srcset without resolving a URL or opening a path.
 */
function possibleCopyAliases(originals: ReadonlySet<string>) {
  const aliases = new Set<string>();
  for (const { candidates, preview } of ambiguousUploads(originals)) {
    // Retain the existing conservative export check for preview-like tokens.
    // They alone cannot establish that restore needs a decoded nested path.
    for (const name of [...candidates, preview]) {
      // URL parsing strips tabs and newlines, srcset can also split on them.
      for (const spelling of [name, name.replace(/[\t\r\n]/g, '')]) {
        for (const token of possibleRootNames(spelling)) aliases.add(token);
      }
    }
  }
  return aliases;
}

function possibleRootNames(spelling: string): string[] {
  // Only strip a query or fragment for a single URL. A srcset separator
  // could introduce another candidate, so keep scanning in that case.
  const single = !/[,\s]/u.test(spelling);
  const request = single ? spelling.split(/[?#]/, 1)[0] : spelling;
  const decoded = request.replace(/%([a-f\d]{2})/gi, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  // A nested path alone does not request the root copy. Exclude only clear
  // subpaths, leaving dot segments and empty parts alone.
  const parts = decoded.split('/');
  if (single && parts.length > 1 && parts.every((part) => part && part !== '.' && part !== '..')) {
    return [];
  }
  return decoded.toLowerCase().split(/[^a-z\d.-]+/);
}

async function writeEntries(
  archive: ZipArchive,
  snapshotPath: string,
  metadata: string,
  originals: ReadonlySet<string>,
  budget: BackupBudget,
  signal: AbortSignal,
): Promise<void> {
  const archived = new Set<string>();
  const { exclusiveCopies, sources } = photoReferences(originals);
  const aliases = possibleCopyAliases(originals);
  const decodable = new Set<string>();

  // Only capture the actual bytes sent to the archive, one source at a time.
  // Above the upload limit, keep the copies instead of buffering a large file.
  async function addFile(file: string, name: string, source?: string) {
    signal.throwIfAborted();
    budget.addEntry();
    const handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    if (signal.aborted) {
      await handle.close();
      signal.throwIfAborted();
    }
    const input = handle.createReadStream();
    let chunks: Buffer[] | undefined = source ? [] : undefined;
    let size = 0;
    const counted = inspectChunks((chunk) => {
      budget.addExtractedBytes(chunk.length);
      size += chunk.length;
      if (size > MAX_IMAGE_BYTES) chunks = undefined;
      chunks?.push(chunk);
    });
    const appended = once(archive, 'entry', { signal });
    archive.append(counted, { name });
    const reading = pipeline(input, counted, { signal });
    try {
      await Promise.all([reading, appended]);
    } catch (error) {
      input.destroy();
      await reading.catch(() => {});
      throw error;
    }
    if (source && chunks && (await canDecodeStoredPhoto(Buffer.concat(chunks)))) {
      decodable.add(source);
    }
  }

  const deferred = new Map<string, string>();
  async function addUpload(file: string, name: string, rootName?: string) {
    if (!rootName) return addFile(file, name);
    const original = exclusiveCopies.get(rootName);
    if (original && !aliases.has(rootName.toLowerCase())) {
      deferred.set(rootName, original);
      return;
    }
    await addFile(file, name, sources.has(rootName) ? rootName : undefined);
    if (isRestorablePhoto(rootName)) archived.add(rootName);
  }

  async function addLink(dir: string, file: string, name: string) {
    // Archive the link itself, never a file outside the uploads directory.
    const link = await fs.promises.readlink(file);
    const target = path.relative(dir, path.resolve(dir, link)) || '.';
    budget.addEntry(Buffer.byteLength(target));
    archive.symlink(name, target);
    await once(archive, 'entry', { signal });
  }

  async function addUploads(dir: string, prefix: string) {
    const root = dir === config.uploadDir;
    for await (const entry of await fs.promises.opendir(dir)) {
      signal.throwIfAborted();
      const file = path.join(dir, entry.name);
      const name = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (root && isRestoreFolder(entry.name)) continue;
        budget.addEntry();
        archive.append('', { name, type: 'directory' });
        await once(archive, 'entry', { signal });
        await addUploads(file, name);
      } else if (entry.isSymbolicLink()) {
        await addLink(dir, file, name);
      } else if (entry.isFile()) {
        await addUpload(file, name, root ? entry.name : undefined);
      } else {
        throw new ConflictError('errors.backupUnsupportedUpload');
      }
    }
  }

  budget.addEntry(Buffer.byteLength(metadata));
  archive.append(metadata, { name: 'metadata.json' });
  await once(archive, 'entry', { signal });
  await addFile(snapshotPath, 'database.db');
  try {
    if (fs.statSync(config.uploadDir, { throwIfNoEntry: false }))
      await addUploads(config.uploadDir, 'uploads');
    requireOriginals(originals, archived);
    // Without a decodable original, these could be the last usable photos.
    for (const [name, original] of deferred) {
      if (!decodable.has(original))
        await addFile(path.join(config.uploadDir, name), `uploads/${name}`);
    }
  } catch (error) {
    // A concurrent replacement can unlink an upload between opendir and open.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      throw new ConflictError('errors.backupUploadsChanged');
    throw error;
  }
}

/** Finish a bounded, private ZIP before sending any success headers. */
export async function withBackupArchive(
  signal: AbortSignal,
  send: (zipPath: string) => Promise<void>,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-snapshot-'));
  const snapshotPath = path.join(dir, 'database.db');
  const zipPath = path.join(dir, 'backup.zip');
  try {
    const metadata = JSON.stringify(await buildMetadata());
    signal.throwIfAborted();
    const originals = await createSnapshot(snapshotPath);
    signal.throwIfAborted();
    const archive = new ZipArchive({ zlib: { level: 6 } });
    const budget = new BackupBudget();
    const stop = new AbortController();
    const writing = AbortSignal.any([signal, stop.signal]);
    const output = pipeline(
      archive,
      inspectChunks((chunk) => budget.addZipBytes(chunk.length)),
      fs.createWriteStream(zipPath),
      { signal: writing },
    );
    const entries = writeEntries(archive, snapshotPath, metadata, originals, budget, writing);
    try {
      await Promise.all([entries.then(() => archive.finalize()), output]);
    } catch (error) {
      stop.abort();
      archive.abort();
      // Output cancellation does not stop a pending open or directory read.
      // Drain live reads, but never wait for an aborted ZIP to finalize.
      await Promise.allSettled([entries, output]);
      throw error;
    }
    fs.rmSync(snapshotPath);
    signal.throwIfAborted();
    await send(zipPath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Folders used to swap the content of the uploads folder. Both sit inside it:
 * the folder itself is a Docker mount point (EBUSY on rename), so its entries
 * are moved one by one, and a rename only stays cheap on the same volume.
 * The leading dot keeps them out of express.static (dotfiles are ignored).
 */
interface UploadsSwap {
  uploadDir: string;
  /** Restored files, extracted before the switch. */
  stagingDir: string;
  /** Previous entries, kept until the restore succeeds. */
  asideDir: string;
  moves: { source: string; target: string }[];
}

function present(file: string): boolean {
  return !!fs.lstatSync(file, { throwIfNoEntry: false });
}

function requirePosition(source: string, target: string): void {
  try {
    if (present(source) && !present(target)) return;
  } catch {
    // Treat a failed lookup like an unexpected position.
  }
  throw new RecoveryRequired();
}

/** Only a confirmed no-op may unwind the earlier moves. In particular a
 * rename can throw after consuming its source, before we record the move. */
function moveEntry(source: string, target: string): void {
  requirePosition(source, target);
  try {
    fs.renameSync(source, target);
  } catch {
    requirePosition(source, target);
    throw new Error('Restore move refused.');
  }
  requirePosition(target, source);
}

function swapUploads({ uploadDir, stagingDir, asideDir, moves }: UploadsSwap): void {
  const ownFolders = [path.basename(stagingDir), path.basename(asideDir)];
  function move(from: string, to: string, name: string) {
    const source = path.join(from, name);
    const target = path.join(to, name);
    moveEntry(source, target);
    moves.push({ source, target });
  }
  for (const name of fs.readdirSync(uploadDir)) {
    if (!ownFolders.includes(name)) move(uploadDir, asideDir, name);
  }
  for (const name of fs.readdirSync(stagingDir)) move(stagingDir, uploadDir, name);
}

type RestoreArtifact =
  | 'prepared database'
  | 'prepared database side file'
  | 'staged uploads'
  | 'previous uploads'
  | 'uploaded ZIP';

// Only for disposable artifacts after the outcome is known. Cleanup must
// neither hide the original error nor change a committed restore to a failure.
// Side files of the live database still require strict removal before a swap.
export function removeRestoreArtifact(target: string, kind: RestoreArtifact): void {
  if (kind === 'uploaded ZIP' && needsRecovery(target)) {
    try {
      fs.chmodSync(target, 0o600);
    } catch {
      console.warn('Restrict access to the temporary restore ZIP before recovery.');
    }
    return;
  }
  try {
    const recursive = kind === 'staged uploads' || kind === 'previous uploads';
    fs.rmSync(target, { recursive, force: true });
  } catch {
    console.warn(`Restore cleanup failed for the ${kind}.`);
  }
}

/** Reopens the shared client on the database file currently in place. */
async function reconnect(): Promise<void> {
  await prisma.$connect();
  await configureSqlite();
  await serveWithoutLockWait();
}

interface RestoreFiles {
  dbPath: string;
  restoredDbPath: string;
  stamp: string;
  uploadsSwap: UploadsSwap;
}

function verifyPreviousDatabase(copy: RestoreCopy, file: string): void {
  if (
    !copy.generation ||
    !sameCopy(copy) ||
    !verifiedBytes(copy, file) ||
    SQLITE_SIDE_FILE_SUFFIXES.some((suffix) => present(file + suffix))
  )
    throw new RecoveryRequired();
}

function replaceDatabase({ dbPath, restoredDbPath }: RestoreFiles, copy: RestoreCopy): void {
  try {
    fs.renameSync(restoredDbPath, dbPath);
  } catch {
    try {
      if (!present(restoredDbPath)) throw new RecoveryRequired();
      verifyPreviousDatabase(copy, copy.file);
      verifyPreviousDatabase(copy, dbPath);
    } catch {
      throw new RecoveryRequired();
    }
    throw new Error('Restore database replacement refused.');
  }
  requirePosition(dbPath, restoredDbPath);
}

async function rollback(
  { dbPath, restoredDbPath, uploadsSwap }: RestoreFiles,
  copy: RestoreCopy,
): Promise<void> {
  await prisma.$disconnect();
  verifyPreviousDatabase(copy, copy.file);
  // Undo incoming entries first, without deleting or overwriting anything.
  for (const { source, target } of uploadsSwap.moves.reverse()) moveEntry(target, source);
  // Keep the new database and its own journals together until the old
  // database is verified and open again. Never open the original copy.
  moveEntry(dbPath, restoredDbPath);
  for (const suffix of SQLITE_SIDE_FILE_SUFFIXES) {
    if (present(dbPath + suffix)) moveEntry(dbPath + suffix, restoredDbPath + suffix);
  }
  fs.copyFileSync(copy.file, dbPath, fs.constants.COPYFILE_EXCL);
  verifyPreviousDatabase(copy, dbPath);
}

async function closeAdmission(dbPath: string): Promise<void> {
  await beginSwitch();
  // Flush and close before copying: an old WAL must never reach the new file.
  await checkpointWal();
  // The checkpoint is a no-op in DELETE. Check the actual mode, which can
  // differ from SQLITE_WAL, before changing even the session floor.
  const [mode] = await prisma.$queryRaw<{ journal_mode: string }[]>`PRAGMA main.journal_mode`;
  if (mode.journal_mode === 'delete')
    await checkRestoreWriter(createPrismaClient(`file:${dbPath}`));
}

async function installDatabase(files: RestoreFiles, sessionFloor: number | null) {
  const { dbPath, stamp } = files;
  try {
    await prisma.$disconnect();
    // Keep the floor even after rollback: one extra sign-out is safer than
    // reviving sessions on a database without a token version column.
    if (sessionFloor !== null) writeSessionFloor(dbPath, sessionFloor);
  } catch {
    throw new Error('Restore refused before replacement. Check the connection and session floor.');
  }
  const copy = publishRestoreCopy(dbPath, stamp);
  try {
    removeSqliteSideFiles(dbPath);
  } catch {
    throw new Error('Restore refused before replacement. Check SQLite side files.');
  }
  replaceDatabase(files, copy);
  return copy;
}

// The HTTP handler logs the whole exception, including any nested cause.
// Keep known refusals but never pass on a raw move or reconnect failure.
function restoreDiagnostic(error: unknown, rolledBack = false): unknown {
  if (rolledBack) return new Error('Restore failed. Previous database and photos restored.');
  if (error instanceof Error && ('path' in error || 'dest' in error))
    return new Error('Restore preparation failed. Check storage permissions and free space.');
  return error;
}

/** No live data access is admitted from the checkpoint through recovery. */
async function installBackup(
  files: RestoreFiles,
  sessionFloor: number | null,
): Promise<RestoreCopy> {
  await closeAdmission(files.dbPath);
  const release = markRestorePending(files.dbPath);
  let installed: RestoreCopy | undefined;
  try {
    installed = await installDatabase(files, sessionFloor);
    swapUploads(files.uploadsSwap);
    await reconnect();
  } catch (error) {
    if (error instanceof RecoveryRequired) throw error;
    try {
      if (installed) await rollback(files, installed);
      await reconnect();
    } catch {
      throw new RecoveryRequired();
    }
    release();
    throw restoreDiagnostic(error, !!installed);
  }
  release();
  return installed;
}

/**
 * Restores a backup archive over the live database and uploads.
 *
 * Everything that can fail on bad input (archive, database checks, extraction)
 * happens before the live files are touched. The switch itself is short, keeps
 * a copy of the replaced database in `<database folder>/backups/`, and puts the
 * previous database and uploads back only if every move is accounted for.
 * Otherwise the pending marker requires offline recovery. The restored database comes
 * with a raised token version (at the next start for a backup made before
 * v1.11.0): every session, the restoring one included, ends. Every API token is
 * revoked too: the live ones go with the replaced database, and the restored one
 * keeps none. It keeps the live AppState row (version that ran last, upgrade notice).
 */
async function replaceLiveData(zipPath: string) {
  const budget = new BackupBudget();
  budget.addZipBytes(fs.statSync(zipPath).size);
  const zip = openArchive(zipPath);
  const databaseEntry = checkArchive(zip, budget);

  const dbPath = resolveDatabasePath();
  const stamp = fileTimestamp(new Date());
  const restoredDbPath = `${dbPath}.restore-${stamp}`;
  const uploadsSwap: UploadsSwap = {
    uploadDir: config.uploadDir,
    stagingDir: path.join(config.uploadDir, `${UPLOADS_STAGING_PREFIX}${stamp}`),
    asideDir: path.join(config.uploadDir, `${UPLOADS_ASIDE_PREFIX}${stamp}`),
    moves: [],
  };

  const cleanup: [string, RestoreArtifact][] = [];
  try {
    assertNoPendingRestore(dbPath);
    if (SQLITE_SIDE_FILE_SUFFIXES.some((suffix) => present(restoredDbPath + suffix)))
      throw new Error('Restore preparation path is occupied.');
    fs.writeFileSync(restoredDbPath, readEntry(databaseEntry), { flag: 'wx', mode: 0o600 });
    cleanup.push([restoredDbPath, 'prepared database']);
    for (const suffix of SQLITE_SIDE_FILE_SUFFIXES)
      cleanup.push([restoredDbPath + suffix, 'prepared database side file']);
    const { schemaVersion, originals } = await validateDatabase(restoredDbPath);

    fs.mkdirSync(config.uploadDir, { recursive: true });
    fs.mkdirSync(uploadsSwap.stagingDir, 0o700);
    cleanup.push([uploadsSwap.stagingDir, 'staged uploads']);
    const skippedFiles = await extractUploads(zip, uploadsSwap.stagingDir, originals);

    // Writes have drained. The live state is stable, so keep serving reads
    // while preparing sessions and instance settings in the staged database.
    const live = await readLiveState();
    const hasVersion = await prepareRestoredDatabase(restoredDbPath, live);
    const appSchemaVersion = latestAppMigration();
    fs.mkdirSync(uploadsSwap.asideDir, 0o700);
    cleanup.push([uploadsSwap.asideDir, 'previous uploads']);
    const copy = await installBackup(
      { dbPath, restoredDbPath, stamp, uploadsSwap },
      hasVersion ? null : live.tokenVersion,
    );
    const restartRecommended = appSchemaVersion !== null && schemaVersion !== appSchemaVersion;
    return { result: { skippedFiles, restartRecommended }, copy };
  } catch (error) {
    if (error instanceof RecoveryRequired) requireRecovery(zipPath);
    throw restoreDiagnostic(error);
  } finally {
    if (!needsRecovery(zipPath))
      for (const [file, kind] of cleanup) removeRestoreArtifact(file, kind);
  }
}

/**
 * Backup operations that must not overlap. Two restores at once replace the same
 * database file and move the same upload entries: one could roll back over the
 * other, which would still report success. An export next to a restore could send
 * the database of one state with the photos of the other. Exports only read, so
 * they may run together.
 * A single backend process serves the API, so state in memory is enough.
 * A restore that never settles (a hung Prisma call) keeps its flag until the
 * backend restarts: every later restore and export gets the 409 until then.
 */
let exportsInProgress = 0;

/**
 * Marks an export as running, or refuses it with a 409 while a restore runs.
 * Release the lock after preparation and download, even if the client leaves.
 */
export function beginExport(): () => void {
  if (restoreInProgress()) throw new ConflictError('errors.restoreInProgress');
  exportsInProgress++;
  let ended = false;
  return () => {
    // A second call must not count another export as ended: a restore could then start during it
    if (ended) return;
    ended = true;
    exportsInProgress--;
  };
}

/**
 * Restores a backup archive (see replaceLiveData), or refuses with a 409 while
 * another restore or an export is running, before touching any file.
 */
export async function restoreBackup(zipPath: string): Promise<RestoreResult> {
  if (exportsInProgress > 0) throw new ConflictError('errors.exportInProgress');
  const { result } = await withRestore(
    () => replaceLiveData(zipPath),
    ({ copy }) => retainRestoreCopies(copy),
  );
  // An older backup brings photos without their smaller copies. In the background:
  // the pages show the photo itself meanwhile. Never rejects.
  void backfillImageVariants(prisma);
  return result;
}
