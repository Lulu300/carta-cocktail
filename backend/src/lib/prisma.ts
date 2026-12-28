import path from 'path';
import dotenv from 'dotenv';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { resolveDatabasePath } from './databasePath';
import { isSqliteBusy } from './databaseBusy';
import { withSerializedTransactions } from './serializedAdapter';

// Prisma 7 no longer reads .env: load backend/.env before DATABASE_URL is read
// below, whatever the import order of the entry point (server, seed, scripts).
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

/** Client options this module leaves to the caller: the adapter is always the SQLite one. */
export type SqliteClientOptions = Omit<Prisma.PrismaClientOptionsWithAdapter, 'adapter'>;

/**
 * Opens a PrismaClient on the SQLite file named by a `file:` URL (DATABASE_URL by
 * default). Every client of the application comes from here: the shared one
 * below, temporary database files and the restore's short-lived lock check.
 *
 * - The driver adapter opens a relative path from the working directory, so it
 *   gets the absolute path of resolveDatabasePath().
 * - Prisma 6 stored DateTime columns as Unix milliseconds; the adapter writes
 *   ISO strings by default. Keeping milliseconds keeps every row of a column in
 *   one format, so existing databases still sort and compare dates correctly.
 * - Startup, seed and staging keep better-sqlite3's 5 s busy timeout. Turn it
 *   off before listening, after restore and for the live database lock check:
 *   waiting here would block the event loop. URL parameters are ignored.
 * - Queries outside a transaction (including authentication) still queue behind
 *   an open transaction. Prisma gives an interactive transaction 2 s to start,
 *   then 5 s to run (30 s for bottle import). Both failures are P2028, HTTP 500.
 */
export function createPrismaClient<Options extends SqliteClientOptions = SqliteClientOptions>(
  databaseUrl: string = process.env.DATABASE_URL ?? '',
  options?: Options,
) {
  const adapter = withSerializedTransactions(
    new PrismaBetterSqlite3(
      { url: resolveDatabasePath(databaseUrl) },
      { timestampFormat: 'unixepoch-ms' },
    ),
  );
  type ClientOptions = Options & { adapter: PrismaBetterSqlite3 };
  return new PrismaClient<ClientOptions>({
    ...options,
    adapter,
  } as Prisma.PrismaClientConstructorArgs<ClientOptions>);
}

/**
 * The shared PrismaClient of the server process. Every route, service and test
 * helper imports it: one SQLite connection instead of one per module, which
 * limits "database is locked" errors and lets the server disconnect everything
 * on shutdown.
 *
 * Keep all client configuration in this file (Prisma upgrades only touch it).
 */
export const prisma = createPrismaClient();

/** Disable waiting on this connection only, including after a restore or rollback. */
export async function serveWithoutLockWait(client: PrismaClient = prisma): Promise<void> {
  await client.$queryRaw`PRAGMA busy_timeout = 0`;
}

/**
 * Sets the SQLite journal mode and returns the mode SQLite reports.
 *
 * WAL lets readers work while a write is in progress. The mode is stored in
 * the database file, so running the pragma on one pooled connection is enough.
 * WAL does not work on network file systems (SMB, NFS): SQLITE_WAL=false
 * switches the file back to the default rollback journal.
 */
export async function configureSqlite(
  client: PrismaClient = prisma,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const requestedMode = env.SQLITE_WAL === 'false' ? 'delete' : 'wal';
  // The pragma returns a row, so it needs $queryRaw rather than $executeRaw
  const rows = await client.$queryRawUnsafe<{ journal_mode: string }[]>(
    `PRAGMA journal_mode = ${requestedMode};`,
  );
  const actualMode = rows[0].journal_mode;
  // SQLite keeps the old mode without an error when it cannot switch
  // (file system without WAL support, another connection still open)
  if (actualMode !== requestedMode) {
    console.warn(
      `SQLite journal mode is ${actualMode}, not ${requestedMode} as requested (SQLITE_WAL)`,
    );
  }
  return actualMode;
}

/**
 * Copies every change still in the -wal file into the database file and
 * empties the WAL, so the .db file alone holds all the data. No effect on a
 * database in rollback journal mode.
 *
 * The restore still needs exclusive access: another process could reopen
 * the file and write a new journal after this checkpoint.
 */
export async function checkpointWal(client: PrismaClient = prisma): Promise<void> {
  const rows = await client.$queryRawUnsafe<{ busy: number | bigint }[]>(
    'PRAGMA wal_checkpoint(TRUNCATE);',
  );
  // busy = 1: a reader or writer blocked the checkpoint, so the .db file is incomplete
  if (Number(rows[0].busy) !== 0) {
    throw new Error('SQLite WAL checkpoint could not complete: the database is busy');
  }
}

// Only a busy BEGIN confirms a conflict. Let setup and cleanup failures propagate.
async function tryReserveWrite(probe: PrismaClient): Promise<boolean> {
  try {
    await probe.$executeRaw`BEGIN IMMEDIATE`;
    return true;
  } catch (error) {
    if (isSqliteBusy(error)) return false;
    throw error;
  }
}

/**
 * Takes ownership of a throwaway connection to the live DELETE database.
 * Closing it also releases the reservation if the explicit rollback fails.
 */
export async function checkRestoreWriter(probe: PrismaClient): Promise<void> {
  try {
    await serveWithoutLockWait(probe);
    if (!(await tryReserveWrite(probe))) {
      throw new Error(
        'SQLite restore refused before replacement: the DELETE journal database is busy',
      );
    }
    await probe.$executeRaw`ROLLBACK`;
  } finally {
    await probe.$disconnect();
  }
}
