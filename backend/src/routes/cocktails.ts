import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth';
import { beforeUpload } from '../middleware/maintenance';
import { BadRequestError, NotFoundError } from '../errors';
import { parseNameTranslations } from '../utils/translations';
import { valid, validate } from '../validation/validate';
import { DeletionImpact, DeletionResponse, IdParams, idRequest } from '../validation/common';
import {
  Cocktail,
  CocktailCreate,
  CocktailDetail,
  CocktailExportBatch,
  CocktailRow,
  CocktailUpdate,
  UpdatedCocktail,
} from '../validation/cocktails';
import {
  CocktailExportFile,
  CocktailExportFormat,
  ImportConfirm,
  ImportPreviewResponse,
  ImportRecipeV1,
} from '../validation/cocktailImport';
import { RECIPE_REFUSALS } from '../validation/recipeVersion';
import { apiDocs } from '../openapi/routeDoc';
import { cocktailDetailInclude, cocktailInclude } from '../services/cocktail/includes';
import { exportCocktail, exportCocktails } from '../services/cocktail/cocktailExport';
import {
  ACCEPTED_IMAGE_TYPES,
  imageUpload,
  MAX_IMAGE_BYTES,
  setImage,
} from '../services/cocktail/cocktailImage';
import { confirmImport, previewImport } from '../services/cocktail/cocktailImport';
import {
  createCocktail,
  removeCocktail,
  updateCocktail,
} from '../services/cocktail/cocktailService';
import { previewCocktailDeletion } from '../services/deletionService';

const router = Router();
const doc = apiDocs('Cocktails');

const NOT_FOUND = 'No cocktail has this id.';
const INVALID_REFERENCE =
  'Invalid request, a recipe line names a bottle, category, ingredient or unit that does not exist, or a new preferred bottle is not in the category of its line.';
const MISSING_SOURCE =
  'A recipe line has no usable bottle, category or ingredient: `details` lists each line to repair.';
const IMAGE_FIELD = 'image';

