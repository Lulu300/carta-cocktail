import { Router, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client';
import type { Category } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import multer from 'multer';
import { AuthRequest } from '../middleware/auth';
import { beforeUpload } from '../middleware/maintenance';
import { BadRequestError, NotFoundError } from '../errors';
import { parseNameTranslations } from '../utils/translations';
import {
  type BottleWithCategory,
  buildCsvPayload,
  buildExportPayload,
  groupNeighbours,
  type ToRows,
} from '../utils/bottlesExport';
import {
  ImportParseError,
  MAX_BOTTLE_IMPORT_BYTES,
  parseImportFile,
  NormalizedImportPayload,
} from '../utils/bottlesImport';
import { deleteBottle, isForceRequested, previewBottleDeletion } from '../services/deletionService';
import { syncBottle } from '../services/menuSyncService';
import {
  listBottles,
  loadBottleSelection,
  MAX_EXPORT_SELECTION,
  STOCK_VERSION_HEADER,
  stockVersionOf,
} from '../services/bottleExport';
import { bottleDuplicateKey, confirmBottleImport } from '../services/bottleImport';
import { valid, validate } from '../validation/validate';
import { deleteRequest, DeletionImpact, IdParams, idRequest } from '../validation/common';
import {
  Bottle,
  BottleCreate,
  BottleExportQuery,
  BottleExportSelection,
  BottleListQuery,
  BottleUpdate,
  MAX_BOTTLE_QUANTITY,
} from '../validation/bottles';
import {
  BottleImportConfirm,
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  BottlesExport,
  MAX_IMPORT_BOTTLES,
  MAX_IMPORT_CONFIRM_BYTES,
} from '../validation/bottleImport';
import { SourceDeletionResponse } from '../validation/recipeVersion';
import { apiDocs, FORCED_DELETION } from '../openapi/routeDoc';
import { CaseInsensitiveIndex, previewMatch } from '../utils/uniqueness';

const router = Router();
const doc = apiDocs('Bottles');

const NOT_FOUND = 'No bottle has this id.';
const IMPORT_FILE_FIELD = 'file';
const CONFIRM_LIMIT = `${MAX_IMPORT_CONFIRM_BYTES / 1024 / 1024} MB`;

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BOTTLE_IMPORT_BYTES },
});

const listSchemas = { query: BottleListQuery };

router.get(
  '/',
  doc({
    operationId: 'listBottles',
    summary: 'List the bottles',
    description: `With their category, by category name, bottle name then id. Without a filter, the \`${STOCK_VERSION_HEADER}\` header gives the version of the stock that \`POST /api/bottles/export\` asks for.`,
    responses: { 200: z.array(Bottle) },
  }),
  validate(listSchemas),
  async (_req: AuthRequest, res: Response) => {
    const { categoryId, type } = valid<typeof listSchemas>(res).query;
    const where: Prisma.BottleWhereInput = {};
    if (categoryId) where.categoryId = categoryId;
    if (type) where.category = { type };

    const bottles = await listBottles(where);
    // A filtered list says nothing of the rest of the stock
    if (!categoryId && !type) res.setHeader(STOCK_VERSION_HEADER, stockVersionOf(bottles));
    res.json(parseNameTranslations(bottles));
  },
);

function previewCategory(category: Category) {
  return {
    id: category.id,
    name: category.name,
    type: category.type,
    desiredStock: category.desiredStock,
  };
}

function parseUploadedFile(file: Express.Multer.File, language: string): NormalizedImportPayload {
  try {
    return parseImportFile(file.originalname || '', file.buffer, language);
  } catch (err) {
    if (!(err instanceof ImportParseError)) throw err;
    throw new BadRequestError(`errors.import.${err.code}`, { code: err.code, ...err.params });
  }
}

