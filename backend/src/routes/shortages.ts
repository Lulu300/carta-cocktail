import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth';
import { parseNameTranslations } from '../utils/translations';
import { calculateAvailabilities } from '../services/availabilityService';
import { apiDocs } from '../openapi/routeDoc';
import { Shortage, ShortageCocktail } from '../validation/bottles';

const router = Router();
const doc = apiDocs('Shortages');

/** Sum of the remaining levels of the bottles, each one counting up to 100. */
function stockPercent(bottles: { remainingPercent: number }[]): number {
  return bottles.reduce((sum, bottle) => sum + bottle.remainingPercent, 0);
}

/** `desiredStock - 1` full bottles, plus a last one at `minimumPercent`. */
function requiredPercent(category: { desiredStock: number; minimumPercent: number }): number {
  return (category.desiredStock - 1) * 100 + category.minimumPercent;
}

type ShortageCocktailItem = z.output<typeof ShortageCocktail>;

/** Unavailable cocktails first: they are the ones the shortage already stops. */
function compareCocktails(a: ShortageCocktailItem, b: ShortageCocktailItem): number {
  if (a.isAvailable !== b.isAvailable) return a.isAvailable ? 1 : -1;
  return a.name.localeCompare(b.name) || a.id - b.id;
}

/**
 * The cocktails whose recipe draws on each category, keyed by category id: a CATEGORY line
 * of the category, or a BOTTLE line on one of its bottles. Each one says whether the stock
 * still allows a serving.
 */
async function cocktailsUsingCategories(
  categoryIds: number[],
): Promise<Map<number, ShortageCocktailItem[]>> {
  const lines = await prisma.cocktailIngredient.findMany({
    where: {
      OR: [
        { sourceType: 'CATEGORY', categoryId: { in: categoryIds } },
        { sourceType: 'BOTTLE', bottle: { categoryId: { in: categoryIds } } },
      ],
    },
    select: {
      sourceType: true,
      categoryId: true,
      bottle: { select: { categoryId: true } },
      cocktail: { select: { id: true, name: true } },
    },
  });
  const availabilities = await calculateAvailabilities(prisma, [
    ...new Set(lines.map((line) => line.cocktail.id)),
  ]);

  // A cocktail can use a category on several lines: keep it once per category.
  const cocktailsByCategory = new Map<number, Map<number, ShortageCocktailItem>>();
  for (const line of lines) {
    const categoryId = line.sourceType === 'CATEGORY' ? line.categoryId : line.bottle?.categoryId;
    if (categoryId == null) continue;
    const cocktails = cocktailsByCategory.get(categoryId) ?? new Map();
    cocktails.set(line.cocktail.id, {
      ...line.cocktail,
      isAvailable: availabilities.get(line.cocktail.id)?.isAvailable ?? false,
    });
    cocktailsByCategory.set(categoryId, cocktails);
  }
  return new Map(
    [...cocktailsByCategory].map(([categoryId, cocktails]) => [
      categoryId,
      [...cocktails.values()].sort(compareCocktails),
    ]),
  );
}

router.get(
  '/',
  doc({
    operationId: 'listShortages',
    summary: 'List the categories below their alert threshold',
    description:
      'Only the categories below that threshold are listed, with their bottles and the cocktails that use them. `requiredPercent` is the threshold, in percent of a bottle: (`desiredStock` - 1) x 100 + `minimumPercent`. `category.desiredStock` is the restocking target, in bottles.',
    responses: { 200: z.array(Shortage) },
  }),
  async (_req: AuthRequest, res: Response) => {
    const categories = await prisma.category.findMany({
      include: {
        bottles: {
          select: {
            id: true,
            name: true,
            capacityMl: true,
            remainingPercent: true,
            openedAt: true,
            location: true,
          },
          // Empty bottles first: they are the ones to replace.
          orderBy: [{ remainingPercent: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        },
        categoryType: true,
      },
    });

    const shortCategories = categories.filter(
      (category) => stockPercent(category.bottles) < requiredPercent(category),
    );
    const cocktails = await cocktailsUsingCategories(shortCategories.map(({ id }) => id));

    res.json(
      shortCategories.map((category) => ({
        category: parseNameTranslations({
          id: category.id,
          name: category.name,
          nameTranslations: category.nameTranslations,
          type: category.type,
          categoryType: category.categoryType,
          desiredStock: category.desiredStock,
          minimumPercent: category.minimumPercent,
        }),
        totalPercent: stockPercent(category.bottles),
        requiredPercent: requiredPercent(category),
        totalUsable: category.bottles.filter((bottle) => bottle.remainingPercent > 0).length,
        // Always true: the list keeps only the categories short of stock.
        isShortage: true,
        bottles: category.bottles,
        cocktails: cocktails.get(category.id) ?? [],
      })),
    );
  },
);

export default router;