router.get(
  '/:id/export',
  doc({
    operationId: 'exportCocktail',
    summary: 'Export a cocktail as a JSON file',
    // Notes and preferred bottles included: the admin owns them
    description: 'The file `POST /api/cocktails/import/preview` reads, private fields included.',
    responses: {
      200: {
        description: 'The recipe, as a file to save.',
        content: { 'application/json': CocktailExportFormat },
        headers: { 'Content-Disposition': 'attachment; filename="<cocktail name>.json"' },
      },
    },
    errors: { 404: NOT_FOUND, 409: MISSING_SOURCE },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    const { id } = valid<typeof idRequest>(res).params;
    const exported = await exportCocktail({ id }, { includePrivate: true });
    if (!exported) throw new NotFoundError();
    res.attachment(exported.filename).json(exported.payload);
  },
);

// Export several cocktails in one request, as the files the single export gives. The admin's
// ZIP export uses it: one request per cocktail would reach the API rate limit with a few hundred.
const exportBatchSchemas = { body: CocktailExportBatch };

router.post(
  '/export',
  doc({
    operationId: 'exportCocktails',
    summary: 'Export several cocktails',
    description: 'One file per cocktail, as `GET /api/cocktails/{id}/export` gives it.',
    responses: { 200: z.array(CocktailExportFile) },
    errors: { 404: 'One of the ids names no cocktail.', 409: MISSING_SOURCE },
  }),
  validate(exportBatchSchemas),
  async (_req: AuthRequest, res: Response) => {
    const files = await exportCocktails(valid<typeof exportBatchSchemas>(res).body.ids, {
      includePrivate: true,
    });
    if (!files) throw new NotFoundError();
    res.json(files.map(({ filename, payload }) => ({ filename, data: payload })));
  },
);

// Import preview: analyze JSON and return matched/missing entities
const importPreviewSchemas = { body: ImportRecipeV1 };

router.post(
  '/import/preview',
  doc({
    operationId: 'previewCocktailImport',
    summary: 'Preview the import of a cocktail file',
    description:
      'Matches categories, ingredients, units and each bottle occurrence. Repeated references and several possible bottles require an explicit choice. So does a preferred bottle the file puts in another category than its line: its ref then has a conflictingCategoryName. Lines with a negative quantity are listed in negativeQuantities. Ingredients of the file that differ only by case stay apart: each ref then has a key, its exact name, to use in resolutions.ingredients. Units or categories that differ only by case share one ref. Its merged field gives the spellings, the fields whose other values are dropped (differingFields) and, for a unit, the conversion in the file and in stock when they differ (stockConversion). Nothing is written.',
    responses: { 200: ImportPreviewResponse },
    errors: {
      400: 'Invalid file, or units or categories that differ only by case but cannot share one row.',
    },
  }),
  validate(importPreviewSchemas),
  async (_req: AuthRequest, res: Response) => {
    res.json(await previewImport(valid<typeof importPreviewSchemas>(res).body.cocktail));
  },
);

// Import confirm: create missing entities + cocktail in a transaction
const importConfirmSchemas = { body: ImportConfirm };
// Limit validation details only. The wizard needs every row the import service asks it to fix.
const MAX_IMPORT_ISSUES = 20;

router.post(
  '/import/confirm',
  doc({
    operationId: 'confirmCocktailImport',
    summary: 'Import a cocktail file',
    description:
      'Send bottleOccurrences keyed by each preview ref.key. Set explicit only for a manual choice. Use reuse_created with createdKey to share a bottle created by an earlier occurrence. A ref with a conflictingCategoryName accepts only two choices, both explicit: skip removes the preference, use_existing names a bottle of the category chosen for its line. Automatic matches are checked again in the chosen category before saving the recipe in one transaction. Ingredients are keyed by lowercased name, or by the preview ref.key when there is one: the ingredients that differ only by case then need one choice each. Units and categories are keyed by lowercased abbreviation or name: those that differ only by case share one choice. Preview first: this answer reports neither the units and categories merged that way nor a stock unit that converts otherwise than the file. Correct negative quantities in the recipe first: they are refused. For an entity to create, nameTranslations may hold a language other than fr and en only with the text the recipe gives for that entity.',
    responses: { 201: Cocktail },
    errors: {
      400: 'Invalid request, negative quantities, translations in a language neither supported nor given by the recipe, unresolved or ambiguous references, preferred bottles the file puts in another category than their line without an explicit choice each (details give the zero-based line and preferredIndex, and the name), ingredients that differ only by case without a choice each, units that differ only by case but convert differently or are distinct in stock, distinct stock categories that differ only by case, different choices for units or categories that share one, or duplicate preferred bottles.',
    },
  }),
  validate(importConfirmSchemas, { maxIssues: MAX_IMPORT_ISSUES }),
  async (_req: AuthRequest, res: Response) => {
    const { recipe, resolutions } = valid<typeof importConfirmSchemas>(res).body;
    const cocktail = await confirmImport(recipe.cocktail, resolutions);
    res.status(201).json(parseNameTranslations(cocktail));
  },
);

router.get(
  '/',
  doc({
    operationId: 'listCocktails',
    summary: 'List the cocktails',
    description: 'With their recipe.',
    responses: { 200: z.array(Cocktail) },
  }),
  async (_req: AuthRequest, res: Response) => {
    const cocktails = await prisma.cocktail.findMany({
      include: cocktailInclude,
      orderBy: { name: 'asc' },
    });
    res.json(parseNameTranslations(cocktails));
  },
);

router.get(
  '/:id',
  doc({
    operationId: 'getCocktail',
    summary: 'Get a cocktail',
    description: 'With its recipe and the menus that list it.',
    responses: { 200: CocktailDetail },
    errors: { 404: NOT_FOUND },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    const cocktail = await prisma.cocktail.findUnique({
      where: { id: valid<typeof idRequest>(res).params.id },
      include: cocktailDetailInclude,
    });
    if (!cocktail) throw new NotFoundError();
    const { menuCocktails, ...recipe } = cocktail;
    const menus = menuCocktails.map(({ isHidden, menu }) => ({ ...menu, isHidden }));
    res.json(parseNameTranslations({ ...recipe, menus }));
  },
);

const createSchemas = { body: CocktailCreate };

router.post(
  '/',
  doc({
    operationId: 'createCocktail',
    summary: 'Create a cocktail',
    responses: { 201: Cocktail },
    errors: { 400: INVALID_REFERENCE },
  }),
  validate(createSchemas),
  async (_req: AuthRequest, res: Response) => {
    const cocktail = await createCocktail(valid<typeof createSchemas>(res).body);
    res.status(201).json(parseNameTranslations(cocktail));
  },
);

const updateSchemas = { params: IdParams, body: CocktailUpdate };

router.put(
  '/:id',
  doc({
    operationId: 'updateCocktail',
    summary: 'Update a cocktail',
    description:
      'Only the fields present in the body change. Lists sent (`ingredients`, `instructions`), even empty, replace the stored ones and require `recipeVersion`, read in the same answer as the recipe they come from. Without a list no version is needed, and none is answered: read the cocktail again before sending a list. A version sent anyway is checked.',
    responses: { 200: UpdatedCocktail },
    errors: {
      400: `${INVALID_REFERENCE} Or a list was sent without a version: \`details.reason\` is then \`${RECIPE_REFUSALS.missing}\`.`,
      404: NOT_FOUND,
      409: `The recipe changed since this version was read (\`details.reason\` is \`${RECIPE_REFUSALS.stale}\`). Nothing was saved: read the cocktail again, then make the change on the recipe it now holds.`,
    },
  }),
  validate(updateSchemas),
  async (_req: AuthRequest, res: Response) => {
    const {
      params: { id },
      body,
    } = valid<typeof updateSchemas>(res);
    res.json(parseNameTranslations(await updateCocktail(id, body)));
  },
);

router.get(
  '/:id/deletion-impact',
  doc({
    operationId: 'getCocktailDeletionImpact',
    summary: 'What deleting a cocktail would change',
    description:
      'Nothing is deleted. `menus` lists the menus the deletion would remove the cocktail from; nothing blocks it.',
    responses: { 200: DeletionImpact },
    errors: { 404: NOT_FOUND },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    res.json(await previewCocktailDeletion(valid<typeof idRequest>(res).params.id));
  },
);

router.delete(
  '/:id',
  doc({
    operationId: 'deleteCocktail',
    summary: 'Delete a cocktail',
    description: 'Also removes it from the menus that list it, as `impact.menus` reports.',
    responses: { 200: DeletionResponse },
    errors: { 404: NOT_FOUND },
  }),
  validate(idRequest),
  async (req: AuthRequest, res: Response) => {
    const { id } = valid<typeof idRequest>(res).params;
    const impact = await previewCocktailDeletion(id);
    await removeCocktail(id);
    res.json({ message: req.t('cocktails.deleted'), deleted: true, impact });
  },
);

// The id is checked before multer reads the file
router.post(
  '/:id/image',
  doc({
    operationId: 'uploadCocktailPhoto',
    summary: 'Set the photo of a cocktail',
    description:
      'The photo is stored as WebP copies of several widths, without its metadata; the file sent is not kept.',
    upload: {
      field: IMAGE_FIELD,
      description: 'The photo.',
      maxBytes: MAX_IMAGE_BYTES,
      mediaTypes: ACCEPTED_IMAGE_TYPES,
    },
    responses: { 200: CocktailRow },
    errors: {
      400: 'No file, a file of another type, or an image that cannot be read.',
      404: NOT_FOUND,
    },
  }),
  validate(idRequest),
  beforeUpload,
  imageUpload.single(IMAGE_FIELD),
  async (req: AuthRequest, res: Response) => {
    if (!req.file) throw new BadRequestError();
    res.json(await setImage(valid<typeof idRequest>(res).params.id, req.file));
  },
);

export default router;
