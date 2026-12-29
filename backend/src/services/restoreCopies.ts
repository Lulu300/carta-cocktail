import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PRISMA_DIR } from '../lib/databasePath';

export const SQLITE_SIDE_FILE_SUFFIXES = ['-wal', '-shm', '-journal'];
const KEEP = 10;
const COPY_NAME = /^pre-restore-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(\d{3})(?:-(\d{6}))?\.db$/;

/** `20261011-153700123`: sortable, and readable in the backups folder. */
export function fileTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:.Z]/g, '')
    .replace('T', '-');
}

function copySequence(name: string): number | undefined {
  const match = COPY_NAME.exec(name);
  if (!match) return;
  const [, year, month, day, hour, minute, second, ms, sequence] = match;
  if (year === '0000' || sequence === '000000') return;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}.${ms}Z`);
  // Date normalizes February 30 and 24:00. Neither can come from fileTimestamp.
  if (Number.isFinite(date.getTime()) && name.startsWith(`pre-restore-${fileTimestamp(date)}`))
    return Number(sequence ?? 0);
}

function hasJournal(file: string): boolean {
  return SQLITE_SIDE_FILE_SUFFIXES.some((suffix) =>
    fs.lstatSync(file + suffix, { throwIfNoEntry: false }),
  );
}

function publish(staged: string, dir: string, stamp: string): string {
  const prefix = `pre-restore-${stamp}`;
  // A previous rotation may already have removed the unsuffixed name.
  let next = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith(prefix)) continue;
    const sequence = copySequence(name);
    if (sequence !== undefined) next = Math.max(next, sequence + 1);
  }
  for (; next <= 999999; next++) {
    const suffix = next ? `-${String(next).padStart(6, '0')}` : '';
    const file = path.join(dir, `${prefix}${suffix}.db`);
    if (hasJournal(file)) continue;
    try {
      // Unlike rename, link publishes the complete inode only if the name is free.
      fs.linkSync(staged, file);
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('No free pre-restore copy name.');
}

export interface RestoreCopy {
  file: string;
  stat: fs.BigIntStats;
}

function stageCopy(dbPath: string, stamp: string): RestoreCopy {
  const dir = path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.lstatSync(dir).isDirectory()) throw new Error('Invalid pre-restore directory.');
  const staging = fs.mkdtempSync(path.join(dir, '.pre-restore-'));
  const staged = path.join(staging, 'copy');
  let file: string;
  try {
    fs.copyFileSync(dbPath, staged, fs.constants.COPYFILE_EXCL);
    if (standaloneFile(staged)?.size !== fs.statSync(dbPath, { bigint: true }).size)
      throw new Error('Incomplete pre-restore copy.');
    file = publish(staged, dir, stamp);
  } finally {
    fs.rmSync(staged, { force: true });
    fs.rmdirSync(staging);
  }
  const stat = standaloneFile(file);
  if (!stat) throw new Error('Invalid published pre-restore copy.');
  return { file, stat };
}

/** Called with the live database checkpointed and closed, before replacement. */
export function publishRestoreCopy(dbPath: string, stamp: string): RestoreCopy {
  try {
    return stageCopy(dbPath, stamp);
  } catch {
    // The HTTP error handler logs the exception. Keep private paths out of it.
    throw new Error('Pre-restore copy failed before replacement. Check the backups directory.');
  }
}

function standaloneFile(file: string): fs.BigIntStats | undefined {
  const stat = fs.lstatSync(file, { bigint: true });
  if (stat.isFile() && stat.nlink === 1n && stat.size > 0n && !hasJournal(file)) return stat;
}

function sameFile({ file, stat: expected }: RestoreCopy): boolean {
  const current = standaloneFile(file);
  return (
    current?.dev === expected.dev &&
    current.ino === expected.ino &&
    current.ctimeNs === expected.ctimeNs
  );
}

// Compare the columns and relationships shared by all supported schemas.
// Later migrations add fields and change deletion rules and column order.
function schemaParts(db: DatabaseSync): Set<string> {
  const columns = db.prepare(
    `SELECT name, type, "notnull", pk FROM temp.pragma_table_info(?, 'main')`,
  );
  const references = db.prepare(
    `SELECT "from", "table", "to" FROM temp.pragma_foreign_key_list(?, 'main')`,
  );
  const parts = new Set<string>();
  for (const { name, type } of db.prepare('PRAGMA main.table_list').all()) {
    if (type !== 'table' || typeof name !== 'string' || name.startsWith('sqlite_')) continue;
    for (const row of columns.all(name)) parts.add(JSON.stringify([name, row]));
    for (const row of references.all(name)) parts.add(JSON.stringify([name, row]));
  }
  return parts;
}

/** Only the bundled baseline runs here, once per rotation, in a separate empty database. */
function baselineParts(): string[] {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(fs.readFileSync(path.join(PRISMA_DIR, 'migrations/0_init/migration.sql'), 'utf8'));
    // A missing or truncated baseline must never relax the deletion criteria.
    const tables = db
      .prepare(
        "SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'",
      )
      .get();
    if (tables?.n !== 15) throw new Error('Incomplete restoration baseline.');
    return [...schemaParts(db)];
  } finally {
    db.close();
  }
}

function validDatabase(file: string, size: bigint, baseline: string[]): boolean {
  // On Node 26 a readOnly SQLite handle can report "ok" for a failed CHECK.
  // Use query_only on a private duplicate so SQLite can also create WAL files
  // without touching the original or replaying an unrelated journal.
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file);
    db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF');
    const pageSize = db.prepare('PRAGMA page_size').get()!.page_size;
    const pages = db.prepare('PRAGMA page_count').get()!.page_count;
    if (BigInt(Number(pageSize) * Number(pages)) !== size) return false;
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') return false;
    const parts = schemaParts(db);
    return (
      baseline.every((part) => parts.has(part)) && !db.prepare('PRAGMA foreign_key_check').get()
    );
  } catch {
    // SQLite errors may contain private data. An unreadable file never counts.
    return false;
  } finally {
    db?.close();
  }
}

async function inspect(file: string, baseline: string[]): Promise<RestoreCopy | undefined> {
  const stat = standaloneFile(file);
  if (!stat) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-restore-check-'));
  const duplicate = path.join(dir, 'copy.db');
  try {
    await fs.promises.copyFile(
      file,
      duplicate,
      fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
    );
    fs.chmodSync(duplicate, 0o600);
    if (validDatabase(duplicate, stat.size, baseline)) return { file, stat };
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

async function validCopies(dir: string): Promise<RestoreCopy[]> {
  const names = fs.readdirSync(dir).filter((name) => copySequence(name) !== undefined);
  if (names.length <= KEEP) return [];
  const baseline = baselineParts();
  // Strip .db so that the original precedes suffix -000001 in byte order.
  const stems = names
    .map((name) => name.slice(0, -3))
    .sort()
    .reverse();
  const valid: RestoreCopy[] = [];
  for (const stem of stems) {
    const copy = await inspect(path.join(dir, stem + '.db'), baseline);
    if (copy) valid.push(copy);
  }
  if (valid.length !== names.length)
    console.warn('Pre-restore retention skipped questionable copies.');
  return valid;
}

async function prune(current: RestoreCopy): Promise<void> {
  const dir = path.dirname(current.file);
  if (!fs.lstatSync(dir).isDirectory()) throw new Error('Invalid pre-restore directory.');
  const copies = await validCopies(dir);
  if (copies.length <= KEEP) return;
  // A clock reversal or an unexpected change to the rollback source warrants
  // keeping extra copies. Recheck identities before deleting anything.
  if (!copies.slice(0, KEEP).some(({ file }) => file === current.file) || !sameFile(current))
    throw new Error('Unexpected rollback copy.');
  if (!fs.lstatSync(dir).isDirectory() || !copies.every(sameFile))
    throw new Error('Pre-restore copies changed.');
  for (const copy of copies.slice(KEEP).reverse()) {
    if (!sameFile(copy)) throw new Error('Pre-restore copy changed.');
    fs.unlinkSync(copy.file);
  }
}

/** A committed restore cannot fail because of housekeeping. */
export async function retainRestoreCopies(current: RestoreCopy): Promise<void> {
  try {
    await prune(current);
  } catch {
    console.warn('Pre-restore retention failed. Check the backups directory.');
  }
}
