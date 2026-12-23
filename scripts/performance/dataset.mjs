// Synthetic rows only, all derived from their index: two runs build the same menu, so its
// response has the same bytes. The useful cellar never depends on the number of recipes.
const SPIRITS = 12;
const BOTTLES_PER_CATEGORY = 3;
const FREE_INGREDIENTS = 16;
const FOREIGN_CATEGORIES = 10;
const SECTIONS = 4;
const STEPS = 4;

// One reason each for a recipe to be unavailable, all met within the first ten recipes
const EMPTY_CATEGORY = 5;
const NEARLY_EMPTY_CATEGORY = 8;
const UNAVAILABLE_INGREDIENT = FREE_INGREDIENTS - 1;

const FOREIGN_CATEGORY_ID = 1_000;
const FOREIGN_BOTTLE_ID = 1_000_000;
const DATE = new Date('2026-01-01T00:00:00.000Z');

export const MENU_SLUG = 'performance';

const range = (count) => Array.from({ length: count }, (_, index) => index);
const padded = (index) => String(index + 1).padStart(3, '0');
const translated = (fr, en) => JSON.stringify({ fr, en });

export function photoName(recipe) {
  return `photo-${padded(recipe)}.webp`;
}

function remainingPercent(category) {
  if (category === EMPTY_CATEGORY) return 0;
  // 3 bottles of 700 ml at 1%: 21 ml left for a serving of 40 ml
  return category === NEARLY_EMPTY_CATEGORY ? 1 : 80;
}

function category(id, name) {
  return {
    id,
    name,
    nameTranslations: translated(name, `${name} (en)`),
    type: 'SPIRIT',
    createdAt: DATE,
  };
}

/** What the recipes draw from, plus the categories that will hold the foreign bottles. */
function cellar() {
  return {
    categoryType: [{ name: 'SPIRIT', color: 'blue' }],
    unit: [
      { id: 1, name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 },
      { id: 2, name: 'Pièce', abbreviation: 'pc', conversionFactorToMl: null },
    ],
    category: [
      ...range(SPIRITS).map((index) => category(index + 1, `Alcool ${padded(index)}`)),
      ...range(FOREIGN_CATEGORIES).map((index) =>
        category(FOREIGN_CATEGORY_ID + index, `Hors carte ${padded(index)}`),
      ),
    ],
    bottle: range(SPIRITS * BOTTLES_PER_CATEGORY).map((index) => {
      const owner = Math.floor(index / BOTTLES_PER_CATEGORY);
      return {
        id: index + 1,
        name: `Bouteille utile ${padded(index)}`,
        categoryId: owner + 1,
        capacityMl: 700,
        remainingPercent: remainingPercent(owner),
        alcoholPercentage: 40,
        createdAt: DATE,
      };
    }),
    ingredient: range(FREE_INGREDIENTS).map((index) => ({
      id: index + 1,
      name: `Ingrédient ${padded(index)}`,
      nameTranslations: translated(`Ingrédient ${padded(index)}`, `Ingredient ${padded(index)}`),
      icon: '🍋',
      isAvailable: index !== UNAVAILABLE_INGREDIENT,
      createdAt: DATE,
    })),
  };
}

/** Five lines per recipe: two categories, a bottle and two free ingredients. */
function recipeLines(recipe) {
  const inStock = range(SPIRITS).filter(
    (index) => index !== EMPTY_CATEGORY && index !== NEARLY_EMPTY_CATEGORY,
  );
  const pick = (offset) => inStock[(recipe + offset) % inStock.length];
  const garnish = recipe % 8 === 3 ? UNAVAILABLE_INGREDIENT : (recipe + 7) % UNAVAILABLE_INGREDIENT;
  const lines = [
    { sourceType: 'CATEGORY', categoryId: (recipe % SPIRITS) + 1, quantity: 4, unitId: 1 },
    { sourceType: 'CATEGORY', categoryId: pick(3) + 1, quantity: 2, unitId: 1 },
    { sourceType: 'BOTTLE', bottleId: pick(6) * BOTTLES_PER_CATEGORY + 1, quantity: 1, unitId: 1 },
    {
      sourceType: 'INGREDIENT',
      ingredientId: (recipe % UNAVAILABLE_INGREDIENT) + 1,
      quantity: 1,
      unitId: 2,
    },
    { sourceType: 'INGREDIENT', ingredientId: garnish + 1, quantity: 2, unitId: 2 },
  ];
  return lines.map((line, position) => ({
    id: recipe * lines.length + position + 1,
    cocktailId: recipe + 1,
    position,
    ...line,
  }));
}

/** Rows of a published menu of `recipeCount` recipes, by Prisma model, in insertion order. */
export function menuRows(recipeCount) {
  const recipes = range(recipeCount);
  const lines = recipes.flatMap(recipeLines);
  return {
    ...cellar(),
    cocktail: recipes.map((recipe) => ({
      id: recipe + 1,
      name: `Cocktail ${padded(recipe)}`,
      description: `Recette synthétique ${padded(recipe)}, équilibrée entre l’acidité et le sucre, servie bien fraîche.`,
      imagePath: photoName(recipe),
      tags: 'classique,frais',
      isAvailable: recipe % 9 !== 4,
      createdAt: DATE,
      updatedAt: DATE,
    })),
    cocktailIngredient: lines,
    cocktailPreferredBottle: lines
      .filter(({ position }) => position === 0)
      .map(({ id, categoryId }) => ({
        cocktailIngredientId: id,
        bottleId: (categoryId - 1) * BOTTLES_PER_CATEGORY + 1,
      })),
    cocktailInstruction: recipes.flatMap((recipe) =>
      range(STEPS).map((step) => ({
        id: recipe * STEPS + step + 1,
        cocktailId: recipe + 1,
        stepNumber: step + 1,
        text: `Étape ${step + 1} : verser les ingrédients dans le shaker, ajouter des glaçons et frapper dix secondes.`,
      })),
    ),
    menu: [
      {
        id: 1,
        name: 'Carte de mesure',
        slug: MENU_SLUG,
        isPublic: true,
        createdAt: DATE,
        updatedAt: DATE,
      },
    ],
    menuSection: range(SECTIONS).map((position) => ({
      id: position + 1,
      menuId: 1,
      name: `Section ${position + 1}`,
      position,
    })),
    menuCocktail: recipes.map((recipe) => ({
      id: recipe + 1,
      menuId: 1,
      cocktailId: recipe + 1,
      menuSectionId: (recipe % SECTIONS) + 1,
      position: recipe,
    })),
  };
}

export const foreignBottleWhere = { id: { gte: FOREIGN_BOTTLE_ID } };

/** Bottles of categories that no recipe names. */
export function foreignBottles(count) {
  return range(count).map((index) => ({
    id: FOREIGN_BOTTLE_ID + index,
    name: `Bouteille hors carte ${String(index + 1).padStart(6, '0')}`,
    categoryId: FOREIGN_CATEGORY_ID + (index % FOREIGN_CATEGORIES),
    capacityMl: 700,
    remainingPercent: (index % 100) + 1,
    alcoholPercentage: 40,
    createdAt: DATE,
  }));
}
