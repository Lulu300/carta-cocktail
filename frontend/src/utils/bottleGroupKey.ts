import type { Bottle } from '../types';

type GroupableBottle = Pick<Bottle, 'name' | 'capacityMl' | 'categoryId' | 'alcoholPercentage'>;

/**
 * Two bottles are the same product when they share name (whatever the case),
 * capacity, category and strength: only their stock level and location differ.
 */
export function bottleGroupKey(bottle: GroupableBottle): string {
  return `${bottle.name.toLowerCase()}|${bottle.capacityMl}|${bottle.categoryId}|${bottle.alcoholPercentage ?? ''}`;
}
