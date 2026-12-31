import type {
  ApiToken,
  Bottle,
  Category,
  CategoryListItem,
  CategoryType,
  CategoryTypeListItem,
  Cocktail,
  CocktailIngredient,
  CocktailAvailability,
  CocktailDetail,
  ImportPreviewResponse,
  Ingredient,
  IngredientAvailability,
  IngredientListItem,
  LowStockResource,
  MenuBottle,
  MenuCocktail,
  MenuDetail,
  MenuSection,
  PublicCategory,
  PublicCocktail,
  PublicMenu,
  PublicMenuBottle,
  PublicMenuCocktail,
  MenuOverview,
  MenuSummary,
  Shortage,
  ShortageBottle,
  SiteSettings,
  AdminSiteSettings,
  Unit,
  UnitListItem,
} from '../types';
import { CATEGORY_TYPE_COLORS } from '../utils/colors';

/**
 * Typed builders for API payloads. Each one returns a complete entity with
 * realistic defaults and takes partial overrides; ids grow per entity so two
 * built objects never share one. No type assertion here: when a type of
 * `types/index.ts` or of the generated contracts changes, this file stops compiling.
 *
 * The admin routes and the public ones send different shapes: `buildPublic*` builds the
 * public ones (no inventory data, `available` on cocktails).
 */

const CREATED_AT = '2026-01-15T10:00:00.000Z';

type Entity =
  | 'apiToken'
  | 'bottle'
  | 'category'
  | 'categoryType'
  | 'cocktail'
  | 'cocktailIngredient'
  | 'ingredient'
  | 'menu'
  | 'menuBottle'
  | 'menuCocktail'
  | 'menuSection'
  | 'unit';

const counters = new Map<Entity, number>();

function nextId(entity: Entity): number {
  const id = (counters.get(entity) ?? 0) + 1;
  counters.set(entity, id);
  return id;
}

/** Restarts every id sequence: run after each test so ids do not depend on test order. */
export function resetFactories(): void {
  counters.clear();
}

/**
 * Realistic name for the n-th entity. Past the end of the pool the names
 * repeat with a number, so two built entities never share a name either.
 */
function nameFor(pool: readonly string[], id: number): string {
  const name = pool[(id - 1) % pool.length]!;
  return id > pool.length ? `${name} ${id}` : name;
}

const CATEGORY_TYPE_NAMES: readonly string[] = ['SPIRIT', 'SYRUP', 'SOFT', 'LIQUEUR'];
const CATEGORY_NAMES: readonly string[] = ['Gin', 'Vodka', 'Rhum blanc', 'Tequila', 'Whisky'];
const BOTTLE_NAMES: readonly string[] = [
  'Tanqueray',
  'Absolut',
  'Havana Club 3',
  'Olmeca',
  'Lagavulin 16',
];
const INGREDIENT_NAMES: readonly string[] = [
  'Citron vert',
  'Menthe',
  'Sucre de canne',
  'Glaçons',
  'Orange',
];
const COCKTAIL_NAMES: readonly string[] = [
  'Mojito',
  'Negroni',
  'Daiquiri',
  'Margarita',
  'Old Fashioned',
];
const MENU_NAMES: readonly string[] = ['Carte d’été', 'Carte d’hiver', 'Soirée tiki'];
const SECTION_NAMES: readonly string[] = ['Classiques', 'Signatures', 'Sans alcool'];
const UNIT_DEFAULTS: readonly Pick<
  Unit,
  'name' | 'abbreviation' | 'conversionFactorToMl' | 'menuDisplay'
>[] = [
  { name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10, menuDisplay: 'ABBREVIATION' },
  { name: 'Millilitre', abbreviation: 'ml', conversionFactorToMl: 1, menuDisplay: 'ABBREVIATION' },
  { name: 'Trait', abbreviation: 'dash', conversionFactorToMl: 0.6, menuDisplay: 'ABBREVIATION' },
  { name: 'Feuille', abbreviation: 'feuille', conversionFactorToMl: null, menuDisplay: 'NAME' },
];
const UNIT_NAMES = UNIT_DEFAULTS.map((unit) => unit.name);

function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function buildCategoryType(overrides: Partial<CategoryType> = {}): CategoryType {
  // The name is what identifies a category type: like an id, a given name uses up no number.
  const index = overrides.name === undefined ? nextId('categoryType') : 1;
  return {
    name: nameFor(CATEGORY_TYPE_NAMES, index),
    nameTranslations: null,
    color: CATEGORY_TYPE_COLORS[(index - 1) % CATEGORY_TYPE_COLORS.length]!,
    ...overrides,
  };
}

