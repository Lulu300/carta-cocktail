import type { z } from 'zod';
import type { RequestHandler } from 'express';
import {
  COMPOSITION_REFUSALS,
  type CompositionChange as CompositionChangeSchema,
} from '../validation/menuComposition';
import { rowVersion, type VersionDb as Db } from './rowVersion';

export { changesRow } from './rowVersion';

/**
 * The version of the composition of a menu (task C-76): its sections and its items, with their
 * order, section and visibility.
 *
 * - A request that replaces a whole list, or sorts one, claims the version its client read
 *   (`claimComposition`): it is refused when anything changed since.
 * - Every other write of a section or of an item records a change (`recordCompositionChange`),
 *   deletions that cascade to the menus included, in its own transaction.
 */
export type CompositionChange = z.output<typeof CompositionChangeSchema>;

async function readVersion(db: Db, menuId: number): Promise<string> {
  // An unknown menu ends in a 404 (Prisma P2025)
  const menu = await db.menu.findUniqueOrThrow({
    where: { id: menuId },
    select: { compositionVersion: true },
  });
  return menu.compositionVersion;
}

const composition = rowVersion({
  table: 'Menu',
  column: 'compositionVersion',
  read: readVersion,
  missing: { message: 'errors.compositionVersionMissing', reason: COMPOSITION_REFUSALS.missing },
  stale: { message: 'errors.compositionVersionStale', reason: COMPOSITION_REFUSALS.stale },
});

/** Checks and replaces the version the client read. Call it first in the transaction. */
export const claimComposition = composition.claim;

/** Gives the menu a new version after a write of its sections or items, in the same transaction. */
export const recordCompositionChange = composition.record;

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
  next(version == null ? composition.missingVersion() : undefined);
};
