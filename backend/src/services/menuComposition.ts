import type { z } from 'zod';
import type { Menu, Prisma } from '../generated/prisma/client';
import { BadRequestError } from '../errors';
import type { MenuUpdate } from '../validation/menus';
import { claimComposition, type CompositionChange } from './compositionVersion';
import { assertBottlesAllowed, assertCocktailsAllowed } from './menuSyncService';
import { type PositionedModel, reorder } from './positions';

/**
 * The writes of a whole list of a menu (task C-76): the replacement of its cocktails or of its
 * bottles, and the two complete sorts. Each one claims the version its client read.
 *
 * Callers run them in a transaction and pass its client: all or nothing.
 */
type Tx = Prisma.TransactionClient;

type MenuItems = Pick<z.output<typeof MenuUpdate>, 'cocktails' | 'bottles'>;

/**
 * Order of the sections and of the items of a menu, for every read of it. Two of them can share
 * a position (the API accepts any): the oldest comes first, for the admin and guests alike.
 */
export const MENU_ORDER = [
  { position: 'asc' },
  { id: 'asc' },
] satisfies Prisma.MenuSectionOrderByWithRelationInput[] &
  Prisma.MenuCocktailOrderByWithRelationInput[] &
  Prisma.MenuBottleOrderByWithRelationInput[];

/** Whether the request replaces a list, an empty one included: it then needs the version. */
function replacesComposition({ cocktails, bottles }: MenuItems): boolean {
  return cocktails !== undefined || bottles !== undefined;
}

async function assertSectionsBelongToMenu(
  tx: Tx,
  menuId: number,
  { cocktails = [], bottles = [] }: MenuItems,
): Promise<void> {
  const sectionIds = [...cocktails, ...bottles]
    .map((item) => item.menuSectionId)
    .filter((id): id is number => id != null);
  const uniqueIds = [...new Set(sectionIds)];
  if (uniqueIds.length === 0) return;

  const owned = await tx.menuSection.count({ where: { id: { in: uniqueIds }, menuId } });
  if (owned !== uniqueIds.length) throw new BadRequestError();
}

/** The columns shared by both lists. An item without a position takes its rank in the list. */
function itemRow(
  menuId: number,
  item: { menuSectionId?: number | null; position?: number; isHidden?: boolean },
  index: number,
) {
  return {
    menuId,
    menuSectionId: item.menuSectionId ?? null,
    position: item.position ?? index,
    isHidden: item.isHidden ?? false,
  };
}

/**
 * Replaces the lists given, `compositionVersion` being the version the client read. Without a
 * list there is nothing to replace, and no version is asked for.
 */
export async function replaceComposition(
  tx: Tx,
  menu: Pick<Menu, 'id' | 'type'>,
  items: MenuItems,
  compositionVersion: string | undefined,
): Promise<void> {
  if (!replacesComposition(items)) return;
  const { cocktails, bottles } = items;
  await claimComposition(tx, menu.id, compositionVersion);
  await assertSectionsBelongToMenu(tx, menu.id, items);

  if (cocktails) {
    assertCocktailsAllowed(menu, cocktails);
    await tx.menuCocktail.deleteMany({ where: { menuId: menu.id } });
    await tx.menuCocktail.createMany({
      data: cocktails.map((item, index) => ({
        ...itemRow(menu.id, item, index),
        cocktailId: item.cocktailId,
      })),
    });
  }
  if (bottles) {
    await assertBottlesAllowed(
      tx,
      menu,
      bottles.map((item) => item.bottleId),
    );
    await tx.menuBottle.deleteMany({ where: { menuId: menu.id } });
    await tx.menuBottle.createMany({
      data: bottles.map((item, index) => ({
        ...itemRow(menu.id, item, index),
        bottleId: item.bottleId,
      })),
    });
  }
}

/** Sorts every section or every bottle of the menu, `compositionVersion` being the version read. */
export async function reorderComposition(
  tx: Tx,
  model: PositionedModel,
  menuId: number,
  ids: number[],
  compositionVersion: string,
): Promise<CompositionChange> {
  const change = await claimComposition(tx, menuId, compositionVersion);
  await reorder(tx, model, menuId, ids);
  return change;
}
