import { parallelReads } from '../services/parallelReads';
import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import { AuthRequest } from '../middleware/auth';
import { NotFoundError } from '../errors';
import { parseNameTranslations, serializeTranslations } from '../utils/translations';
import { assertUniqueIgnoringCase } from '../utils/uniqueness';
import { nameToStore, translationsToStore } from '../utils/storedNames';
import { deleteCategory, isForceRequested } from '../services/deletionService';
import { ensureCategoryType } from '../services/categoryTypeService';
import { SourceDeletionResponse } from '../validation/recipeVersion';
import { apiDocs, FORCED_DELETION } from '../openapi/routeDoc';
import { valid, validate } from '../validation/validate';
import { deleteRequest, IdParams, idRequest } from '../validation/common';
import {
  Category,
  CategoryCreate,
  CategoryListItem,
  CategoryUpdate,
} from '../validation/categories';
import { CategoryDetail } from '../validation/bottles';

const router = Router();
const doc = apiDocs('Categories');

const NOT_FOUND = 'No category has this id.';
const NAME_TAKEN = 'Another category has this name, ignoring case.';

/**
 * `tx` is the transaction that then writes the category: a write made between the check and it
 * could take the same name in another case, which the unique index of SQLite lets through.
 */
async function assertCategoryNameIsFree(
  tx: Prisma.TransactionClient,
  name: string,
  ownId?: number,
) {
  const categories = await tx.category.findMany({ select: { id: true, name: true } });
  assertUniqueIgnoringCase(
    categories.map((c) => ({ id: c.id, value: c.name })),
    name,
    ownId,
  );
}

router.get(
  '/',
  doc({
    operationId: 'listCategories',
    summary: 'List the categories',
    description: 'With their type, their number of bottles and how many of them are not empty.',
    responses: { 200: z.array(CategoryListItem) },
  }),
  async (_req: AuthRequest, res: Response) => {
    const [categories, usableCounts] = await parallelReads([
      prisma.category.findMany({
        include: { _count: { select: { bottles: true } }, categoryType: true },
        orderBy: { name: 'asc' },
      }),
      prisma.bottle.groupBy({
        by: ['categoryId'],
        where: { remainingPercent: { gt: 0 } },
        _count: { _all: true },
      }),
    ]);
    const usableByCategory = new Map(usableCounts.map((row) => [row.categoryId, row._count._all]));
    const listed = categories.map((category) => ({
      ...category,
      usableBottleCount: usableByCategory.get(category.id) ?? 0,
    }));
    res.json(parseNameTranslations(listed));
  },
);

router.get(
  '/:id',
  doc({
    operationId: 'getCategory',
    summary: 'Get a category',
    description: 'With its type and its bottles.',
    responses: { 200: CategoryDetail },
    errors: { 404: NOT_FOUND },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    const category = await prisma.category.findUnique({
      where: { id: valid<typeof idRequest>(res).params.id },
      include: { bottles: true, categoryType: true },
    });
    if (!category) throw new NotFoundError();
    res.json(parseNameTranslations(category));
  },
);

const createSchemas = { body: CategoryCreate };

router.post(
  '/',
  doc({
    operationId: 'createCategory',
    summary: 'Create a category',
    description: 'A type that does not exist yet is created with it.',
    responses: { 201: Category },
    errors: { 409: NAME_TAKEN },
  }),
  validate(createSchemas),
  async (_req: AuthRequest, res: Response) => {
    const { name, type, desiredStock, minimumPercent, nameTranslations } =
      valid<typeof createSchemas>(res).body;
    const category = await prisma.$transaction(async (tx) => {
      await assertCategoryNameIsFree(tx, name);
      return tx.category.create({
        data: {
          name: nameToStore(name),
          type: await ensureCategoryType(tx, type),
          // ?? and not ||: a desired stock of 0 is kept
          desiredStock: desiredStock ?? 1,
          minimumPercent: minimumPercent ?? 30,
          nameTranslations: serializeTranslations(translationsToStore(nameTranslations)),
        },
      });
    });
    res.status(201).json(parseNameTranslations(category));
  },
);

const updateSchemas = { params: IdParams, body: CategoryUpdate };

router.put(
  '/:id',
  doc({
    operationId: 'updateCategory',
    summary: 'Update a category',
    description: 'Only the fields present in the body change.',
    responses: { 200: Category },
    errors: { 404: NOT_FOUND, 409: NAME_TAKEN },
  }),
  validate(updateSchemas),
  async (_req: AuthRequest, res: Response) => {
    const {
      params: { id },
      body,
    } = valid<typeof updateSchemas>(res);
    const { name, type, desiredStock, minimumPercent, nameTranslations } = body;
    const category = await prisma.$transaction(async (tx) => {
      const stored = await tx.category.findUnique({ where: { id } });
      if (!stored) throw new NotFoundError();
      if (name !== undefined) await assertCategoryNameIsFree(tx, name, id);
      // Absent fields are undefined, which Prisma leaves untouched
      return tx.category.update({
        where: { id },
        data: {
          name: name === undefined ? undefined : nameToStore(name, stored.name),
          type: type === undefined ? undefined : await ensureCategoryType(tx, type),
          desiredStock,
          minimumPercent,
          nameTranslations: serializeTranslations(
            translationsToStore(nameTranslations, stored.nameTranslations),
          ),
        },
      });
    });
    res.json(parseNameTranslations(category));
  },
);

router.delete(
  '/:id',
  doc({
    operationId: 'deleteCategory',
    summary: 'Delete a category and its bottles',
    description: `Also refused while the category holds bottles. ${FORCED_DELETION.description}`,
    responses: { 200: SourceDeletionResponse },
    errors: { 404: NOT_FOUND, 409: FORCED_DELETION.conflict },
  }),
  validate(deleteRequest),
  async (req: AuthRequest, res: Response) => {
    const {
      params: { id },
      query,
    } = valid<typeof deleteRequest>(res);
    const deletion = await deleteCategory(id, isForceRequested(query.force));
    res.json({ message: req.t('categories.deleted'), deleted: true, ...deletion });
  },
);

export default router;
