import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { ConflictError } from '../../errors';
import { parseTranslations } from '../../utils/translations';
import type { MissingExportSources } from '../../validation/cocktailImport';
import { buildPublicCocktailSelect } from './includes';

/**
 * Portable JSON format of a cocktail (version 1), read back by the import.
 *
 * The admin export and the public one share this builder and the public select:
 * for a given cocktail they only differ by the private fields (notes and preferred
 * bottles), which a guest never gets. Inventory data such as a category's desired
 * stock is not part of the format; the import still accepts it in older files.
 *
 * A recipe with a line whose source is gone is not exported: the import would refuse the file.
 */

export const COCKTAIL_EXPORT_VERSION = 1;

export interface ExportOptions {
  /** Adds the notes and the preferred bottles: for a verified admin only. */
  includePrivate: boolean;
}

type Translations = string | null;

interface ExportedCategory {
  name: string;
  type: string;
  nameTranslations: Translations;
}

interface ExportedBottle {
  name: string;
  category: ExportedCategory;
}

interface ExportedLine {
  sourceType: string;
  quantity: number;
  position: number;
  unit: {
    name: string;
    abbreviation: string;
    conversionFactorToMl: number | null;
    nameTranslations: Translations;
  };
  bottle: ExportedBottle | null;
  category: ExportedCategory | null;
  ingredient: { name: string; icon: string | null; nameTranslations: Translations } | null;
  preferredBottles?: { bottle: ExportedBottle }[];
}

/** The fields of a cocktail the export reads, as loaded with the public select. */
export interface ExportedCocktail {
  name: string;
  description: string | null;
  notes?: string | null;
  tags: string;
  ingredients: ExportedLine[];
  instructions: { stepNumber: number; text: string }[];
}

function splitTags(tags: string): string[] {
  return tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

// The name of the line's source and what the import needs to create it again
function describeSource(line: ExportedLine): {
  sourceName: string;
  sourceDetail: Record<string, unknown>;
} {
  if (line.sourceType === 'BOTTLE' && line.bottle) {
    const { category } = line.bottle;
    return {
      sourceName: line.bottle.name,
      sourceDetail: {
        categoryName: category.name,
        categoryType: category.type,
        categoryNameTranslations: parseTranslations(category.nameTranslations),
      },
    };
  }
  if (line.sourceType === 'CATEGORY' && line.category) {
    return {
      sourceName: line.category.name,
      sourceDetail: {
        type: line.category.type,
        nameTranslations: parseTranslations(line.category.nameTranslations),
      },
    };
  }
  if (line.sourceType === 'INGREDIENT' && line.ingredient) {
    return {
      sourceName: line.ingredient.name,
      sourceDetail: {
        icon: line.ingredient.icon || null,
        nameTranslations: parseTranslations(line.ingredient.nameTranslations),
      },
    };
  }
  // `refuseMissingSources` runs before any export: a file never carries a made-up source
  throw new Error(`Recipe line without its ${line.sourceType} source`);
}

function exportLine(line: ExportedLine, { includePrivate }: ExportOptions) {
  return {
    sourceType: line.sourceType,
    ...describeSource(line),
    quantity: line.quantity,
    unit: {
      name: line.unit.name,
      abbreviation: line.unit.abbreviation,
      conversionFactorToMl: line.unit.conversionFactorToMl,
      nameTranslations: parseTranslations(line.unit.nameTranslations),
    },
    position: line.position,
    ...(includePrivate && {
      preferredBottles: (line.preferredBottles ?? []).map(({ bottle }) => ({
        name: bottle.name,
        categoryName: bottle.category.name,
      })),
    }),
  };
}

export function buildCocktailExport(cocktail: ExportedCocktail, options: ExportOptions) {
  return {
    version: COCKTAIL_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    cocktail: {
      name: cocktail.name,
      description: cocktail.description || null,
      ...(options.includePrivate && { notes: cocktail.notes || null }),
      tags: splitTags(cocktail.tags),
      ingredients: cocktail.ingredients.map((line) => exportLine(line, options)),
      instructions: cocktail.instructions.map(({ stepNumber, text }) => ({ stepNumber, text })),
    },
  };
}

/**
 * Name of the downloaded file: accents are kept as their base letter
 * ("Piña Colada" gives cocktail-pina-colada.json). A name with no latin letter
 * or digit falls back on the id.
 */
export function exportFilename(name: string, id: number): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `cocktail-${slug || id}.json`;
}

