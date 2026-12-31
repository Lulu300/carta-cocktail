import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, type APIRequestContext } from '@playwright/test';
import { stack } from './stack';

/** Session of the admin, written once by `auth.setup.ts` and loaded by the admin journeys. */
export const ADMIN_STATE_FILE = join(stack.directory, 'admin.json');

interface StoredState {
  origins: { localStorage: { name: string; value: string }[] }[];
}

export const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@carta.local';

/**
 * Signs in through the API and stores the token where the journeys load their session from.
 * A restored backup ends every session: the journey that restores one calls this again.
 */
export async function signInAsAdmin(request: APIRequestContext): Promise<void> {
  const password = process.env.ADMIN_PASSWORD;
  expect(password, 'ADMIN_PASSWORD must be set (the password the backend received)').toBeTruthy();
  const response = await request.post('/api/auth/login', {
    data: { email: ADMIN_EMAIL, password },
  });
  expect(response.ok(), `login: ${response.status()}`).toBe(true);
  const { token } = (await response.json()) as { token: string };

  const origin = new URL(response.url()).origin;
  const state = {
    cookies: [],
    origins: [{ origin, localStorage: [{ name: 'token', value: token }] }],
  };
  mkdirSync(dirname(ADMIN_STATE_FILE), { recursive: true });
  writeFileSync(ADMIN_STATE_FILE, JSON.stringify(state));
}

export function adminToken(): string {
  const state = JSON.parse(readFileSync(ADMIN_STATE_FILE, 'utf8')) as StoredState;
  const token = state.origins[0]?.localStorage.find((item) => item.name === 'token');
  if (!token) throw new Error(`No token in ${ADMIN_STATE_FILE}: did the setup project run?`);
  return token.value;
}

/** A name no other test uses, so that journeys never depend on the state of the database. */
export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Lower-case, dash-separated: a valid menu slug. */
export function toSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

interface Entity {
  id: number;
}

interface CreatedMenu extends Entity {
  compositionVersion: string;
}

interface CreatedSection extends Entity {
  composition: { version: string };
}

interface SeededUnit extends Entity {
  abbreviation: string;
}

interface BottleFields {
  isApero?: boolean;
  isDigestif?: boolean;
  remainingPercent?: number;
  location?: string;
}

/** A recipe line on one source, in a seeded unit. */
export type RecipeLine = { quantity: number; unit: string } & (
  | { sourceType: 'BOTTLE'; bottleId: number }
  | { sourceType: 'CATEGORY'; categoryId: number; preferredBottleIds?: number[] }
  | { sourceType: 'INGREDIENT'; ingredientId: number }
);

/**
 * The admin API, to prepare the data of a journey. The journey itself clicks through the
 * interface only for what it is about: everything else is created here, much faster.
 */
export class AdminApi {
  /**
   * The seeded units, read once for all the journeys of a worker: every request counts toward
   * the API quota (D-68). No journey edits them, and a restored backup keeps their ids.
   */
  private static units?: Promise<SeededUnit[]>;

  /**
   * The free ingredient in stock of the cocktails of this data set, as every request counts
   * toward the API quota. Not static: each test keeps data of its own. A journey searches for
   * "lime", so the name keeps that word.
   */
  private freeIngredient?: Promise<Entity>;

  constructor(private readonly request: APIRequestContext) {}

  private async send<T>(method: 'get' | 'post' | 'put', path: string, data?: unknown): Promise<T> {
    const response = await this.request[method](path, {
      headers: { Authorization: `Bearer ${adminToken()}` },
      data,
    });
    expect(response.ok(), `${method.toUpperCase()} ${path}: ${response.status()}`).toBe(true);
    return (await response.json()) as T;
  }

  createCategory(name: string, type = 'SPIRIT'): Promise<Entity> {
    return this.send('post', '/api/categories', { name, type });
  }

  createUnit(name: string, abbreviation: string): Promise<Entity> {
    return this.send('post', '/api/units', { name, abbreviation });
  }

  private bottlePayload(name: string, categoryId: number, fields: BottleFields) {
    return {
      name,
      categoryId,
      capacityMl: 700,
      remainingPercent: 100,
      ...fields,
    };
  }

  createBottle(name: string, categoryId: number, fields: BottleFields = {}): Promise<Entity> {
    return this.send('post', '/api/bottles', this.bottlePayload(name, categoryId, fields));
  }

