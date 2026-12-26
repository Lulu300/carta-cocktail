import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth';
import { valid, validate } from '../validation/validate';
import { IdParams, idRequest, MenuIdParams } from '../validation/common';
import { CompositionMessageResponse } from '../validation/menuComposition';
import {
  MenuSection,
  MenuSectionCreate,
  MenuSectionReorder,
  MenuSectionUpdate,
  MenuSectionWrite,
} from '../validation/menuSections';
import {
  changesRow,
  compositionAfter,
  recordCompositionChange,
  requireCompositionVersion,
} from '../services/compositionVersion';
import { MENU_ORDER, reorderComposition } from '../services/menuComposition';
import { nextPosition } from '../services/positions';
import { apiDocs } from '../openapi/routeDoc';

const router = Router();
const doc = apiDocs('Menu sections');

const SECTION_NOT_FOUND = 'No section has this id.';

const menuSchemas = { params: MenuIdParams };

router.get(
  '/menu/:menuId/sections',
  doc({
    operationId: 'listMenuSections',
    summary: 'List the sections of a menu',
    description:
      'In their order. An unknown menu has none. To sort them, read the menu instead (`getMenu`): it also gives the version to send.',
    responses: { 200: z.array(MenuSection) },
  }),
  validate(menuSchemas),
  async (_req: AuthRequest, res: Response) => {
    const sections = await prisma.menuSection.findMany({
      where: { menuId: valid<typeof menuSchemas>(res).params.menuId },
      orderBy: MENU_ORDER,
    });
    res.json(sections);
  },
);

const createSchemas = { params: MenuIdParams, body: MenuSectionCreate };

router.post(
  '/menu/:menuId/sections',
  doc({
    operationId: 'createMenuSection',
    summary: 'Add a section at the end of a menu',
    responses: { 201: MenuSectionWrite },
    errors: { 400: 'Invalid request, or the menu does not exist.' },
  }),
  validate(createSchemas),
  async (_req: AuthRequest, res: Response) => {
    const {
      params: { menuId },
      body: { name },
    } = valid<typeof createSchemas>(res);

    // One transaction for the read and the insert, so a concurrent insert cannot take the same position
    const section = await prisma.$transaction(async (tx) => {
      const created = await tx.menuSection.create({
        data: { menuId, name, position: await nextPosition(tx, 'menuSection', menuId) },
      });
      return { ...created, composition: await recordCompositionChange(tx, menuId) };
    });

    res.status(201).json(section);
  },
);

const updateSchemas = { params: IdParams, body: MenuSectionUpdate };

router.put(
  '/sections/:id',
  doc({
    operationId: 'updateMenuSection',
    summary: 'Rename or move a section',
    description: 'Only the fields present in the body change.',
    responses: { 200: MenuSectionWrite },
    errors: { 404: SECTION_NOT_FOUND },
  }),
  validate(updateSchemas),
  async (_req: AuthRequest, res: Response) => {
    const {
      params: { id },
      body: { name, position },
    } = valid<typeof updateSchemas>(res);
    const section = await prisma.$transaction(async (tx) => {
      const before = await tx.menuSection.findUniqueOrThrow({ where: { id } });
      // Absent fields are undefined, which Prisma leaves untouched
      const updated = await tx.menuSection.update({ where: { id }, data: { name, position } });
      const isChanged = changesRow(before, { name, position });
      return { ...updated, composition: await compositionAfter(tx, updated.menuId, isChanged) };
    });
    res.json(section);
  },
);

router.delete(
  '/sections/:id',
  doc({
    operationId: 'deleteMenuSection',
    summary: 'Delete a section',
    description: 'Its items stay in the menu, without a section.',
    responses: { 200: CompositionMessageResponse },
    errors: { 404: SECTION_NOT_FOUND },
  }),
  validate(idRequest),
  async (req: AuthRequest, res: Response) => {
    const { id } = valid<typeof idRequest>(res).params;
    const composition = await prisma.$transaction(async (tx) => {
      // When a section is deleted, items will have their menuSectionId set to null (onDelete: SetNull)
      const { menuId } = await tx.menuSection.delete({ where: { id } });
      return recordCompositionChange(tx, menuId);
    });
    res.json({ message: req.t('menuSections.deleted'), composition });
  },
);

const reorderSchemas = { params: MenuIdParams, body: MenuSectionReorder };

router.post(
  '/menu/:menuId/sections/reorder',
  doc({
    operationId: 'reorderMenuSections',
    summary: 'Reorder the sections of a menu',
    description:
      '`sectionIds` lists every section of the menu, in its new order, and `compositionVersion` is the version read with the menu (`getMenu`). It is checked even when the order stays the same.',
    responses: { 200: CompositionMessageResponse },
    errors: {
      400: 'Invalid request, no `compositionVersion` (`details.reason` is `compositionVersionMissing`), or the ids are not exactly the sections of the menu.',
      404: 'No menu has this id.',
      409: 'The composition changed since `compositionVersion` was read (`details.reason` is `compositionVersionStale`): read the menu again.',
    },
  }),
  requireCompositionVersion,
  validate(reorderSchemas),
  async (req: AuthRequest, res: Response) => {
    // sectionIds lists every section of the menu, in its new order
    const {
      params: { menuId },
      body: { sectionIds, compositionVersion },
    } = valid<typeof reorderSchemas>(res);
    const composition = await prisma.$transaction((tx) =>
      reorderComposition(tx, 'menuSection', menuId, sectionIds, compositionVersion),
    );
    res.json({ message: req.t('menuSections.reordered'), composition });
  },
);

export default router;