/** A category type as the list of the categories page sends it, used by no category by default. */
export function buildCategoryTypeListItem(
  overrides: Partial<CategoryTypeListItem> = {},
): CategoryTypeListItem {
  return { ...buildCategoryType(overrides), _count: { categories: 0 }, ...overrides };
}

export function buildCategory(overrides: Partial<Category> = {}): Category {
  const id = overrides.id ?? nextId('category');
  return {
    name: nameFor(CATEGORY_NAMES, id),
    nameTranslations: null,
    type: 'SPIRIT',
    desiredStock: 1,
    minimumPercent: 30,
    createdAt: CREATED_AT,
    ...overrides,
    id,
  };
}

/** A category as the list of the categories page sends it, with its type and no bottle by default. */
export function buildCategoryListItem(overrides: Partial<CategoryListItem> = {}): CategoryListItem {
  const { categoryType, _count, usableBottleCount, ...categoryOverrides } = overrides;
  const category = buildCategory(categoryOverrides);
  const bottleCount = _count ?? { bottles: 0 };
  return {
    ...category,
    categoryType: categoryType ?? buildCategoryType({ name: category.type }),
    _count: bottleCount,
    // Every bottle is not empty unless the test says otherwise.
    usableBottleCount: usableBottleCount ?? bottleCount.bottles,
  };
}

/**
 * A bottle with its category: category 1 unless `category` or `categoryId` says otherwise.
 * Building that category uses up no category number.
 */
export function buildBottle(overrides: Partial<Bottle> = {}): Bottle {
  const id = overrides.id ?? nextId('bottle');
  const category = overrides.category ?? buildCategory({ id: overrides.categoryId ?? 1 });
  return {
    name: nameFor(BOTTLE_NAMES, id),
    categoryId: category.id,
    category,
    purchasePrice: 25,
    capacityMl: 700,
    remainingPercent: 100,
    openedAt: null,
    alcoholPercentage: 40,
    location: null,
    isApero: false,
    isDigestif: false,
    createdAt: CREATED_AT,
    ...overrides,
    id,
  };
}

export function buildIngredient(overrides: Partial<Ingredient> = {}): Ingredient {
  const id = overrides.id ?? nextId('ingredient');
  return {
    name: nameFor(INGREDIENT_NAMES, id),
    nameTranslations: null,
    icon: null,
    isAvailable: true,
    createdAt: CREATED_AT,
    ...overrides,
    id,
  };
}

/** An ingredient as the list of the ingredients page sends it, used by no cocktail by default. */
export function buildIngredientListItem(
  overrides: Partial<IngredientListItem> = {},
): IngredientListItem {
  const { cocktails, ...ingredientOverrides } = overrides;
  return { ...buildIngredient(ingredientOverrides), cocktails: cocktails ?? [] };
}

export function buildUnit(overrides: Partial<Unit> = {}): Unit {
  const id = overrides.id ?? nextId('unit');
  const unit = UNIT_DEFAULTS[(id - 1) % UNIT_DEFAULTS.length];
  return {
    name: nameFor(UNIT_NAMES, id),
    nameTranslations: null,
    abbreviation: unit!.abbreviation,
    conversionFactorToMl: unit!.conversionFactorToMl,
    menuDisplay: unit!.menuDisplay,
    pluralName: null,
    pluralNameTranslations: null,
    abbreviationTranslations: null,
    ...overrides,
    id,
  };
}

/** A unit as the list of the units page sends it, used by no cocktail by default. */
export function buildUnitListItem(overrides: Partial<UnitListItem> = {}): UnitListItem {
  const { cocktails, ...unitOverrides } = overrides;
  return { ...buildUnit(unitOverrides), cocktails: cocktails ?? [] };
}

/**
 * A line of a recipe, a free ingredient by default (2 of unit 1). Given an `id`,
 * the line and its ingredient share it unless `ingredient` says otherwise.
 * Building its unit uses up no unit number.
 */
