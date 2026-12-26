import type { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { caseInsensitiveKey } from '../utils/invisibleCharacters';
import { nameToStore } from '../utils/storedNames';
import { CaseInsensitiveIndex } from '../utils/uniqueness';
import type {
  BottleCategoryResolutions,
  BottleImportConfirm,
  BottleRowResolutions,
} from '../validation/bottleImport';
import { importedCategoryTypePath } from '../validation/categories';
import { categoryTypeNameFor, createMissingCategoryType } from './categoryTypeService';
import { importedTranslations } from './importedTranslations';
import { syncNewBottles } from './menuSyncService';

type Db = Prisma.TransactionClient;
type Confirmation = z.output<typeof BottleImportConfirm>;
type Payload = Confirmation['payload'];
type FileCategory = Payload['categories'][number];
type CategoryChoices = z.output<typeof BottleCategoryResolutions>;
type RowChoices = z.output<typeof BottleRowResolutions>;

// SQLite caps the parameters of one statement.
const CREATE_BATCH_SIZE = 500;
// Leave room for a 2,000-bottle import on slow disks beyond the default 5 s.
const IMPORT_TRANSACTION_TIMEOUT_MS = 30_000;

/** Preview compares category name keys. Confirmation knows the actual destination id. */
export function bottleDuplicateKey(
  { name, capacityMl }: { name: string; capacityMl: number },
  category: string | number,
) {
  const categoryKey = typeof category === 'string' ? caseInsensitiveKey(category) : category;
  // Both names can contain separators, so preserve the field boundaries.
  return JSON.stringify([caseInsensitiveKey(name), capacityMl, categoryKey]);
}

/** Keep all translations under the wizard's lowercased file key, even for a renamed category. */
function translationsByCategory(categories: FileCategory[]) {
  const byKey = new Map<string, FileCategory['nameTranslations'][]>();
  for (const { name, nameTranslations } of categories) {
    const key = name.toLowerCase();
    const translations = byKey.get(key);
    if (translations) translations.push(nameTranslations);
    else byKey.set(key, [nameTranslations]);
  }
  return byKey;
}

async function resolveCategories(
  tx: Db,
  choices: CategoryChoices,
  fileTranslations: ReturnType<typeof translationsByCategory>,
) {
  const categories = await tx.category.findMany();
  const byName = new CaseInsensitiveIndex(categories, (category) => category.name);
  const existingIds = new Set(categories.map((category) => category.id));
  const byFileName = new Map<string, number>();

  for (const [key, choice] of Object.entries(choices)) {
    const fileKey = key.toLowerCase();
    if (choice.action === 'use_existing') {
      if (choice.existingId) byFileName.set(fileKey, choice.existingId);
      continue;
    }
    if (!choice.data) continue;

    // Validate before lookup, even when reusing an existing category and its type.
    const { name, type, desiredStock, minimumPercent, nameTranslations } = choice.data;
    const categoryName = name || key;
    const typeName = await categoryTypeNameFor(tx, type, importedCategoryTypePath(key));
    const translations = importedTranslations(
      nameTranslations,
      fileTranslations.get(fileKey) ?? [],
      'categories',
      key,
    );
    const category = await byName.findOrCreate(
      categoryName,
      'errors.ambiguousCategoryName',
      async () => {
        await createMissingCategoryType(tx, typeName);
        return tx.category.create({
          data: {
            name: nameToStore(categoryName),
            type: typeName,
            desiredStock,
            minimumPercent,
            nameTranslations: translations,
          },
        });
      },
    );
    byFileName.set(fileKey, category.id);
  }

  return { byName, byFileName, existingIds };
}

type Categories = Awaited<ReturnType<typeof resolveCategories>>;

function rowCategoryId(
  { byName, byFileName, existingIds }: Categories,
  fileCategory: string,
  choice: Extract<RowChoices[string], { action: 'import' }>,
) {
  // A manual id must predate the import. A name can also target a newly created category.
  if (choice.categoryId !== undefined) {
    return existingIds.has(choice.categoryId) ? choice.categoryId : undefined;
  }
  const name = (choice.categoryName || fileCategory).trim();
  if (!name) return undefined;
  return (
    byFileName.get(name.toLowerCase()) ??
    byName.findUnambiguous(name, 'errors.ambiguousCategoryName')?.id
  );
}

function prepareBottles(
  bottles: Payload['bottles'],
  choices: RowChoices,
  categories: Categories,
  stock: ReadonlySet<string>,
) {
  const rows: Prisma.BottleCreateManyInput[] = [];
  let skippedNoCategory = 0;
  let duplicatesCreated = 0;
  for (const [index, bottle] of bottles.entries()) {
    const choice = choices[index] ?? { action: 'import' };
    if (choice.action === 'skip') continue;
    const categoryId = rowCategoryId(categories, bottle.categoryName, choice);
    if (!categoryId) {
      skippedNoCategory++;
      continue;
    }

    // Only stock before the import counts. Repeated rows in the file create separate bottles.
    if (stock.has(bottleDuplicateKey(bottle, categoryId))) {
      duplicatesCreated += bottle.quantity;
    }
    const data = {
      name: bottle.name,
      categoryId,
      capacityMl: bottle.capacityMl,
      remainingPercent: bottle.remainingPercent,
      alcoholPercentage: bottle.alcoholPercentage,
      purchasePrice: bottle.purchasePrice,
      location: bottle.location,
      openedAt: bottle.openedAt,
      isApero: bottle.isApero,
      isDigestif: bottle.isDigestif,
    };
    for (let q = 0; q < bottle.quantity; q++) rows.push(data);
  }
  return { rows, skippedNoCategory, duplicatesCreated };
}

async function createBottles(tx: Db, rows: Prisma.BottleCreateManyInput[]) {
  const ids: number[] = [];
  for (let start = 0; start < rows.length; start += CREATE_BATCH_SIZE) {
    const batch = await tx.bottle.createManyAndReturn({
      data: rows.slice(start, start + CREATE_BATCH_SIZE),
      select: { id: true },
    });
    ids.push(...batch.map((bottle) => bottle.id));
  }
  return ids;
}

/** Apply the validated choices atomically, including both system menus. */
export async function confirmBottleImport({ payload, resolutions }: Confirmation) {
  const fileTranslations = translationsByCategory(payload.categories);
  const { categories = {}, bottles = {} } = resolutions ?? {};
  return prisma.$transaction(
    async (tx) => {
      const resolved = await resolveCategories(tx, categories, fileTranslations);
      const existing = await tx.bottle.findMany({
        select: { name: true, capacityMl: true, categoryId: true },
      });
      const stock = new Set(existing.map((b) => bottleDuplicateKey(b, b.categoryId)));
      const { rows, skippedNoCategory, duplicatesCreated } = prepareBottles(
        payload.bottles,
        bottles,
        resolved,
        stock,
      );
      const ids = await createBottles(tx, rows);
      await syncNewBottles(tx, ids);
      return { created: { bottles: rows.length }, duplicatesCreated, skippedNoCategory };
    },
    { timeout: IMPORT_TRANSACTION_TIMEOUT_MS },
  );
}
