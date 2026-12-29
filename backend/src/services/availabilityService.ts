import { parallelReads } from './parallelReads';
import { PrismaClient } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { BadRequestError, NotFoundError } from '../errors';
import type { EveningPlan, EveningSimulation } from '../validation/availability';
import { parseTranslations, type StoredTranslations } from '../utils/translations';

/** A resource that allows this many servings or fewer is reported as running low. */
export const LOW_STOCK_THRESHOLD = 3;

/**
 * `maxServings` when no measured resource limits the cocktail (free ingredients, pieces only).
 * A measured stock can reach it too: `unlimitedServings` tells them apart, and the number only
 * stays for the clients that do not read that field.
 */
export const UNLIMITED_SERVINGS = 999;

// Absorbs binary float error: 3 × 0.6 ml is 1.7999999999999998, not 1.8.
const FLOAT_TOLERANCE = 1e-9;

/** A name the frontend localizes: `nameTranslations` is null when the row has none (bottles never do). */
export interface LocalizedName {
  name: string;
  nameTranslations: StoredTranslations | null;
}

/**
 * Why a line is missing, so the admin knows what to do:
 * - `noBottle`: its category has no bottle at all;
 * - `emptyBottles`: its bottle, or every bottle of its category, is empty;
 * - `unavailable`: its free ingredient is marked unavailable;
 * - `notEnough`: what is left is less than one serving.
 */
export type MissingReason = 'noBottle' | 'emptyBottles' | 'unavailable' | 'notEnough';

export interface IngredientAvailability extends LocalizedName {
  cocktailIngredientId: number;
  sourceType: string;
  /** Id of the bottle, category or ingredient the line names; null for an orphan line. */
  sourceId: number | null;
  /** The source is gone or unreadable: `name` is empty and the frontend shows a placeholder. */
  orphan: boolean;
  icon: string | null;
  quantity: number;
  unit: string;
  isAvailable: boolean;
  /** Servings this line's resource allows; null when unlimited or not measured. */
  availableCount: number | null;
  /** Why the line is missing; null when it is available, and for an orphan line. */
  missingReason: MissingReason | null;
  /** `emptyBottles` on a CATEGORY line: the names of its empty bottles. Empty otherwise. */
  emptyBottleNames: string[];
  /** CATEGORY lines with preferred bottles only: at least one still in the category is not empty. */
  preferredAvailable?: boolean;
}

/** A resource that allows only a few servings; the frontend words the warning in the interface language. */
export interface LowStockResource extends LocalizedName {
  sourceType: 'BOTTLE' | 'CATEGORY';
  sourceId: number;
  servings: number;
}

/**
 * What the stock allows, whatever the manual switch. The lines to flag as
 * missing are the `ingredients` whose `isAvailable` is false.
 */
export interface StockAvailability {
  cocktailId: number;
  /** The recipe has at least one line, and every line has stock. */
  isAvailable: boolean;
  maxServings: number;
  /** Available, and no measured resource limits the servings. */
  unlimitedServings: boolean;
  ingredients: IngredientAvailability[];
  lowStock: LowStockResource[];
}

export interface CocktailAvailability extends StockAvailability {
  /** The manual switch of the admin (`Cocktail.isAvailable`). */
  offered: boolean;
  /** What guests see on the menus: offered, and at least one serving in stock. */
  availableToGuests: boolean;
}

/** One recipe line, as the calculation needs it (no Prisma type, so tests build it by hand). */
export interface RecipeLine {
  id: number;
  sourceType: string;
  quantity: number;
  unit: {
    abbreviation: string;
    abbreviationTranslations?: string | null;
    conversionFactorToMl: number | null;
  };
  bottleId: number | null;
  categoryId: number | null;
  ingredientId: number | null;
  preferredBottleIds: number[];
}

export interface StockBottle {
  id: number;
  name: string;
  categoryId: number;
  capacityMl: number;
  remainingPercent: number;
}

export interface StockCategory extends LocalizedName {
  id: number;
}

export interface StockIngredient extends LocalizedName {
  id: number;
  icon: string | null;
  isAvailable: boolean;
}