export function buildCocktailIngredient(
  overrides: Partial<CocktailIngredient> = {},
): CocktailIngredient {
  const id = overrides.id ?? nextId('cocktailIngredient');
  const ingredient =
    overrides.ingredient === undefined ? buildIngredient({ id }) : overrides.ingredient;
  const unit = overrides.unit ?? buildUnit({ id: overrides.unitId ?? 1 });
  return {
    cocktailId: 1,
    quantity: 2,
    unitId: unit.id,
    unit,
    sourceType: 'INGREDIENT',
    bottleId: null,
    bottle: null,
    categoryId: null,
    category: null,
    ingredientId: ingredient?.id ?? null,
    ingredient,
    position: id,
    preferredBottles: [],
    ...overrides,
    id,
  };
}

export function buildCocktail(overrides: Partial<Cocktail> = {}): Cocktail {
  const id = overrides.id ?? nextId('cocktail');
  return {
    name: nameFor(COCKTAIL_NAMES, id),
    description: null,
    notes: null,
    imagePath: null,
    tags: '',
    isAvailable: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    recipeVersion: 'recipe-version',
    ingredients: [],
    instructions: [],
    ...overrides,
    id,
  };
}

/** A cocktail as GET /api/cocktails/:id sends it: with the menus that list it, none by default. */
export function buildCocktailDetail(overrides: Partial<CocktailDetail> = {}): CocktailDetail {
  const { menus = [], ...cocktail } = overrides;
  return { ...buildCocktail(cocktail), menus };
}