router.post(
  '/import/preview',
  doc({
    operationId: 'previewBottleImport',
    summary: 'Preview the import of a bottle file',
    description: `Reads the file and compares its rows with the stored categories and bottles. Nothing is written: the \`payload\` of the answer goes back to \`POST /api/bottles/import/confirm\`. Every language of the category names is proposed. A translation that is not a text is left out and listed in \`warnings\`. A row of the file with more than ${MAX_BOTTLE_QUANTITY} bottles comes back as several rows of ${MAX_BOTTLE_QUANTITY} at most, in its place. A file whose rows to import hold more than ${MAX_IMPORT_BOTTLES.toLocaleString('en')} bottles is refused whole: the rows left out for an error do not count.`,
    upload: {
      field: IMPORT_FILE_FIELD,
      description:
        'A `.csv`, `.json` or `.zip` file, read by its extension, such as an export of `/api/bottles/export` (`GET` or `POST`).',
      maxBytes: MAX_BOTTLE_IMPORT_BYTES,
    },
    responses: { 200: BottleImportPreviewResponse },
    errors: {
      400: 'No file, or a file that cannot be read: `details.code` tells why (format, header, rows).',
      413: `The file is too large, or its rows alone would go past the ${CONFIRM_LIMIT} the confirmation accepts. A confirmation can still go past it with the categories and the choices of the admin.`,
    },
  }),
  beforeUpload,
  importUpload.single(IMPORT_FILE_FIELD),
  async (req: AuthRequest, res: Response) => {
    if (!req.file) throw new BadRequestError();

    // The rows left out and the values to check are listed apart: the payload goes back unchanged to /import/confirm
    // A date typed in a spreadsheet is read in the order of the app's language (Accept-Language)
    const { errors, warnings, ...payload } = parseUploadedFile(req.file, req.language);

    const allBottles = await prisma.bottle.findMany({ include: { category: true } });

    // Indexes instead of a scan per imported row: an import has up to 2,000 rows
    const categoriesByName = new CaseInsensitiveIndex(
      await prisma.category.findMany(),
      (category) => category.name,
    );
    const bottlesByKey = new Map<string, typeof allBottles>();
    for (const bottle of allBottles) {
      const key = bottleDuplicateKey(bottle, bottle.category.name);
      const sameKey = bottlesByKey.get(key);
      if (sameKey) sameKey.push(bottle);
      else bottlesByKey.set(key, [bottle]);
    }

    const categories = payload.categories.map((c) => ({
      ref: c,
      ...previewMatch(categoriesByName.match(c.name), previewCategory),
    }));

    const bottles = payload.bottles.map((b) => {
      const duplicates = (bottlesByKey.get(bottleDuplicateKey(b, b.categoryName)) ?? []).map(
        (d) => ({
          id: d.id,
          name: d.name,
          capacityMl: d.capacityMl,
          categoryName: d.category.name,
          remainingPercent: d.remainingPercent,
        }),
      );
      return {
        ref: b,
        needsCategory: b.categoryName.length === 0,
        potentialDuplicates: duplicates,
      };
    });

    res.json({ payload, categories, bottles, errors, warnings });
  },
);

const importConfirmSchemas = { body: BottleImportConfirm };
// The wizard shows the first issue it can name. Keep the choices themselves unrestricted.
const MAX_IMPORT_ISSUES = 20;

router.post(
  '/import/confirm',
  doc({
    operationId: 'confirmBottleImport',
    summary: 'Import bottles',
    description: `Creates the bottles of the previewed payload, with the resolutions of the admin, in one transaction. The body may weigh up to ${CONFIRM_LIMIT}. For a category to create, \`nameTranslations\` may hold a language other than \`fr\` and \`en\` only with the text \`payload.categories\` gives for the category of that key.`,
    responses: { 201: BottleImportConfirmResponse },
    errors: {
      400: 'Invalid request, or a category to create with translations in a language neither supported nor given by the payload. Nothing is written.',
      409: 'A category name of the file matches several categories ignoring case.',
    },
  }),
  validate(importConfirmSchemas, { maxIssues: MAX_IMPORT_ISSUES }),
  async (_req: AuthRequest, res: Response) => {
    const input = valid<typeof importConfirmSchemas>(res).body;
    const result = await confirmBottleImport(input);
    res.status(201).json(result);
  },
);