/** The whole stock, indexed by id, loaded once per calculation. */
export interface StockSnapshot {
  bottles: Map<number, StockBottle>;
  bottleIdsByCategory: Map<number, number[]>;
  categories: Map<number, StockCategory>;
  ingredients: Map<number, StockIngredient>;
}

/** A cocktail as the calculation needs it: the manual switch and the recipe. */
export interface CocktailRecipe {
  offered: boolean;
  lines: RecipeLine[];
}

/** The recipes of the requested cocktails, keyed by cocktail id, and the stock they draw from. */
export interface AvailabilityData {
  recipes: Map<number, CocktailRecipe>;
  stock: StockSnapshot;
}

export type AvailabilityDb = Pick<PrismaClient, 'bottle' | 'category' | 'ingredient' | 'cocktail'>;

/** A bottle or a category: the stock that every line naming it shares. */
interface VolumeResource extends LocalizedName {
  key: string;
  sourceType: 'BOTTLE' | 'CATEGORY';
  sourceId: number;
  availableMl: number;
  /** At least one non-empty bottle: enough for a line whose unit has no ml equivalent. */
  hasStock: boolean;
  /** The bottles of the resource, empty ones included (a category may have none). */
  bottles: StockBottle[];
}

/**
 * `orphan`: a known source type whose source is gone. Its key was set to NULL
 * when the source was deleted before v1.8.0 (the admin form shows "--" and
 * C-21 keeps the line), or it names a row that no longer exists.
 * `invalid`: an unknown source type.
 */
type LineResolution =
  | { kind: 'invalid' }
  | { kind: 'orphan' }
  | { kind: 'ingredient'; ingredient: StockIngredient }
  | { kind: 'volume'; resource: VolumeResource; requiredMl: number | null };

/** The volume one serving takes from a resource, all the lines that name it included. */
interface ResourceDemand {
  resource: VolumeResource;
  requiredMl: number;
}

interface ResourceUsage extends ResourceDemand {
  servings: number;
}

function isNotEmpty(bottle: StockBottle): boolean {
  return bottle.remainingPercent > 0;
}

function remainingMl(bottle: StockBottle): number {
  return (bottle.capacityMl * bottle.remainingPercent) / 100;
}

function bottleKey(bottleId: number): string {
  return `bottle:${bottleId}`;
}

function bottleResource(bottle: StockBottle): VolumeResource {
  return {
    key: bottleKey(bottle.id),
    sourceType: 'BOTTLE',
    sourceId: bottle.id,
    name: bottle.name,
    nameTranslations: null,
    availableMl: remainingMl(bottle),
    hasStock: isNotEmpty(bottle),
    bottles: [bottle],
  };
}

function bottlesOf(categoryId: number, stock: StockSnapshot): StockBottle[] {
  const bottleIds = stock.bottleIdsByCategory.get(categoryId) ?? [];
  return bottleIds
    .map((bottleId) => stock.bottles.get(bottleId))
    .filter((bottle): bottle is StockBottle => bottle !== undefined);
}

// Every non-empty bottle of the category counts, preferred or not (decision of
// 2026-10-08), and so does one that a recipe also names on a BOTTLE line:
// `servingDemandMl` then adds what that line takes.
function categoryResource(category: StockCategory, stock: StockSnapshot): VolumeResource {
  const bottles = bottlesOf(category.id, stock);
  const nonEmptyBottles = bottles.filter(isNotEmpty);
  return {
    key: `category:${category.id}`,
    sourceType: 'CATEGORY',
    sourceId: category.id,
    name: category.name,
    nameTranslations: category.nameTranslations,
    availableMl: nonEmptyBottles.reduce((sum, bottle) => sum + remainingMl(bottle), 0),
    hasStock: nonEmptyBottles.length > 0,
    bottles,
  };
}

/**
 * Volume one serving of the line takes, from the unit's own conversion factor.
 * Null when the unit has no ml equivalent (piece, gram, slice…): such a line
 * only needs the resource to have some stock.
 */