  /** Creates several identical bottles in one request (`quantity` >= 2). */
  async createBottles(
    name: string,
    categoryId: number,
    quantity: number,
    fields: BottleFields = {},
  ): Promise<Entity[]> {
    expect(quantity, 'createBottles requires quantity >= 2').toBeGreaterThanOrEqual(2);
    const bottles = await this.send<Entity[]>('post', '/api/bottles', {
      ...this.bottlePayload(name, categoryId, fields),
      quantity,
    });
    expect(bottles, `POST /api/bottles with quantity ${quantity}`).toHaveLength(quantity);
    return bottles;
  }

  createIngredient(name: string): Promise<Entity> {
    return this.send('post', '/api/ingredients', { name });
  }

  /** An ingredient the bar ran out of. The creation ignores the switch: only an update sets it. */
  async createUnavailableIngredient(name: string): Promise<Entity> {
    const { id } = await this.createIngredient(name);
    return this.send('put', `/api/ingredients/${id}`, { isAvailable: false });
  }

  private seededUnits(): Promise<SeededUnit[]> {
    return (AdminApi.units ??= this.send<SeededUnit[]>('get', '/api/units'));
  }

  /** A cocktail made of these lines, whatever the stock allows. */
  async createRecipe(name: string, lines: RecipeLine[]): Promise<Entity> {
    const units = await this.seededUnits();
    const ingredients = lines.map(({ unit: wanted, ...line }) => {
      const unit = units.find(({ abbreviation }) => abbreviation === wanted);
      expect(unit, `the seed creates the unit ${wanted}`).toBeDefined();
      return { ...line, unitId: unit!.id };
    });
    return this.send('post', '/api/cocktails', { name, ingredients });
  }

  /**
   * A cocktail guests can open: an empty recipe is unavailable (E-66), so it gets a free
   * ingredient in stock, on one line per unit given, or on one line in the first unit. The
   * cocktails created by the same instance share that ingredient.
   */
  async createCocktail(name: string, ...unitAbbreviations: string[]): Promise<Entity> {
    const wanted = unitAbbreviations.length
      ? unitAbbreviations
      : [(await this.seededUnits())[0]?.abbreviation];
    this.freeIngredient ??= this.createIngredient(uniqueName('Lime'));
    const { id: ingredientId } = await this.freeIngredient;
    return this.createRecipe(
      name,
      wanted.map((unit) => ({ sourceType: 'INGREDIENT', ingredientId, quantity: 1, unit })),
    );
  }

  /** A cocktail the admin switched off: on the menu, but the bar cannot make it now. */
  createUnavailableCocktail(name: string): Promise<Entity> {
    return this.send('post', '/api/cocktails', { name, isAvailable: false, ingredients: [] });
  }

  readCocktail(id: number): Promise<{ description: string | null; notes: string | null }> {
    return this.send('get', `/api/cocktails/${id}`);
  }

  async listCocktailNames(): Promise<string[]> {
    const cocktails = await this.send<{ name: string }[]>('get', '/api/cocktails');
    return cocktails.map((cocktail) => cocktail.name);
  }

  setMenuPublished(id: number, isPublic: boolean): Promise<Entity> {
    return this.send('put', `/api/menus/${id}`, { isPublic });
  }

  /**
   * A public menu holding the cocktails. A section name puts them all in that section, a record
   * gives the cocktails of each section by name.
   */
  async createPublicMenu(
    name: string,
    cocktailIds: number[],
    sections: string | Record<string, number[]> = {},
  ) {
    const slug = toSlug(name);
    const menu = await this.send<CreatedMenu>('post', '/api/menus', {
      name,
      slug,
      isPublic: true,
    });
    // Each new section changes the version the list of cocktails must be sent with
    let { compositionVersion } = menu;
    const contents = typeof sections === 'string' ? { [sections]: cocktailIds } : sections;
    const sectionOf = new Map<number, number>();
    for (const [sectionName, ids] of Object.entries(contents)) {
      const section = await this.send<CreatedSection>(
        'post',
        `/api/menu-sections/menu/${menu.id}/sections`,
        { name: sectionName },
      );
      compositionVersion = section.composition.version;
      for (const id of ids) sectionOf.set(id, section.id);
    }
    // A new menu is already empty, and every request counts toward the API quota
    if (!cocktailIds.length) return { ...menu, slug };
    await this.send('put', `/api/menus/${menu.id}`, {
      compositionVersion,
      cocktails: cocktailIds.map((cocktailId) => ({
        cocktailId,
        menuSectionId: sectionOf.get(cocktailId),
      })),
    });
    return { ...menu, slug };
  }
}
