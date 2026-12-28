/**
 * Who reads a public page: the server adds private fields (notes, preferred
 * bottles) for a signed-in admin, so each viewer gets its own cache entry.
 */
export type PublicViewer = 'admin' | 'guest';

/**
 * The only source of query keys: pages and hooks never write a key array inline,
 * so a mutation can invalidate exactly what a page reads.
 */
export const qk = {
  shortages: ['shortages'] as const,
  categories: ['categories'] as const,
  categoryTypes: ['categoryTypes'] as const,
  bottles: ['bottles'] as const,
  ingredients: ['ingredients'] as const,
  units: ['units'] as const,
  cocktails: ['cocktails'] as const,
  cocktail: (id: number) => ['cocktails', id] as const,
  availability: ['availability'] as const,
  menus: ['menus'] as const,
  menu: (id: number) => ['menus', id] as const,
  // Under qk.menu(id): refreshing a menu also refreshes the bottles removed from it.
  menuExclusions: (id: number) => ['menus', id, 'exclusions'] as const,
  publicMenus: ['public', 'menus'] as const,
  publicMenu: (slug: string, viewer: PublicViewer) => ['public', 'menu', slug, viewer] as const,
  publicCocktail: (id: number, viewer: PublicViewer) => ['public', 'cocktail', id, viewer] as const,
  // The same for every viewer: the units hold no private field.
  publicUnits: ['public', 'units'] as const,
  upgradeNotice: ['system', 'upgradeNotice'] as const,
  openApiDocument: ['system', 'openApiDocument'] as const,
  initialSettings: ['initialSettings'] as const,
  apiTokens: (...view: [] | [string]) => ['apiTokens', ...view] as const,
};

export type PublicGuestTarget =
  | {
      readonly kind: 'menus';
      readonly queryKey: typeof qk.publicMenus;
      readonly allowNotFound: false;
    }
  | {
      readonly kind: 'units';
      readonly queryKey: typeof qk.publicUnits;
      readonly allowNotFound: false;
    }
  | {
      readonly kind: 'menu';
      readonly slug: string;
      readonly queryKey: ReturnType<typeof qk.publicMenu>;
      readonly allowNotFound: true;
    }
  | {
      readonly kind: 'cocktail';
      readonly id: number;
      readonly queryKey: ReturnType<typeof qk.publicCocktail>;
      readonly allowNotFound: true;
    };

const PUBLIC_MENU_PATH = /^\/api\/public\/menus\/([^/]+)$/;
const PUBLIC_COCKTAIL_PATH = /^\/api\/public\/cocktails\/(\d+)$/;

function decodeMenuSlug(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/**
 * Maps a cached `/api/public/` pathname to the matching guest query key.
 * Admin entries (`viewer: 'admin'`) are never returned so SW cache updates stay guest-only.
 */
export function publicGuestQueryForPath(path: string): PublicGuestTarget | null {
  if (path === '/api/public/menus') {
    return { kind: 'menus', queryKey: qk.publicMenus, allowNotFound: false };
  }
  if (path === '/api/public/units') {
    return { kind: 'units', queryKey: qk.publicUnits, allowNotFound: false };
  }
  const menuMatch = PUBLIC_MENU_PATH.exec(path);
  if (menuMatch?.[1]) {
    const slug = decodeMenuSlug(menuMatch[1]);
    return slug
      ? { kind: 'menu', slug, queryKey: qk.publicMenu(slug, 'guest'), allowNotFound: true }
      : null;
  }
  const cocktailMatch = PUBLIC_COCKTAIL_PATH.exec(path);
  if (cocktailMatch?.[1]) {
    const id = Number(cocktailMatch[1]);
    return Number.isSafeInteger(id) && id > 0
      ? { kind: 'cocktail', id, queryKey: qk.publicCocktail(id, 'guest'), allowNotFound: true }
      : null;
  }
  return null;
}