function requiredMlOf(line: RecipeLine): number | null {
  const factor = line.unit.conversionFactorToMl;
  if (factor === null || factor <= 0) return null;
  const requiredMl = line.quantity * factor;
  return requiredMl > 0 ? requiredMl : null;
}

function findSource<T>(rows: Map<number, T>, sourceId: number | null): T | undefined {
  return sourceId === null ? undefined : rows.get(sourceId);
}

function resolveLine(line: RecipeLine, stock: StockSnapshot): LineResolution {
  if (line.sourceType === 'INGREDIENT') {
    const ingredient = findSource(stock.ingredients, line.ingredientId);
    if (!ingredient) return { kind: 'orphan' };
    return { kind: 'ingredient', ingredient };
  }
  if (line.sourceType === 'BOTTLE') {
    const bottle = findSource(stock.bottles, line.bottleId);
    if (!bottle) return { kind: 'orphan' };
    return { kind: 'volume', resource: bottleResource(bottle), requiredMl: requiredMlOf(line) };
  }
  if (line.sourceType === 'CATEGORY') {
    const category = findSource(stock.categories, line.categoryId);
    if (!category) return { kind: 'orphan' };
    return {
      kind: 'volume',
      resource: categoryResource(category, stock),
      requiredMl: requiredMlOf(line),
    };
  }
  return { kind: 'invalid' };
}

function sumDemands(resolutions: LineResolution[]): Map<string, ResourceDemand> {
  const demands = new Map<string, ResourceDemand>();
  for (const resolution of resolutions) {
    if (resolution.kind !== 'volume' || resolution.requiredMl === null) continue;
    const { resource, requiredMl } = resolution;
    const previousMl = demands.get(resource.key)?.requiredMl ?? 0;
    demands.set(resource.key, { resource, requiredMl: previousMl + requiredMl });
  }
  return demands;
}

/**
 * Volume one serving takes from the stock of the resource. For a category, the lines that name
 * one of its bottles draw on the same stock as its own lines, so both add up.
 */
function servingDemandMl(
  { resource, requiredMl }: ResourceDemand,
  demands: Map<string, ResourceDemand>,
): number {
  if (resource.sourceType === 'BOTTLE') return requiredMl;
  return resource.bottles.reduce(
    (sum, bottle) => sum + (demands.get(bottleKey(bottle.id))?.requiredMl ?? 0),
    requiredMl,
  );
}

/**
 * Servings each measured resource allows. The volumes of all the lines that
 * share a resource add up first: two 40 ml lines on a 100 ml bottle make one
 * serving, not two.
 *
 * Decision of 2026-12-23, which replaces the approximation of C-08: 30 ml of a
 * bottle and 30 ml of its category take 60 ml when that bottle is the only one.
 * The bottle keeps its own limit, as another one can only replace it on the
 * CATEGORY line.
 */
function computeResourceUsages(resolutions: LineResolution[]): Map<string, ResourceUsage> {
  const demands = sumDemands(resolutions);
  const usages = new Map<string, ResourceUsage>();
  for (const [key, demand] of demands) {
    const { resource } = demand;
    const requiredMl = servingDemandMl(demand, demands);
    const servings = Math.floor(resource.availableMl / requiredMl + FLOAT_TOLERANCE);
    usages.set(key, { resource, requiredMl, servings });
  }
  return usages;
}

type EveningCheck = EveningSimulation['checks'][number];

// Free-form recipe quantities and conversion factors may overflow when scaled or summed.
// JSON would silently replace the resulting Infinity with null.
function checkEveningAmount(amount: number): void {
  if (!Number.isFinite(amount)) throw new BadRequestError('errors.eveningAmountTooLarge');
}

