import { createHash } from 'crypto';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { BadRequestError, ConflictError } from '../errors';

/**
 * Most bottles one export can select. With ids of up to 16 digits, such a request stays under the
 * 1 MB `app.ts` lets through: a selection too large meets this limit, and its clear message, first.
 */
export const MAX_EXPORT_SELECTION = 50_000;

/** Header of the whole list of bottles that carries its version (`stockVersion`). */
export const STOCK_VERSION_HEADER = 'X-Stock-Version';

/**
 * The bottles with their category, in the order of the list and of the export of the server. The
 * id sets the order of bottles of the same name: the version of the stock depends on it.
 */
export function listBottles(where?: Prisma.BottleWhereInput) {
  return prisma.bottle.findMany({
    where,
    include: { category: true },
    orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }, { id: 'asc' }],
  });
}

type ListedBottles = Awaited<ReturnType<typeof listBottles>>;

/**
 * Tells one state of the stock from another: a digest of every bottle and of its category, so
 * that no write has to keep it up to date. It covers the whole stock and not a selection: a
 * bottle that now belongs to the list of the admin is not in the selection they send.
 */
export function stockVersionOf(bottles: ListedBottles): string {
  return createHash('sha256').update(JSON.stringify(bottles)).digest('base64url');
}

/**
 * The bottles of `ids` with their category, in that order, if the stock is still the one of
 * `stockVersion`. Nothing otherwise: the file would not hold what the admin saw. The version
 * is checked on the very bottles returned: no change can slip in between.
 */
export async function loadBottleSelection(ids: number[], stockVersion: string) {
  if (ids.length > MAX_EXPORT_SELECTION) {
    throw new BadRequestError('errors.bottleSelectionTooLarge', { max: MAX_EXPORT_SELECTION });
  }
  const bottles = await listBottles();
  const bottlesById = new Map(bottles.map((bottle) => [bottle.id, bottle]));
  const selection = ids.flatMap((id) => bottlesById.get(id) ?? []);
  if (stockVersionOf(bottles) !== stockVersion || selection.length < ids.length) {
    throw new ConflictError('errors.bottleSelectionStale');
  }
  return selection;
}