/** The stored fields of a published cocktail menu, named after the n-th menu unless `name` is given. */
function menuRowDefaults(id: number, name = nameFor(MENU_NAMES, id)) {
  return {
    name,
    description: null,
    slug: slugify(name),
    type: 'COCKTAILS' as const,
    isPublic: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

/** A menu as the admin's editor loads it, with its sections and items. */
export function buildMenu(overrides: Partial<MenuDetail> = {}): MenuDetail {
  const id = overrides.id ?? nextId('menu');
  return {
    ...menuRowDefaults(id, overrides.name),
    compositionVersion: 'version-1',
    sections: [],
    cocktails: [],
    bottles: [],
    ...overrides,
    id,
  };
}

export function buildMenuSection(overrides: Partial<MenuSection> = {}): MenuSection {
  const id = overrides.id ?? nextId('menuSection');
  return {
    menuId: 1,
    name: nameFor(SECTION_NAMES, id),
    position: id,
    ...overrides,
    id,
  };
}

/** The fields shared by the cocktails and the bottles of a menu, for the n-th entry. */
function menuEntryDefaults(id: number) {
  return { menuId: 1, menuSectionId: null, position: id, isHidden: false };
}

/**
 * A cocktail of a menu. `cocktail` overrides are merged into a built cocktail,
 * so `buildMenuCocktail({ cocktail: { name: 'Negroni' } })` is enough. Given an
 * `id`, the entry and its cocktail share it unless `cocktail.id` says otherwise.
 */
export function buildMenuCocktail(
  overrides: Partial<Omit<MenuCocktail, 'cocktail'>> & { cocktail?: Partial<Cocktail> } = {},
): MenuCocktail & { cocktail: Cocktail } {
  const { cocktail: cocktailOverrides, ...entryOverrides } = overrides;
  const id = entryOverrides.id ?? nextId('menuCocktail');
  const cocktail = buildCocktail({
    id: entryOverrides.id ?? cocktailOverrides?.id,
    ...cocktailOverrides,
  });
  return {
    ...menuEntryDefaults(id),
    cocktailId: cocktail.id,
    cocktail,
    ...entryOverrides,
    id,
  };
}

/**
 * A bottle of a menu, an apéritif by default. `bottle` overrides are merged
 * into a built bottle, and the ids are shared, like in `buildMenuCocktail`.
 */
export function buildMenuBottle(
  overrides: Partial<Omit<MenuBottle, 'bottle'>> & { bottle?: Partial<Bottle> } = {},
): MenuBottle & { bottle: Bottle } {
  const { bottle: bottleOverrides, ...entryOverrides } = overrides;
  const id = entryOverrides.id ?? nextId('menuBottle');
  const bottle = buildBottle({
    id: entryOverrides.id ?? bottleOverrides?.id,
    isApero: true,
    ...bottleOverrides,
  });
  return {
    ...menuEntryDefaults(id),
    bottleId: bottle.id,
    bottle,
    ...entryOverrides,
    id,
  };
}

/**
 * A cocktail as the public routes send it, available by default. Its recipe lines may be
 * built with `buildCocktailIngredient`: an admin line holds every field of a public one.
 */
export function buildPublicCocktail(overrides: Partial<PublicCocktail> = {}): PublicCocktail {
  const { name, description, imagePath, tags, isAvailable, ingredients, instructions, id } =
    buildCocktail({ id: overrides.id });
  return {
    id,
    name,
    description,
    imagePath,
    tags,
    isAvailable,
    available: true,
    ingredients,
    instructions,
    ...overrides,
  };
}

/** A cocktail of a public menu, built like `buildMenuCocktail`. */
export function buildPublicMenuCocktail(
  overrides: Partial<Omit<PublicMenuCocktail, 'cocktail'>> & {
    cocktail?: Partial<PublicCocktail>;
  } = {},
): PublicMenuCocktail {
  const { cocktail: cocktailOverrides, ...entryOverrides } = overrides;
  const id = entryOverrides.id ?? nextId('menuCocktail');
  const cocktail = buildPublicCocktail({
    id: entryOverrides.id ?? cocktailOverrides?.id,
    ...cocktailOverrides,
  });
  return {
    ...menuEntryDefaults(id),
    cocktailId: cocktail.id,
    cocktail,
    ...entryOverrides,
    id,
  };
}

function toPublicCategory({ id, name, nameTranslations, type }: Category): PublicCategory {
  return { id, name, nameTranslations, type };
}

/** A bottle of a public menu, without its inventory data, built like `buildMenuBottle`. */
export function buildPublicMenuBottle(
  overrides: Partial<Omit<PublicMenuBottle, 'bottle'>> & {
    bottle?: Partial<PublicMenuBottle['bottle']>;
  } = {},
): PublicMenuBottle {
  const { bottle: bottleOverrides, ...entryOverrides } = overrides;
  const id = entryOverrides.id ?? nextId('menuBottle');
  const built = buildBottle({ id: entryOverrides.id ?? bottleOverrides?.id });
  const category = bottleOverrides?.category ?? toPublicCategory(built.category);
  const bottle = {
    id: built.id,
    name: built.name,
    capacityMl: built.capacityMl,
    alcoholPercentage: built.alcoholPercentage,
    location: built.location,
    ...bottleOverrides,
    categoryId: bottleOverrides?.categoryId ?? category.id,
    category,
  };
  return {
    ...menuEntryDefaults(id),
    bottleId: bottle.id,
    bottle,
    ...entryOverrides,
    id,
  };
}

/** A published menu as GET /api/public/menus/:slug sends it, a cocktail menu by default. */
export function buildPublicMenu(overrides: Partial<PublicMenu> = {}): PublicMenu {
  const id = overrides.id ?? nextId('menu');
  return {
    ...menuRowDefaults(id, overrides.name),
    sections: [],
    cocktails: [],
    bottles: [],
    ...overrides,
    id,
  };
}

/** A published menu of the home page list, with its item counts. */
export function buildMenuSummary(overrides: Partial<MenuSummary> = {}): MenuSummary {
  const id = overrides.id ?? nextId('menu');
  return {
    ...menuRowDefaults(id, overrides.name),
    _count: { cocktails: 0, bottles: 0 },
    ...overrides,
    id,
  };
}

/** A menu of the admin list: every item counted, and the ones guests see (all of them by default). */
export function buildMenuOverview(overrides: Partial<MenuOverview> = {}): MenuOverview {
  const summary = buildMenuSummary(overrides);
  return { ...summary, visibleCount: summary._count, ...overrides, id: summary.id };
}

// References of the cocktail import preview, with the defaults the backend gives a recipe file
// that leaves a field out (services/cocktail/importReferences.ts)

type PreviewRef<Kind extends 'units' | 'categories' | 'bottles' | 'ingredients'> =
  ImportPreviewResponse[Kind][number]['ref'];

export function buildUnitRef(overrides: Partial<PreviewRef<'units'>> = {}): PreviewRef<'units'> {
  return { abbreviation: 'cl', nameTranslations: null, ...overrides };
}

export function buildCategoryRef(
  overrides: Partial<PreviewRef<'categories'>> = {},
): PreviewRef<'categories'> {
  return { name: 'Rhum', type: 'SPIRIT', desiredStock: 1, ...overrides };
}

export function buildBottleRef(
  overrides: Partial<PreviewRef<'bottles'>> = {},
): PreviewRef<'bottles'> {
  return {
    key: '0',
    line: 0,
    name: 'Havana 3',
    categoryName: 'Rhum',
    categoryType: 'SPIRIT',
    ...overrides,
  };
}

export function buildIngredientRef(
  overrides: Partial<PreviewRef<'ingredients'>> = {},
): PreviewRef<'ingredients'> {
  return { name: 'Citron vert', icon: null, nameTranslations: null, ...overrides };
}

/** A bottle as a shortage lists it: full and sealed unless the overrides say otherwise. */
export function buildShortageBottle(overrides: Partial<ShortageBottle> = {}): ShortageBottle {
  const { id, name, capacityMl, remainingPercent, openedAt, location } = buildBottle(overrides);
  return { id, name, capacityMl, remainingPercent, openedAt, location };
}

type ShortageCategory = Shortage['category'];

/**
 * A category under its desired stock, as listed by GET /api/shortages.
 * `category` overrides are merged into the default category.
 */
export function buildShortage(
  overrides: Partial<Omit<Shortage, 'category'>> & { category?: Partial<ShortageCategory> } = {},
): Shortage {
  const { category: categoryOverrides, ...shortageOverrides } = overrides;
  const { id, name, nameTranslations, type, desiredStock, minimumPercent } = buildCategory({
    desiredStock: 2,
  });
  const category: ShortageCategory = {
    id,
    name,
    nameTranslations,
    type,
    categoryType: buildCategoryType({ name: type, color: 'blue' }),
    desiredStock,
    minimumPercent,
    ...categoryOverrides,
  };
  return {
    category,
    totalPercent: 40,
    requiredPercent: 130,
    totalUsable: 1,
    isShortage: true,
    bottles: [buildShortageBottle({ remainingPercent: 40 })],
    cocktails: [],
    ...shortageOverrides,
  };
}

/**
 * A cocktail that can be served, offered to guests. Its recipe has one free
 * ingredient in stock, so that it is not taken for an empty recipe.
 */
export function buildAvailability(
  overrides: Partial<CocktailAvailability> = {},
): CocktailAvailability {
  return {
    cocktailId: 1,
    isAvailable: true,
    maxServings: 4,
    unlimitedServings: false,
    ingredients: [buildIngredientAvailability({ isAvailable: true, availableCount: null })],
    lowStock: [],
    offered: true,
    availableToGuests: true,
    ...overrides,
  };
}

/** A recipe line of an availability, missing by default: its free ingredient is marked unavailable. */
export function buildIngredientAvailability(
  overrides: Partial<IngredientAvailability> = {},
): IngredientAvailability {
  const isAvailable = overrides.isAvailable ?? false;
  return {
    cocktailIngredientId: nextId('cocktailIngredient'),
    sourceType: 'INGREDIENT',
    sourceId: 1,
    name: 'Bitters',
    nameTranslations: null,
    orphan: false,
    icon: null,
    quantity: 1,
    unit: 'cl',
    isAvailable,
    availableCount: isAvailable ? null : 0,
    missingReason: isAvailable ? null : 'unavailable',
    emptyBottleNames: [],
    ...overrides,
  };
}

/** A bottle with few servings left. */
export function buildLowStockResource(overrides: Partial<LowStockResource> = {}): LowStockResource {
  return {
    sourceType: 'BOTTLE',
    sourceId: 1,
    name: 'Chartreuse',
    nameTranslations: null,
    servings: 2,
    ...overrides,
  };
}

export function buildSiteSettings(overrides: Partial<SiteSettings> = {}): SiteSettings {
  return {
    siteName: 'Carta',
    siteIcon: '🍸',
    ...overrides,
  };
}

/** The settings as GET /api/settings sends them to the admin. */
export function buildAdminSiteSettings(
  overrides: Partial<AdminSiteSettings> = {},
): AdminSiteSettings {
  return {
    ...buildSiteSettings(),
    id: 1,
    embedOrigins: [],
    codeModeEnabled: false,
    ...overrides,
  };
}

/** A token as GET /api/api-tokens lists it: never its secret. Read only, never used. */
export function buildApiToken(overrides: Partial<ApiToken> = {}): ApiToken {
  const id = nextId('apiToken');
  return {
    id,
    name: `Script ${id}`,
    scope: 'READ_ONLY',
    lastFour: 'a1B2',
    createdAt: CREATED_AT,
    expiresAt: '2099-01-15T10:00:00.000Z',
    lastUsedAt: null,
    ...overrides,
  };
}