function checkEveningLine(
  cocktailId: number,
  line: RecipeLine,
  resolution: LineResolution,
): EveningCheck | null {
  if (resolution.kind === 'volume' && resolution.requiredMl !== null) return null;
  const details = {
    cocktailId,
    cocktailIngredientId: line.id,
    quantity: line.quantity,
    unit: line.unit.abbreviation,
    abbreviationTranslations: parseTranslations(line.unit.abbreviationTranslations),
  };
  if (resolution.kind === 'volume') {
    const { name, nameTranslations, hasStock, sourceType, sourceId } = resolution.resource;
    return {
      ...details,
      name,
      nameTranslations,
      ...(sourceType === 'BOTTLE' && { bottleId: sourceId }),
      reason: hasStock ? 'unmeasured' : 'noStock',
    };
  }
  if (resolution.kind === 'ingredient') {
    const { name, nameTranslations, isAvailable } = resolution.ingredient;
    return {
      ...details,
      name,
      nameTranslations,
      reason: isAvailable ? 'ingredient' : 'unavailable',
    };
  }
  return { ...details, name: '', nameTranslations: null, reason: 'unknownSource' };
}

/** Treat the whole evening as one serving so shared resources are compared only after scaling. */
export function computeEvening(
  { recipes }: EveningPlan,
  data: AvailabilityData,
): EveningSimulation {
  const resolutions: LineResolution[] = [];
  const checks: EveningCheck[] = [];
  for (const { cocktailId, glasses } of recipes) {
    const recipe = data.recipes.get(cocktailId);
    if (!recipe) throw new NotFoundError('errors.missingEveningRecipe');
    if (!recipe.lines.length) checks.push({ cocktailId, reason: 'emptyRecipe' });
    for (const line of recipe.lines) {
      const scaled = { ...line, quantity: line.quantity * glasses };
      checkEveningAmount(scaled.quantity);
      const resolution = resolveLine(scaled, data.stock);
      const check = checkEveningLine(cocktailId, scaled, resolution);
      if (check) checks.push(check);
      else resolutions.push(resolution);
    }
  }

  const usages = computeResourceUsages(resolutions);
  const volumes = Array.from(usages.values(), ({ resource, requiredMl, servings }) => {
    checkEveningAmount(requiredMl);
    const { sourceType, sourceId, name, nameTranslations, availableMl } = resource;
    // Keep the same floating-point tolerance as the serving count.
    const missingMl = servings > 0 ? 0 : requiredMl - availableMl;
    return { sourceType, sourceId, name, nameTranslations, requiredMl, availableMl, missingMl };
  });
  return {
    feasible: checks.length === 0 && volumes.every(({ missingMl }) => missingMl === 0),
    volumes,
    checks,
  };
}

export async function simulateEvening(plan: EveningPlan): Promise<EveningSimulation> {
  const ids = plan.recipes.map(({ cocktailId }) => cocktailId);
  if (new Set(ids).size !== ids.length) throw new BadRequestError('errors.duplicateEveningRecipe');
  return computeEvening(plan, await loadStock(prisma, ids, { translateUnits: true }));
}

// A preferred bottle moved to another category keeps its link to the line, for the day it
// comes back, but cannot serve it meanwhile (C-75).
function hasNonEmptyPreferredBottle(line: RecipeLine, stock: StockSnapshot): boolean {
  return line.preferredBottleIds.some((bottleId) => {
    const bottle = stock.bottles.get(bottleId);
    return bottle !== undefined && bottle.categoryId === line.categoryId && isNotEmpty(bottle);
  });
}

/** Why a resource cannot serve its lines: no bottle at all, only empty ones, or too little left. */
function volumeMissingReason(resource: VolumeResource): MissingReason {
  if (resource.bottles.length === 0) return 'noBottle';
  return resource.hasStock ? 'notEnough' : 'emptyBottles';
}

/** The empty bottles a CATEGORY line names in its warning; a BOTTLE line is its own bottle. */
function emptyBottleNamesOf(resource: VolumeResource, reason: MissingReason | null): string[] {
  if (resource.sourceType !== 'CATEGORY' || reason !== 'emptyBottles') return [];
  return resource.bottles.map((bottle) => bottle.name);
}

