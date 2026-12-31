import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '../generated/prisma/client';
import { BadRequestError, ConflictError } from '../errors';

/**
 * The opaque version of a row and of what hangs from it: the composition of a menu (task C-76),
 * a recipe (task C-102).
 *
 * The version is random rather than a counter: a restored backup or a client that guesses the
 * next number can never land on a version whose content it did not read.
 */
export type VersionDb = Prisma.TransactionClient | PrismaClient;

/** A client whose own version is `previousVersion` missed no change, and goes on with `version`. */
export interface VersionChange {
  previousVersion: string;
  version: string;
}

interface VersionedRow {
  table: 'Menu' | 'Cocktail';
  column: string;
  /** Reads the current version. An unknown row must end in a 404. */
  read: (db: VersionDb, id: number) => Promise<string>;
  /** The translated message of each refusal, and the reason a client can read. */
  missing: { message: string; reason: string };
  stale: { message: string; reason: string };
}

export function rowVersion({ table, column, read, missing, stale }: VersionedRow) {
  const row = Prisma.raw(`"${table}"`);
  const field = Prisma.raw(`"${column}"`);

  /**
   * Raw SQL, as Prisma would also move `updatedAt`: the public list of menus is sorted on it, and
   * a change of stock, of a section or of a recipe line never moved it.
   */
  function write(db: VersionDb, id: number, version: string, expected?: string) {
    return expected === undefined
      ? db.$executeRaw`UPDATE ${row} SET ${field} = ${version} WHERE "id" = ${id}`
      : db.$executeRaw`UPDATE ${row} SET ${field} = ${version} WHERE "id" = ${id} AND ${field} = ${expected}`;
  }

  const missingVersion = () => new BadRequestError(missing.message, { reason: missing.reason });

  /**
   * Checks the version the client read and replaces it, in one statement: of two requests based
   * on the same version, only one goes on. Call it before the other checks and writes of the
   * transaction, so a request outdated by another change is refused for that reason, and so that
   * a later refusal also gives the version back.
   *
   * The refusal does not carry the current version: a client could send its outdated data again
   * with it, without reading what it would overwrite.
   */
  async function claim(
    tx: Prisma.TransactionClient,
    id: number,
    expected: string | undefined,
  ): Promise<VersionChange> {
    if (expected === undefined) throw missingVersion();
    const version = randomUUID();
    if ((await write(tx, id, version, expected)) === 0) {
      await read(tx, id);
      throw new ConflictError(stale.message, { reason: stale.reason });
    }
    return { previousVersion: expected, version };
  }

  /** Gives the row a new version after a change of its content, in the same transaction. */
  async function record(db: VersionDb, id: number): Promise<VersionChange> {
    const previousVersion = await read(db, id);
    const version = randomUUID();
    await write(db, id, version);
    return { previousVersion, version };
  }

  return { claim, record, missingVersion };
}

/** Whether writing these fields changes the row. Prisma leaves an undefined one untouched. */
export function changesRow<Row extends object>(row: Row, fields: Partial<Row>): boolean {
  return (Object.keys(fields) as (keyof Row)[]).some(
    (field) => fields[field] !== undefined && fields[field] !== row[field],
  );
}
