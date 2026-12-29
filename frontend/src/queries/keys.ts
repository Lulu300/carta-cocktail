import { availabilityKey, publicQk } from './publicKeys';

// Public readers import publicKeys directly so this module stays in the admin bundle.
export { publicGuestQueryForPath, type PublicGuestTarget, type PublicViewer } from './publicKeys';

/**
 * Pages and hooks use the same keys instead of writing key arrays inline,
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
  availability: availabilityKey,
  menus: ['menus'] as const,
  menu: (id: number) => ['menus', id] as const,
  // Under qk.menu(id): refreshing a menu also refreshes the bottles removed from it.
  menuExclusions: (id: number) => ['menus', id, 'exclusions'] as const,
  ...publicQk,
  upgradeNotice: ['system', 'upgradeNotice'] as const,
  openApiDocument: ['system', 'openApiDocument'] as const,
  initialSettings: ['initialSettings'] as const,
  apiTokens: (session: number) => ['apiTokens', session] as const,
};