function describeLine(
  line: RecipeLine,
  resolution: LineResolution,
  usages: Map<string, ResourceUsage>,
): IngredientAvailability {
  const base: IngredientAvailability = {
    cocktailIngredientId: line.id,
    sourceType: line.sourceType,
    sourceId: null,
    name: '',
    nameTranslations: null,
    orphan: false,
    icon: null,
    quantity: line.quantity,
    unit: line.unit.abbreviation,
    isAvailable: false,
    availableCount: null,
    missingReason: null,
    emptyBottleNames: [],
  };

  if (resolution.kind === 'invalid' || resolution.kind === 'orphan') {
    return { ...base, orphan: true };
  }

  if (resolution.kind === 'ingredient') {
    const { id, name, nameTranslations, icon, isAvailable } = resolution.ingredient;
    return {
      ...base,
      sourceId: id,
      name,
      nameTranslations,
      icon,
      isAvailable,
      availableCount: isAvailable ? null : 0,
      missingReason: isAvailable ? null : 'unavailable',
    };
  }

  const { resource } = resolution;
  const usage = usages.get(resource.key);
  // No line measures this resource: having some stock is enough
  const isAvailable = usage ? usage.servings > 0 : resource.hasStock;
  const unmeasuredCount = isAvailable ? null : 0;
  const missingReason = isAvailable ? null : volumeMissingReason(resource);
  return {
    ...base,
    sourceId: resource.sourceId,
    name: resource.name,
    nameTranslations: resource.nameTranslations,
    isAvailable,
    availableCount: usage ? usage.servings : unmeasuredCount,
    missingReason,
    emptyBottleNames: emptyBottleNamesOf(resource, missingReason),
  };
}

function lowStockResources(usages: Map<string, ResourceUsage>): LowStockResource[] {
  return [...usages.values()]
    .filter(({ servings }) => servings > 0 && servings <= LOW_STOCK_THRESHOLD)
    .map(({ resource, servings }) => ({
      sourceType: resource.sourceType,
      sourceId: resource.sourceId,
      name: resource.name,
      nameTranslations: resource.nameTranslations,
      servings,
    }));
}

/**
 * How many servings of a cocktail the stock allows. Pure: every input is
 * already loaded, so the same code serves one cocktail or all of them.
 */
export function computeAvailability(
  cocktailId: number,
  lines: RecipeLine[],
  stock: StockSnapshot,
): StockAvailability {
  const resolutions = lines.map((line) => resolveLine(line, stock));
  const usages = computeResourceUsages(resolutions);

  const ingredients = lines.map((line, index) => {
    const availability = describeLine(line, resolutions[index], usages);
    // Decision of 2026-10-08: preferred bottles never limit the servings, the
    // admin only gets a warning when none of them is left.
    if (line.sourceType === 'CATEGORY' && line.preferredBottleIds.length > 0) {
      availability.preferredAvailable = hasNonEmptyPreferredBottle(line, stock);
    }
    return availability;
  });

  // Decision of 2026-10-11: an orphan line stays unavailable and listed as
  // missing, so the admin still sees it, but it no longer makes the
  // cocktail unavailable: nothing is missing from the stock.
  // An empty recipe makes nothing (E-66), where `every` alone would answer yes.
  const isAvailable =
    lines.length > 0 &&
    ingredients.every(
      (ingredient, index) => ingredient.isAvailable || resolutions[index].kind === 'orphan',
    );
  const resourceServings = [...usages.values()].map(({ servings }) => servings);
  const isMeasured = resourceServings.length > 0;
  const stockServings = isMeasured ? Math.min(...resourceServings) : UNLIMITED_SERVINGS;

  return {
    cocktailId,
    isAvailable,
    maxServings: isAvailable ? stockServings : 0,
    unlimitedServings: isAvailable && !isMeasured,
    ingredients,
    lowStock: lowStockResources(usages),
  };
}

/**
 * Adds the manual switch to what the stock allows. Decision of 2026-10-08:
 * guests see a cocktail as available only when the switch is on AND the stock
 * allows one serving. The admin pages and the public routes share this rule.
 */
export function withManualSwitch(
  availability: StockAvailability,
  offered: boolean,
): CocktailAvailability {
  return {
    ...availability,
    offered,
    availableToGuests: offered && availability.maxServings > 0,
  };
}