export interface CocktailExportFile {
  filename: string;
  payload: ReturnType<typeof buildCocktailExport>;
}

function hasSource(line: ExportedLine): boolean {
  switch (line.sourceType) {
    case 'BOTTLE':
      return line.bottle !== null;
    case 'CATEGORY':
      return line.category !== null;
    case 'INGREDIENT':
      return line.ingredient !== null;
    default:
      return false;
  }
}

type LoadedCocktail = ExportedCocktail & { id: number };

/**
 * Recipes stored before v1.8.0 may hold lines whose source was deleted. The file could not name
 * it, so the import would refuse the whole recipe: the admin repairs those lines first. A guest
 * only learns that the export is not possible, as nothing in the answer would help them.
 */
function refuseMissingSources(cocktails: LoadedCocktail[], { includePrivate }: ExportOptions) {
  const incomplete = cocktails.flatMap(({ id, name, ingredients }) => {
    const lines = ingredients.flatMap((line, index) =>
      hasSource(line)
        ? []
        : [
            {
              line: index,
              sourceType: line.sourceType,
              quantity: line.quantity,
              unitAbbreviation: line.unit.abbreviation,
            },
          ],
    );
    return lines.length > 0 ? [{ id, name, lines }] : [];
  });
  if (incomplete.length === 0) return;
  if (!includePrivate) throw new ConflictError('errors.exportUnavailable');
  const details: MissingExportSources = { cocktails: incomplete };
  throw new ConflictError('errors.exportMissingSource', details);
}

function toExportFile(cocktail: LoadedCocktail, options: ExportOptions): CocktailExportFile {
  return {
    filename: exportFilename(cocktail.name, cocktail.id),
    payload: buildCocktailExport(cocktail, options),
  };
}

/**
 * Loads the first cocktail matching `where` and builds its export, or null when none matches.
 * Throws a 409 when a line lost its source.
 */
export async function exportCocktail(
  where: Prisma.CocktailWhereInput,
  options: ExportOptions,
): Promise<CocktailExportFile | null> {
  const cocktail = await prisma.cocktail.findFirst({
    where,
    select: buildPublicCocktailSelect(options.includePrivate),
  });
  if (!cocktail) return null;
  refuseMissingSources([cocktail], options);
  return toExportFile(cocktail, options);
}

/**
 * Builds the export of each cocktail of `ids` with one query, in the order of `ids`:
 * the files are the ones `exportCocktail` gives one by one. Returns null when one of
 * the cocktails does not exist, so that a batch is exported whole or not at all. Throws a 409
 * naming every recipe to repair when lines lost their source.
 */
export async function exportCocktails(
  ids: number[],
  options: ExportOptions,
): Promise<CocktailExportFile[] | null> {
  const cocktails = await prisma.cocktail.findMany({
    where: { id: { in: ids } },
    select: buildPublicCocktailSelect(options.includePrivate),
  });
  const cocktailsById = new Map(cocktails.map((cocktail) => [cocktail.id, cocktail]));
  const ordered: LoadedCocktail[] = [];
  for (const id of ids) {
    const cocktail = cocktailsById.get(id);
    if (!cocktail) return null;
    ordered.push(cocktail);
  }
  refuseMissingSources(ordered, options);
  return ordered.map((cocktail) => toExportFile(cocktail, options));
}
