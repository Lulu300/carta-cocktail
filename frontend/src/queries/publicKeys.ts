/**
 * Who reads a public page: the server adds private fields (notes, preferred
 * bottles) for a signed-in admin, so each viewer gets its own cache entry.
 */
export type PublicViewer = 'admin' | 'guest';

// Public reads and service worker updates only need these keys.
export const publicQk = {
  publicMenus: ['public', 'menus'] as const,
  publicMenu: (slug: string, viewer: PublicViewer) => ['public', 'menu', slug, viewer] as const,
  publicCocktail: (id: number, viewer: PublicViewer) => ['public', 'cocktail', id, viewer] as const,
  // The same for every viewer: the units hold no private field.
  publicUnits: ['public', 'units'] as const,
};

// The public menu mounts the availability query even for guests, with fetching disabled.
// Its key is shared with admin invalidations but never targeted by guest refreshes.
export const availabilityKey = ['availability'] as const;

export type PublicGuestTarget =
  | {
      readonly kind: 'menus';
      readonly queryKey: typeof publicQk.publicMenus;
      readonly allowNotFound: false;
    }
  | {
      readonly kind: 'units';
      readonly queryKey: typeof publicQk.publicUnits;
      readonly allowNotFound: false;
    }
  | {
      readonly kind: 'menu';
      readonly slug: string;
      readonly queryKey: ReturnType<typeof publicQk.publicMenu>;
      readonly allowNotFound: true;
    }
  | {
      readonly kind: 'cocktail';
      readonly id: number;
      readonly queryKey: ReturnType<typeof publicQk.publicCocktail>;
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
    return { kind: 'menus', queryKey: publicQk.publicMenus, allowNotFound: false };
  }
  if (path === '/api/public/units') {
    return { kind: 'units', queryKey: publicQk.publicUnits, allowNotFound: false };
  }
  const menuMatch = PUBLIC_MENU_PATH.exec(path);
  if (menuMatch?.[1]) {
    const slug = decodeMenuSlug(menuMatch[1]);
    return slug
      ? { kind: 'menu', slug, queryKey: publicQk.publicMenu(slug, 'guest'), allowNotFound: true }
      : null;
  }
  const cocktailMatch = PUBLIC_COCKTAIL_PATH.exec(path);
  if (cocktailMatch?.[1]) {
    const id = Number(cocktailMatch[1]);
    return Number.isSafeInteger(id) && id > 0
      ? {
          kind: 'cocktail',
          id,
          queryKey: publicQk.publicCocktail(id, 'guest'),
          allowNotFound: true,
        }
      : null;
  }
  return null;
}
