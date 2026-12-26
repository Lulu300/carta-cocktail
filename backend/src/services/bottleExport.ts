import { prisma } from '../lib/prisma';
import { BadRequestError, ConflictError } from '../errors';

/**
 * Most bottles one export can select. With ids of up to 16 digits, such a request stays under the
 * 1 MB `app.ts` lets through: a selection too large meets this limit, and its clear message, first.
 */
export const MAX_EXPORT_SELECTION = 50_000;

/** Most deleted bottles a refusal names: it counts them all, but stays short. */
const MAX_LISTED_IDS = 100;

/**
 * The bottles of `ids` with their category, in that order. All of them or none: a file missing
 * the bottles deleted since the admin's list was read would not hold the number it announced.
 */
export async function loadBottleSelection(ids: number[]) {
  if (ids.length > MAX_EXPORT_SELECTION) {
    throw new BadRequestError('errors.bottleSelectionTooLarge', { max: MAX_EXPORT_SELECTION });
  }
  const bottles = await prisma.bottle.findMany({
    where: { id: { in: ids } },
    include: { category: true },
  });
  const bottlesById = new Map(bottles.map((bottle) => [bottle.id, bottle]));
  const selection: typeof bottles = [];
  const missingIds: number[] = [];
  for (const id of ids) {
    const bottle = bottlesById.get(id);
    if (bottle) selection.push(bottle);
    else missingIds.push(id);
  }
  if (missingIds.length > 0) {
    throw new ConflictError('errors.bottleSelectionStale', {
      missingCount: missingIds.length,
      missingIds: missingIds.slice(0, MAX_LISTED_IDS),
    });
  }
  return selection;
}
