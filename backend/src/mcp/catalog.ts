/*
 * The tools of the MCP server: a short list of the tasks an agent needs, each one an operation
 * of the API named by its operationId. Only the name, the wording and the hints are written
 * here: the schemas, the method and the path come from the route (operationTools.ts), and the
 * route does the work, with its validation, scope checks and limits.
 *
 * Deliberately left out (decision of 2026-11-27): every deletion, the backup restore and
 * "log out everywhere". No tool may call a DELETE route (operationTools.test.ts).
 */

/** The hints of a tool that do not follow from its method (MCP `ToolAnnotations`). */
export interface ToolHints {
  /** The tool writes nothing, although its method is not a read (an import preview). */
  readOnlyHint?: boolean;
  /** The tool can replace data it is not given back, such as the whole list of a menu. */
  destructiveHint?: boolean;
}

export interface ToolDefinition {
  /** snake_case, as MCP clients and models expect. */
  name: string;
  /** The API operation the tool calls. */
  operationId: string;
  title: string;
  /** What the tool does, when to use it, and an example of arguments. In English. */
  description: string;
  hints?: ToolHints;
}

export const TOOL_CATALOG: ToolDefinition[] = [
  {
    name: 'list_cocktails',
    operationId: 'listCocktails',
    title: 'List cocktails',
    description:
      'Every cocktail with its recipe (ingredient lines, instructions, tags) and its `recipeVersion`, sorted by name. Use it to find the id of a cocktail. Example: {}',
  },
  {
    name: 'get_cocktail',
    operationId: 'getCocktail',
    title: 'Get a cocktail',
    description:
      'One cocktail with its recipe, the `recipeVersion` of that recipe and the menus that list it (`isHidden` when hidden there). Read it before `update_cocktail` replaces a list: it requires that version. Example: {"id": 12}',
  },
  {
    name: 'list_cocktail_availability',
    operationId: 'listCocktailAvailabilities',
    title: 'Which cocktails can be made',
    description:
      'For every cocktail, keyed by cocktail id: whether the stock allows it, how many servings, whether guests see it as available (`availableToGuests`: the manual switch `offered` and one serving), and each ingredient line with `isAvailable` (the missing ones are false, with their `missingReason`) and the resources running low. Example: {}',
  },
  {
    name: 'get_cocktail_availability',
    operationId: 'getCocktailAvailability',
    title: 'Can a cocktail be made',
    description:
      'Whether the stock allows one cocktail, how many servings, whether guests see it as available, and which ingredient lines are missing and why. Example: {"id": 12}',
  },
  {
    name: 'list_shortages',
    operationId: 'listShortages',
    title: 'List shortages',
    description:
      'Lists only bottle categories below their alert threshold. `requiredPercent` is that threshold, in percent of a bottle: (`desiredStock` - 1) x 100 + `minimumPercent`. `category.desiredStock` is the restocking target, in bottles. Each category comes with the stock left (`totalPercent`, the sum of the remaining percentages of its bottles), each of its `bottles` (level, capacity, opened or sealed, empty ones first) and the `cocktails` that use it, the unavailable ones first. Use it to build a shopping list. Example: {}',
  },
  {
    name: 'list_bottles',
    operationId: 'listBottles',
    title: 'List bottles',
    description:
      'The bottles in stock with their category and remaining percentage, optionally filtered by category id or category type (SPIRIT, SYRUP, SOFT or a custom type). Example: {"type": "SPIRIT"}',
  },
  {
    name: 'get_bottle',
    operationId: 'getBottle',
    title: 'Get a bottle',
    description: 'One bottle with its category. Example: {"id": 5}',
  },
  {
    name: 'list_categories',
    operationId: 'listCategories',
    title: 'List bottle categories',
    description:
      'The bottle categories (rum, gin, syrup…) with their type, their number of bottles and how many are not empty. A recipe line can use any bottle of a category. Example: {}',
  },
  {
    name: 'list_ingredients',
    operationId: 'listIngredients',
    title: 'List ingredients',
    description:
      'The ingredients that are not bottles (garnishes, fresh items), with whether they are available and the cocktails that use them. Example: {}',
  },
  {
    name: 'list_units',
    operationId: 'listUnits',
    title: 'List units',
    description:
      'The measurement units of recipe lines (cl, ml, dash…) with their conversion to ml, the cocktails that use them, their plural, their translations and how the public menu writes a quantity (`menuDisplay`: ABBREVIATION "2 cl", NAME "2 leaves", NONE "½ lime"). Use it to find the `unitId` of a recipe line. Example: {}',
  },
  {
    name: 'list_menus',
    operationId: 'listMenus',
    title: 'List menus',
    description:
      'Every menu with its type (COCKTAILS, APEROS, DIGESTIFS), whether it is published (`isPublic`), its number of cocktails and bottles (`_count`) and the number guests see (`visibleCount`: hidden items and empty bottles left out). Example: {}',
  },
  {
    name: 'get_menu',
    operationId: 'getMenu',
    title: 'Get a menu',
    description:
      'One menu with its sections, cocktails and bottles, hidden ones included, and its `compositionVersion`. Read it before `update_menu`, which replaces whole lists and requires that version. Example: {"id": 3}',
  },
  {
    name: 'update_bottle',
    operationId: 'updateBottle',
    title: 'Update a bottle',
    description:
      'Changes the fields given, and only those: most often the stock left (`remainingPercent`, 0 to 100). The aperitif and digestif menus follow `isApero` and `isDigestif`. Example: {"id": 5, "remainingPercent": 40}',
  },
  {
    name: 'create_cocktail',
    operationId: 'createCocktail',
    title: 'Create a cocktail',
    description:
      'Creates a cocktail and its recipe. Each ingredient line points to a bottle, a bottle category or an ingredient (`sourceType` BOTTLE, CATEGORY or INGREDIENT, with the matching id) and a unit (`list_units`). Example: {"name": "Daiquiri", "tags": ["classic"], "ingredients": [{"sourceType": "CATEGORY", "categoryId": 2, "quantity": 6, "unitId": 1}, {"sourceType": "INGREDIENT", "ingredientId": 4, "quantity": 2, "unitId": 1}], "instructions": ["Shake with ice", "Strain into a chilled glass"]}',
  },
  {
    name: 'update_cocktail',
    operationId: 'updateCocktail',
    title: 'Update a cocktail',
    description:
      'Changes the fields given, and only those. `ingredients` and `instructions` replace the whole stored lists: read the cocktail with `get_cocktail` and send every line, with the `recipeVersion` of that same answer. The call is refused, and changes nothing, without that version (400) or when the recipe changed since (409): read the cocktail again, then apply your change to the recipe it now holds. Never send the old list with a newer version. Other fields need no version, and their answer then gives none: read the cocktail before you send a list after them. `isAvailable` is the manual switch of the public menus. Example: {"id": 12, "isAvailable": false}. Example with a list: {"id": 12, "recipeVersion": "6f1c0f0e-…", "instructions": ["Shake with ice", "Strain"]}',
    hints: { destructiveHint: true },
  },
  {
    name: 'update_menu',
    operationId: 'updateMenu',
    title: 'Update or publish a menu',
    description:
      'Changes the fields given, and only those. `isPublic` publishes or unpublishes the menu. `cocktails` (or `bottles`, on a personal bottle menu) replaces the whole list of the menu: to add or remove one, read the menu with `get_menu` and send the full new list with the `compositionVersion` of that same answer. The call is refused, and changes nothing, without that version (400) or when the menu changed since (409): read the menu again, then apply your change to the list it now holds. Never send the old list with a newer version. Other fields need no version, and their answer gives none: read the menu before you send a list after them. The bottles of the aperitif and digestif menus follow their flags: use `exclude_menu_bottles` there. Changing the `slug` of a published menu breaks the links already shared and the printed QR codes: leave it unless the admin asks. Example: {"id": 3, "isPublic": true, "compositionVersion": "6f1c0f0e-…", "cocktails": [{"cocktailId": 12}, {"cocktailId": 7, "isHidden": true}]}',
    hints: { destructiveHint: true },
  },
  {
    name: 'exclude_menu_bottles',
    operationId: 'excludeMenuBottles',
    title: 'Remove bottles from a system menu',
    description:
      'Removes bottles from the aperitif or digestif menu, which keeps them out until `restore_menu_bottles`: the bottles themselves stay in stock. Example: {"menuId": 1, "bottleIds": [5, 8]}',
  },
  {
    name: 'restore_menu_bottles',
    operationId: 'restoreMenuBottles',
    title: 'Put bottles back in a system menu',
    description:
      'Puts back, at the end of the aperitif or digestif menu, bottles removed by `exclude_menu_bottles`. Example: {"menuId": 1, "bottleIds": [5]}',
  },
  {
    name: 'preview_cocktail_import',
    operationId: 'previewCocktailImport',
    title: 'Preview a cocktail import',
    description:
      'Reads a cocktail file (the JSON of a cocktail export, version 1) and tells, for each bottle, category, ingredient and unit it names, whether it already exists. Names that differ only by case are reported: such an ingredient has a `key`, such a unit or category a `merged` field. Nothing is written, and no tool confirms the import: use `confirmCocktailImport` through Code Mode or the API. Example: {"version": 1, "cocktail": {"name": "Negroni", "ingredients": [{"sourceType": "CATEGORY", "sourceName": "Gin", "quantity": 3, "unit": {"abbreviation": "cl"}}]}}',
    hints: { readOnlyHint: true },
  },
];
