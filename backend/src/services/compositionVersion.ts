import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { RequestHandler } from 'express';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { BadRequestError, ConflictError } from '../errors';
import {
  COMPOSITION_REFUSALS,
  type CompositionChange as CompositionChangeSchema,
} from '../validation/menuComposition';

/**
 * The version of the composition of a menu (task C-76): its sections and its items, with their
 * order, section and visibility.
 *
 * - A request that replaces a whole list, or sorts one, claims the version its client read
 *   (`claimComposition`): it is refused when anything changed since.
 * - Every other write of a section or of an item records a change (`recordCompositionChange`),
 *   deletions that cascade to the menus included, in its own transaction.
 *
 * The version is random rather than a counter: a restored backup or a client that guesses the
 * next number can never land on a version whose composition it did not read.
 */
type Db = Prisma.TransactionClient | PrismaClient;

export type CompositionChange = z.output<typeof CompositionChangeSchema>;

/**
 * Raw SQL, as Prisma would also move `updatedAt`: the public list of menus is sorted on it, and
 * a change of stock or of a section never moved a menu there.
 */
function writeVersion(db: Db, menuId: number, version: string, expected?: string) {
  return expected === undefined
    ? db.$executeRaw`UPDATE "Menu" SET "compositionVersion" = ${version} WHERE "id" = ${menuId}`
    : db.$executeRaw`UPDATE "Menu" SET "compositionVersion" = ${version} WHERE "id" = ${menuId} AND "compositionVersion" = ${expected}`;
}

async function readVersion(db: Db, menuId: number): Promise<string> {
  // An unknown menu ends in a 404 (Prisma P2025)
  const menu = await db.menu.findUniqueOrThrow({
    where: { id: menuId },
    select: { compositionVersion: true },
  });
  return menu.compositionVersion;
}

function missingVersion(): BadRequestError {
  return new BadRequestError('errors.compositionVersionMissing', {
    reason: COMPOSITION_REFUSALS.missing,
  });
}

/**
 * Checks the version the client read and replaces it, in one statement: of two requests based
 * on the same version, only one goes on. Call it first in the transaction of the write, so a
 * list outdated by another change is refused for that reason, and so that a later refusal also
 * gives the version back.
 *
 * The refusal does not carry the current version: a client could send its outdated list again
 * with it, without reading what it would overwrite.
 */
export async function claimComposition(
  tx: Prisma.TransactionClient,
  menuId: number,
  expected: string | undefined,
): Promise<CompositionChange> {
  if (expected === undefined) throw missingVersion();
  const version = randomUUID();
  if ((await writeVersion(tx, menuId, version, expected)) === 0) {
    await readVersion(tx, menuId);
    throw new ConflictError('errors.compositionVersionStale', {
      reason: COMPOSITION_REFUSALS.stale,
    });
  }
  return { previousVersion: expected, version };
}

/** Gives the menu a new version after a write of its sections or items, in the same transaction. */
export async function recordCompositionChange(db: Db, menuId: number): Promise<CompositionChange> {
  const previousVersion = await readVersion(db, menuId);
  const version = randomUUID();
  await writeVersion(db, menuId, version);
  return { previousVersion, version };
}

/**
 * What a write of some sections or items answers. One that left the menu as it was keeps the
 * version: it must not refuse the list another tab is about to send.
 */
export async function compositionAfter(
  db: Db,
  menuId: number,
  isChanged: boolean,
): Promise<CompositionChange> {
  if (isChanged) return recordCompositionChange(db, menuId);
  const version = await readVersion(db, menuId);
  return { previousVersion: version, version };
}

/** Whether writing these fields changes the row. Prisma leaves an undefined one untouched. */
export function changesRow<Row extends object>(row: Row, fields: Partial<Row>): boolean {
  return (Object.keys(fields) as (keyof Row)[]).some(
    (field) => fields[field] !== undefined && fields[field] !== row[field],
  );
}

/**
 * Refuses a sort without a version before `validate()`, whose message would only say that the
 * data is invalid: a page opened before the upgrade shows this one to the admin.
 */
export const requireCompositionVersion: RequestHandler = (req, _res, next) => {
  const body: unknown = req.body;
  const version =
    typeof body === 'object' && body !== null && 'compositionVersion' in body
      ? body.compositionVersion
      : undefined;
  next(version == null ? missingVersion() : undefined);
};