const EXPORT_FILE = {
  description: 'The file, `bottles-<date>.json` or `bottles-<date>.csv`.',
  content: { 'application/json': BottlesExport, 'text/csv': 'text' },
  headers: { 'Content-Disposition': 'attachment; filename="bottles-<yyyy-mm-dd>.<format>"' },
} as const;

/** Sends the bottles as a file named after the day, its rows built by `toRows`. */
function sendExport(
  res: Response,
  format: 'json' | 'csv',
  bottles: BottleWithCategory[],
  toRows?: ToRows,
) {
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="bottles-${date}.${format}"`);
  if (format === 'json') {
    res.json(buildExportPayload(bottles, toRows));
    return;
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.send(buildCsvPayload(bottles, toRows));
}

const exportSchemas = { query: BottleExportQuery };

router.get(
  '/export',
  doc({
    operationId: 'exportBottles',
    summary: 'Export the bottles',
    description: `As a JSON or CSV file. The server applies the filters, and exports the whole stock without any. Identical bottles share a row, wherever they are in the stock, up to ${MAX_BOTTLE_QUANTITY} of them: more take several rows, one after the other. The app exports the bottles it shows with \`POST /api/bottles/export\` instead.`,
    responses: { 200: EXPORT_FILE },
  }),
  validate(exportSchemas),
  async (_req: AuthRequest, res: Response) => {
    const { categoryId, type, location, search, format } = valid<typeof exportSchemas>(res).query;

    const where: Prisma.BottleWhereInput = {};
    if (categoryId) where.categoryId = categoryId;
    if (type) where.category = { type };
    if (location) where.location = { contains: location };
    if (search) where.name = { contains: search };

    sendExport(res, format, await listBottles(where));
  },
);

const exportSelectionSchemas = { body: BottleExportSelection };
// One bad id per issue: 1 MB of them would make an answer of tens of MB
const MAX_SELECTION_ISSUES = 20;

// The admin's export: the page sends the bottles its own filters keep, so that no second search
// here can disagree with them. A POST, as thousands of ids do not fit in a URL.
router.post(
  '/export',
  doc({
    operationId: 'exportBottleSelection',
    summary: 'Export selected bottles',
    description: `The file of \`GET /api/bottles/export\` for the bottles of \`ids\`, at most ${MAX_EXPORT_SELECTION.toLocaleString('en')}, each once. Its rows follow the order of \`ids\`: only identical neighbours share a row, up to ${MAX_BOTTLE_QUANTITY} of them. \`stockVersion\` is the \`${STOCK_VERSION_HEADER}\` header of the \`GET /api/bottles\` the ids come from: the file only ever holds the stock that list showed. Nothing is written.`,
    responses: { 200: EXPORT_FILE },
    errors: {
      400: 'Invalid request: no bottle, a bottle listed twice, too many bottles or no version of the stock.',
      409: 'A bottle or its category changed, or a bottle was added or deleted, since the list was read. Nothing is exported: read the list again.',
    },
  }),
  validate(exportSelectionSchemas, { maxIssues: MAX_SELECTION_ISSUES }),
  async (_req: AuthRequest, res: Response) => {
    const { ids, stockVersion, format } = valid<typeof exportSelectionSchemas>(res).body;
    const bottles = await loadBottleSelection(ids, stockVersion);
    sendExport(res, format, bottles, groupNeighbours);
  },
);