/** Indexes the loaded rows by id, and the bottles by category. */
export function buildStockSnapshot(
  bottles: StockBottle[],
  categories: StockCategory[],
  ingredients: StockIngredient[],
): StockSnapshot {
  const bottleIdsByCategory = new Map<number, number[]>();
  for (const bottle of bottles) {
    const categoryBottleIds = bottleIdsByCategory.get(bottle.categoryId) ?? [];
    categoryBottleIds.push(bottle.id);
    bottleIdsByCategory.set(bottle.categoryId, categoryBottleIds);
  }
  return {
    bottles: new Map(bottles.map((bottle) => [bottle.id, bottle])),
    bottleIdsByCategory,
    categories: new Map(categories.map((category) => [category.id, category])),
    ingredients: new Map(ingredients.map((ingredient) => [ingredient.id, ingredient])),
  };
}

/**
 * Loads the stock and the recipes of the given cocktails (all of them when
 * `cocktailIds` is omitted) in a fixed number of queries, whatever the number
 * of cocktails.
 */
export async function loadStock(
  db: AvailabilityDb = prisma,
  cocktailIds?: number[],
  { translateUnits = false } = {},
): Promise<AvailabilityData> {
  const [bottles, categories, ingredients, cocktails] = await parallelReads([
    db.bottle.findMany({
      select: { id: true, name: true, categoryId: true, capacityMl: true, remainingPercent: true },
    }),
    db.category.findMany({ select: { id: true, name: true, nameTranslations: true } }),
    db.ingredient.findMany({
      select: { id: true, name: true, nameTranslations: true, icon: true, isAvailable: true },
    }),
    db.cocktail.findMany({
      where: cocktailIds === undefined ? {} : { id: { in: cocktailIds } },
      select: {
        id: true,
        isAvailable: true,
        ingredients: {
          select: {
            id: true,
            sourceType: true,
            quantity: true,
            bottleId: true,
            categoryId: true,
            ingredientId: true,
            unit: {
              select: {
                abbreviation: true,
                abbreviationTranslations: translateUnits,
                conversionFactorToMl: true,
              },
            },
            preferredBottles: { select: { bottleId: true } },
          },
          orderBy: { position: 'asc' },
        },
      },
    }),
  ]);

  const recipes = new Map<number, CocktailRecipe>(
    cocktails.map((cocktail) => [
      cocktail.id,
      {
        offered: cocktail.isAvailable,
        lines: cocktail.ingredients.map(({ preferredBottles, ...line }) => ({
          ...line,
          preferredBottleIds: preferredBottles.map(({ bottleId }) => bottleId),
        })),
      },
    ]),
  );
  const withParsedNames = <T extends { nameTranslations: string | null }>(row: T) => ({
    ...row,
    nameTranslations: parseTranslations(row.nameTranslations),
  });
  const stock = buildStockSnapshot(
    bottles,
    categories.map(withParsedNames),
    ingredients.map(withParsedNames),
  );
  return { recipes, stock };
}

/** Availability of the given cocktails (all of them when `cocktailIds` is omitted), keyed by cocktail id. */
export async function calculateAvailabilities(
  db: AvailabilityDb = prisma,
  cocktailIds?: number[],
): Promise<Map<number, CocktailAvailability>> {
  // A bottle menu (apéritifs, digestifs) has no cocktail: skip the stock load
  if (cocktailIds?.length === 0) return new Map();
  const { recipes, stock } = await loadStock(db, cocktailIds);
  const availabilities = new Map<number, CocktailAvailability>();
  for (const [cocktailId, { offered, lines }] of recipes) {
    const stockAvailability = computeAvailability(cocktailId, lines, stock);
    availabilities.set(cocktailId, withManualSwitch(stockAvailability, offered));
  }
  return availabilities;
}

export async function calculateCocktailAvailability(
  cocktailId: number,
  db: AvailabilityDb = prisma,
): Promise<CocktailAvailability> {
  const availability = (await calculateAvailabilities(db, [cocktailId])).get(cocktailId);
  if (!availability) throw new NotFoundError();
  return availability;
}

export async function calculateAllCocktailsAvailability(
  db: AvailabilityDb = prisma,
): Promise<Record<number, CocktailAvailability>> {
  return Object.fromEntries(await calculateAvailabilities(db));
}
