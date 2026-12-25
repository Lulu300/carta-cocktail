import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { defaultUnitRows } from './defaultUnits';
import { ensureAdmin } from './ensureAdmin';

const DEFAULT_CATEGORY_TYPES = [
  {
    name: 'SPIRIT',
    nameTranslations: JSON.stringify({ fr: 'Alcool', en: 'Spirit' }),
    color: 'blue',
  },
  {
    name: 'SYRUP',
    nameTranslations: JSON.stringify({ fr: 'Sirop', en: 'Syrup' }),
    color: 'purple',
  },
  {
    name: 'SOFT',
    nameTranslations: JSON.stringify({ fr: 'Sans alcool', en: 'Non-alcoholic' }),
    color: 'green',
  },
];

const SYSTEM_MENUS = [
  {
    name: 'Apéritifs',
    slug: 'aperitifs',
    type: 'APEROS',
    description: 'Carte des apéritifs disponibles',
    isPublic: false,
  },
  {
    name: 'Digestifs',
    slug: 'digestifs',
    type: 'DIGESTIFS',
    description: 'Carte des digestifs disponibles',
    isPublic: false,
  },
];

// An old or restored database may lack settings. Check the other independent
// tables too: all remaining models reference at least one of these via a foreign key.
async function isNewDatabase(tx: Prisma.TransactionClient): Promise<boolean> {
  if (await tx.siteSettings.findFirst({ select: { id: true } })) return false;

  const rows = await Promise.all([
    tx.user.findFirst({ select: { id: true } }),
    tx.appState.findFirst({ select: { id: true } }),
    tx.menu.findFirst({ select: { id: true } }),
    tx.categoryType.findFirst({ select: { name: true } }),
    tx.unit.findFirst({ select: { id: true } }),
    tx.ingredient.findFirst({ select: { id: true } }),
    tx.cocktail.findFirst({ select: { id: true } }),
  ]);
  return rows.every((row) => row === null);
}

export async function seedDefaults(
  prisma: PrismaClient,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  // Commit the whole first start together. A failed seed must leave the database
  // empty so a retry can distinguish it from lists deliberately emptied later.
  const admin = await prisma.$transaction(async (tx) => {
    if (await isNewDatabase(tx)) {
      await tx.categoryType.createMany({ data: DEFAULT_CATEGORY_TYPES });
      await tx.unit.createMany({ data: defaultUnitRows() });
    }

    for (const menu of SYSTEM_MENUS) {
      await tx.menu.upsert({ where: { slug: menu.slug }, update: {}, create: menu });
    }
    await tx.siteSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
    return ensureAdmin(tx, env);
  });

  // A successful UPDATE can still be rolled back if SQLite rejects COMMIT.
  if (admin.status === 'reset') {
    console.log(`Admin credentials reset from environment (login email: ${admin.email})`);
  }
}
