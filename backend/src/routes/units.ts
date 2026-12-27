import { parallelReads } from '../services/parallelReads';
import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import { AuthRequest } from '../middleware/auth';
import { NotFoundError } from '../errors';
import { parseNameTranslations, serializeTranslations } from '../utils/translations';
import { assertUniqueIgnoringCase } from '../utils/uniqueness';
import { nameToStore, optionalNameToStore, translationsToStore } from '../utils/storedNames';
import { defaultMenuDisplay } from '../utils/unitMenuDisplay';
import { deleteUnit } from '../services/deletionService';
import { cocktailsUsing } from '../services/recipeUsageService';
import { apiDocs } from '../openapi/routeDoc';
import { valid, validate } from '../validation/validate';
import { IdParams, idRequest, MessageResponse } from '../validation/common';
import { Unit, UnitCreate, UnitListItem, UnitUpdate } from '../validation/units';

const router = Router();
const doc = apiDocs('Units');

const NOT_FOUND = 'No unit has this id.';
const ABBREVIATION_TAKEN = 'Another unit has this abbreviation, ignoring case.';

/**
 * `tx` is the transaction that then writes the unit: a write made between the check and it could
 * take the same abbreviation in another case, which the unique index of SQLite lets through.
 */
async function assertAbbreviationIsFree(
  tx: Prisma.TransactionClient,
  abbreviation: string,
  ownId?: number,
) {
  const units = await tx.unit.findMany({ select: { id: true, abbreviation: true } });
  assertUniqueIgnoringCase(
    units.map((u) => ({ id: u.id, value: u.abbreviation })),
    abbreviation,
    ownId,
  );
}

router.get(
  '/',
  doc({
    operationId: 'listUnits',
    summary: 'List the units',
    description:
      'Each unit lists the cocktails whose recipe uses it: a unit in use cannot be deleted.',
    responses: { 200: z.array(UnitListItem) },
  }),
  async (_req: AuthRequest, res: Response) => {
    const [units, cocktailsByUnit] = await parallelReads([
      prisma.unit.findMany({ orderBy: { name: 'asc' } }),
      cocktailsUsing('unitId'),
    ]);
    const listed = units.map((unit) => ({
      ...unit,
      cocktails: cocktailsByUnit.get(unit.id) ?? [],
    }));
    res.json(parseNameTranslations(listed));
  },
);

router.get(
  '/:id',
  doc({
    operationId: 'getUnit',
    summary: 'Get a unit',
    responses: { 200: Unit },
    errors: { 404: NOT_FOUND },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    const { id } = valid<typeof idRequest>(res).params;
    const unit = await prisma.unit.findUnique({ where: { id } });
    if (!unit) throw new NotFoundError();
    res.json(parseNameTranslations(unit));
  },
);

const createSchemas = { body: UnitCreate };

router.post(
  '/',
  doc({
    operationId: 'createUnit',
    summary: 'Create a unit',
    description:
      'Without `menuDisplay`, the public menu writes a unit converted to ml with its abbreviation ("2 cl") and any other with its name, in the plural when the quantity needs it ("2 leaves").',
    responses: { 201: Unit },
    errors: { 409: ABBREVIATION_TAKEN },
  }),
  validate(createSchemas),
  async (_req: AuthRequest, res: Response) => {
    const body = valid<typeof createSchemas>(res).body;
    const conversionFactorToMl = body.conversionFactorToMl ?? null;
    const unit = await prisma.$transaction(async (tx) => {
      await assertAbbreviationIsFree(tx, body.abbreviation);
      return tx.unit.create({
        data: {
          name: nameToStore(body.name),
          abbreviation: nameToStore(body.abbreviation),
          conversionFactorToMl,
          nameTranslations: serializeTranslations(translationsToStore(body.nameTranslations)),
          pluralName: optionalNameToStore(body.pluralName),
          pluralNameTranslations: serializeTranslations(
            translationsToStore(body.pluralNameTranslations),
          ),
          abbreviationTranslations: serializeTranslations(
            translationsToStore(body.abbreviationTranslations),
          ),
          menuDisplay: body.menuDisplay ?? defaultMenuDisplay(conversionFactorToMl),
        },
      });
    });
    res.status(201).json(parseNameTranslations(unit));
  },
);

const updateSchemas = { params: IdParams, body: UnitUpdate };

router.put(
  '/:id',
  doc({
    operationId: 'updateUnit',
    summary: 'Update a unit',
    description: 'Only the fields present in the body change.',
    responses: { 200: Unit },
    errors: { 404: NOT_FOUND, 409: ABBREVIATION_TAKEN },
  }),
  validate(updateSchemas),
  async (_req: AuthRequest, res: Response) => {
    const {
      params: { id },
      body,
    } = valid<typeof updateSchemas>(res);
    const {
      name,
      abbreviation,
      conversionFactorToMl,
      nameTranslations,
      pluralName,
      pluralNameTranslations,
      abbreviationTranslations,
      menuDisplay,
    } = body;
    const unit = await prisma.$transaction(async (tx) => {
      const stored = await tx.unit.findUnique({ where: { id } });
      if (!stored) throw new NotFoundError();
      if (abbreviation !== undefined) await assertAbbreviationIsFree(tx, abbreviation, id);
      // Absent fields are undefined, which Prisma leaves untouched
      return tx.unit.update({
        where: { id },
        data: {
          name: name === undefined ? undefined : nameToStore(name, stored.name),
          abbreviation:
            abbreviation === undefined ? undefined : nameToStore(abbreviation, stored.abbreviation),
          conversionFactorToMl,
          nameTranslations: serializeTranslations(
            translationsToStore(nameTranslations, stored.nameTranslations),
          ),
          pluralName: optionalNameToStore(pluralName, stored.pluralName),
          pluralNameTranslations: serializeTranslations(
            translationsToStore(pluralNameTranslations, stored.pluralNameTranslations),
          ),
          abbreviationTranslations: serializeTranslations(
            translationsToStore(abbreviationTranslations, stored.abbreviationTranslations),
          ),
          menuDisplay,
        },
      });
    });
    res.json(parseNameTranslations(unit));
  },
);

router.delete(
  '/:id',
  doc({
    operationId: 'deleteUnit',
    summary: 'Delete a unit',
    // A recipe line has no meaning without a unit: there is no forced deletion
    description: 'Refused while recipes use the unit: change the unit of their lines first.',
    responses: { 200: MessageResponse },
    errors: { 404: NOT_FOUND, 409: 'Recipes use the unit: `details` lists them.' },
  }),
  validate(idRequest),
  async (req: AuthRequest, res: Response) => {
    await deleteUnit(valid<typeof idRequest>(res).params.id);
    res.json({ message: req.t('units.deleted') });
  },
);

export default router;