router.get(
  '/:id',
  doc({
    operationId: 'getBottle',
    summary: 'Get a bottle',
    responses: { 200: Bottle },
    errors: { 404: NOT_FOUND },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    const bottle = await prisma.bottle.findUnique({
      where: { id: valid<typeof idRequest>(res).params.id },
      include: { category: true },
    });
    if (!bottle) throw new NotFoundError();
    res.json(parseNameTranslations(bottle));
  },
);

const createSchemas = { body: BottleCreate };

router.post(
  '/',
  doc({
    operationId: 'createBottles',
    summary: 'Create one or more identical bottles',
    description:
      'A `quantity` above 1 creates that many bottles and answers them all. The menus of their type follow.',
    responses: {
      201: {
        description: 'The bottle, or the list of bottles for a `quantity` above 1.',
        content: { 'application/json': z.union([Bottle, z.array(Bottle)]) },
      },
    },
    errors: { 400: 'Invalid request, or the category does not exist.' },
  }),
  validate(createSchemas),
  async (_req: AuthRequest, res: Response) => {
    const { quantity, ...fields } = valid<typeof createSchemas>(res).body;

    const count = quantity ?? 1;
    // ?? and not ||: a price or an alcohol percentage of 0 is kept
    const data = {
      name: fields.name,
      categoryId: fields.categoryId,
      purchasePrice: fields.purchasePrice ?? null,
      capacityMl: fields.capacityMl,
      remainingPercent: fields.remainingPercent ?? 100,
      openedAt: fields.openedAt ?? null,
      alcoholPercentage: fields.alcoholPercentage ?? null,
      location: fields.location || null,
      isApero: fields.isApero ?? false,
      isDigestif: fields.isDigestif ?? false,
    };

    // A failed menu sync also cancels the creation of the bottles
    const bottles = await prisma.$transaction(async (tx) => {
      const created = await tx.bottle.createManyAndReturn({
        data: Array.from({ length: count }, () => data),
        include: { category: true },
      });
      // Per bottle, not syncNewBottles: the new bottles join the menus in creation order
      for (const bottle of created) await syncBottle(tx, bottle.id);
      return created;
    });
    res.status(201).json(parseNameTranslations(count === 1 ? bottles[0] : bottles));
  },
);

const updateSchemas = { params: IdParams, body: BottleUpdate };

router.put(
  '/:id',
  doc({
    operationId: 'updateBottle',
    summary: 'Update a bottle',
    description:
      'Only the fields present in the body change. The menus of its type follow its aperitif and digestif flags.',
    responses: { 200: Bottle },
    errors: { 400: 'Invalid request, or the category does not exist.', 404: NOT_FOUND },
  }),
  validate(updateSchemas),
  async (_req: AuthRequest, res: Response) => {
    const {
      params: { id },
      body,
    } = valid<typeof updateSchemas>(res);
    const { location, ...fields } = body;
    const bottle = await prisma.$transaction(async (tx) => {
      // Absent fields are undefined, which Prisma leaves untouched
      const updated = await tx.bottle.update({
        where: { id },
        data: {
          ...fields,
          ...(location !== undefined && { location: location || null }),
        },
        include: { category: true },
      });
      // Always: the result must not depend on which fields the client sent
      await syncBottle(tx, updated.id);
      return updated;
    });

    res.json(parseNameTranslations(bottle));
  },
);

router.get(
  '/:id/deletion-impact',
  doc({
    operationId: 'getBottleDeletionImpact',
    summary: 'What deleting a bottle would change',
    description:
      'Nothing is deleted. `cocktails` lists the recipes that block the deletion unless forced, `menus` the menus the deletion would remove the bottle from.',
    responses: { 200: DeletionImpact },
    errors: { 404: NOT_FOUND },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    res.json(await previewBottleDeletion(valid<typeof idRequest>(res).params.id));
  },
);

router.delete(
  '/:id',
  doc({
    operationId: 'deleteBottle',
    summary: 'Delete a bottle',
    description: FORCED_DELETION.description,
    responses: { 200: SourceDeletionResponse },
    errors: { 404: NOT_FOUND, 409: FORCED_DELETION.conflict },
  }),
  validate(deleteRequest),
  async (req: AuthRequest, res: Response) => {
    const {
      params: { id },
      query,
    } = valid<typeof deleteRequest>(res);
    const deletion = await deleteBottle(id, isForceRequested(query.force));
    res.json({ message: req.t('bottles.deleted'), deleted: true, ...deletion });
  },
);

export default router;
