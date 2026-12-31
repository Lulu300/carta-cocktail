import type {
  AdminSiteSettings,
  ApiToken,
  ApiTokenInput,
  BackupRestoreResult,
  Bottle,
  BottleExportInput,
  BottleImportConfirmInput,
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  BottleInput,
  BottleUpdateInput,
  BulkAvailabilityInput,
  BulkAvailabilityResponse,
  Category,
  CategoryInput,
  CategoryListItem,
  CategoryType,
  CategoryTypeInput,
  CategoryTypeListItem,
  CategoryTypeUpdateInput,
  CategoryUpdateInput,
  Cocktail,
  CocktailDetail,
  CocktailExportFile,
  CocktailImportInput,
  CocktailInput,
  CocktailRow,
  CocktailUpdateInput,
  CodeModeInput,
  CompositionMessageResponse,
  CreatedApiToken,
  CreatedMenu,
  DeletionImpact,
  DeletionResponse,
  EntityResolutionAction,
  EveningPlan,
  EveningSimulation,
  ImportPreviewResponse,
  Ingredient,
  IngredientAvailabilityImpact,
  IngredientInput,
  IngredientListItem,
  IngredientUpdateInput,
  MenuBottleExclusion,
  MenuBottleGroupUpdateInput,
  MenuBottleReorderInput,
  MenuBottleUpdateInput,
  MenuBottleWrite,
  MenuCreateInput,
  MenuDetail,
  MenuSectionInput,
  MenuSectionReorderInput,
  MenuSectionUpdateInput,
  MenuSectionWrite,
  MenuOverview,
  MenuSyncResponse,
  MenuUpdateInput,
  MessageResponse,
  ProfileInput,
  ProfileResponse,
  Shortage,
  SiteSettingsInput,
  SourceDeletionResponse,
  Unit,
  UnitInput,
  UnitListItem,
  UnitUpdateInput,
  UpdatedCocktail,
  UpdatedMenu,
  UpgradeNotice,
} from '../types';

import { downloadBlob } from '../utils/downloadBlob';
import {
  ApiError,
  authSession,
  availability,
  publicReadApi,
  request,
  send,
  setUnauthorizedHandler,
} from './http';

export { ApiError, availability, setUnauthorizedHandler };

export function simulateEvening(plan: EveningPlan) {
  return request<EveningSimulation>('/availability/evening', {
    method: 'POST',
    body: JSON.stringify(plan),
  });
}

/** File name suggested by the Content-Disposition header, or `fallback` when the server sends none. */
function attachmentFilename(res: Response, fallback: string): string {
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="?([^";]+)"?/);
  return match?.[1] ?? fallback;
}

/**
 * The backend names the file (accents removed, `cocktail-<id>.json` when the name has
 * no latin letter): the fallback only covers a response without the header.
 */
async function requestCocktailExport(url: string, id: number): Promise<CocktailExportFile> {
  const res = await send(url);
  return { filename: attachmentFilename(res, `cocktail-${id}.json`), data: await res.json() };
}

export interface DeleteOptions {
  /** Also deletes what uses the item: the recipe lines, and the bottles of a category. */
  force?: boolean;
}

/** URL of a DELETE that may be forced: `?force=true` also deletes what uses the item. */
function deletionUrl(path: string, { force = false }: DeleteOptions): string {
  return force ? `${path}?force=true` : path;
}

// Auth
export const auth = {
  ...authSession,
  /** Revokes every token of the admin, the one sending this request included. */
  logoutAll: () => request<MessageResponse>('/auth/logout-all', { method: 'POST' }),
};

/**
 * Category type names a path segment cannot carry: the empty name, which data older than
 * v1.9.0 can hold, cannot be addressed, and the browser resolves `.` and `..` away.
 */
const NAMES_OUTSIDE_THE_PATH = new Set(['', '.', '..']);

/** URL of one category type: its name is a path segment, or the `name` query when it cannot be one. */
function categoryTypeUrl(name: string): string {
  return NAMES_OUTSIDE_THE_PATH.has(name)
    ? `/category-types?name=${encodeURIComponent(name)}`
    : `/category-types/${encodeURIComponent(name)}`;
}

// Category Types
export const categoryTypes = {
  list: (signal?: AbortSignal) => request<CategoryTypeListItem[]>('/category-types', { signal }),
  create: (data: CategoryTypeInput) =>
    request<CategoryType>('/category-types', { method: 'POST', body: JSON.stringify(data) }),
  update: (name: string, data: CategoryTypeUpdateInput) =>
    request<CategoryType>(categoryTypeUrl(name), { method: 'PUT', body: JSON.stringify(data) }),
  delete: (name: string) => request<MessageResponse>(categoryTypeUrl(name), { method: 'DELETE' }),
};

// Categories
export const categories = {
  list: (signal?: AbortSignal) => request<CategoryListItem[]>('/categories', { signal }),
  create: (data: CategoryInput) =>
    request<Category>('/categories', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: CategoryUpdateInput) =>
    request<Category>(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number, options: DeleteOptions = {}) =>
    request<SourceDeletionResponse>(deletionUrl(`/categories/${id}`, options), {
      method: 'DELETE',
    }),
};

// Bottles

/** Every bottle, with the version of the stock they make: an export from this list sends it back. */
export interface BottleStock {
  bottles: Bottle[];
  version: string;
}

export const bottles = {
  list: async (signal?: AbortSignal): Promise<BottleStock> => {
    const res = await send('/bottles', { signal });
    return { bottles: await res.json(), version: res.headers.get('X-Stock-Version') ?? '' };
  },
  create: (data: BottleInput) =>
    request<Bottle | Bottle[]>('/bottles', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: BottleUpdateInput) =>
    request<Bottle>(`/bottles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  /** What deleting the bottle would change, without deleting it. */
  deletionImpact: (id: number) => request<DeletionImpact>(`/bottles/${id}/deletion-impact`),
  delete: (id: number, options: DeleteOptions = {}) =>
    request<SourceDeletionResponse>(deletionUrl(`/bottles/${id}`, options), { method: 'DELETE' }),
  /**
   * Saves a file with the bottles of `ids` only, in that order. The server refuses an empty list,
   * and answers 409 when the stock is no longer the one of `stockVersion`.
   */
  exportFile: async (selection: BottleExportInput & { format: 'json' | 'csv' }) => {
    const res = await send('/bottles/export', { method: 'POST', body: JSON.stringify(selection) });
    const blob = await res.blob();
    downloadBlob(
      blob,
      attachmentFilename(
        res,
        `bottles-${new Date().toISOString().slice(0, 10)}.${selection.format}`,
      ),
    );
  },
  importPreview: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<BottleImportPreviewResponse>('/bottles/import/preview', {
      method: 'POST',
      body: formData,
    });
  },
  importConfirm: (data: BottleImportConfirmInput) =>
    request<BottleImportConfirmResponse>('/bottles/import/confirm', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// Ingredients
export const ingredients = {
  list: (signal?: AbortSignal) => request<IngredientListItem[]>('/ingredients', { signal }),
  create: (data: IngredientInput) =>
    request<Ingredient>('/ingredients', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: IngredientUpdateInput) =>
    request<Ingredient>(`/ingredients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number, options: DeleteOptions = {}) =>
    request<SourceDeletionResponse>(deletionUrl(`/ingredients/${id}`, options), {
      method: 'DELETE',
    }),
  bulkAvailability: (data: BulkAvailabilityInput) =>
    request<BulkAvailabilityResponse>('/ingredients/bulk-availability', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  /** What marking ingredients available or not would change, nothing written; `ids` limits it to them. */
  availabilityImpact: (available: boolean, ids?: number[]) => {
    const query = new URLSearchParams({ available: String(available) });
    if (ids) query.set('ids', ids.join(','));
    return request<IngredientAvailabilityImpact>(`/ingredients/availability-impact?${query}`);
  },
};

// Units
export const units = {
  list: (signal?: AbortSignal) => request<UnitListItem[]>('/units', { signal }),
  create: (data: UnitInput) =>
    request<Unit>('/units', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: UnitUpdateInput) =>
    request<Unit>(`/units/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) => request<MessageResponse>(`/units/${id}`, { method: 'DELETE' }),
};

// Cocktails
export const cocktails = {
  list: (signal?: AbortSignal) => request<Cocktail[]>('/cocktails', { signal }),
  get: (id: number, signal?: AbortSignal) =>
    request<CocktailDetail>(`/cocktails/${id}`, { signal }),
  create: (data: CocktailInput) =>
    request<Cocktail>('/cocktails', { method: 'POST', body: JSON.stringify(data) }),
  /** Replacing the lines or the steps requires the `recipeVersion` read with them. */
  update: (id: number, data: CocktailUpdateInput) =>
    request<UpdatedCocktail>(`/cocktails/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  /** What deleting the cocktail would change, without deleting it: the menus that list it. */
  deletionImpact: (id: number) => request<DeletionImpact>(`/cocktails/${id}/deletion-impact`),
  delete: (id: number) => request<DeletionResponse>(`/cocktails/${id}`, { method: 'DELETE' }),
  uploadImage: (id: number, file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    return request<CocktailRow>(`/cocktails/${id}/image`, {
      method: 'POST',
      body: formData,
    });
  },
  exportRecipe: (id: number) => requestCocktailExport(`/cocktails/${id}/export`, id),
  /** The exports of several cocktails in one request, in the order of `ids` (at most EXPORT_BATCH_SIZE of them). */
  exportRecipes: (ids: number[]) =>
    request<CocktailExportFile[]>('/cocktails/export', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  importPreview: (data: CocktailImportInput) =>
    request<ImportPreviewResponse>('/cocktails/import/preview', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  importConfirm: (data: {
    recipe: CocktailImportInput;
    resolutions: Record<string, Record<string, EntityResolutionAction>>;
  }) =>
    request<Cocktail>('/cocktails/import/confirm', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// Menus
export const menus = {
  list: (signal?: AbortSignal) => request<MenuOverview[]>('/menus', { signal }),
  get: (id: number, signal?: AbortSignal) => request<MenuDetail>(`/menus/${id}`, { signal }),
  create: (data: MenuCreateInput) =>
    request<CreatedMenu>('/menus', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: MenuUpdateInput) =>
    request<UpdatedMenu>(`/menus/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) => request<MessageResponse>(`/menus/${id}`, { method: 'DELETE' }),
};

// Menu Bottles
export const menuBottles = {
  update: (id: number, data: MenuBottleUpdateInput) =>
    request<MenuBottleWrite>(`/menu-bottles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  /** Applies the same change to these entries (`MenuBottle.id`) of the menu, all of them or none. */
  updateEntries: (
    menuId: number,
    ids: number[],
    changes: Omit<MenuBottleGroupUpdateInput, 'ids'>,
  ) =>
    request<CompositionMessageResponse>(`/menu-bottles/menu/${menuId}/entries`, {
      method: 'PUT',
      body: JSON.stringify({ ids, ...changes }),
    }),
  /** Adds these bottles at the end of a personal menu, in this order, all of them or none. */
  addBottles: (menuId: number, bottleIds: number[]) =>
    request<CompositionMessageResponse>(`/menu-bottles/menu/${menuId}/entries`, {
      method: 'POST',
      body: JSON.stringify({ bottleIds }),
    }),
  /** Removes these entries (`MenuBottle.id`) of the menu, all of them or none; a system menu keeps them as exclusions. */
  removeEntries: (menuId: number, ids: number[]) =>
    request<CompositionMessageResponse>(`/menu-bottles/menu/${menuId}/entries/remove`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  sync: (menuId: number) =>
    request<MenuSyncResponse>(`/menu-bottles/menu/${menuId}/sync`, { method: 'POST' }),
  /**
   * `ids` lists every entry (`MenuBottle.id`) of the menu, in the new order: one transaction,
   * refused when the composition changed since `compositionVersion` was read.
   */
  reorder: (menuId: number, data: MenuBottleReorderInput) =>
    request<CompositionMessageResponse>(`/menu-bottles/menu/${menuId}/reorder`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  exclusions: (menuId: number) =>
    request<MenuBottleExclusion[]>(`/menu-bottles/menu/${menuId}/exclusions`),
  /** Removes these bottles from a system menu, all of them or none. */
  exclude: (menuId: number, bottleIds: number[]) =>
    request<CompositionMessageResponse>(`/menu-bottles/menu/${menuId}/exclusions`, {
      method: 'POST',
      body: JSON.stringify({ bottleIds }),
    }),
  /** Puts these excluded bottles back at the end of the menu, all of them or none. */
  restore: (menuId: number, bottleIds: number[]) =>
    request<CompositionMessageResponse>(`/menu-bottles/menu/${menuId}/exclusions/restore`, {
      method: 'POST',
      body: JSON.stringify({ bottleIds }),
    }),
};

// Menu Sections
export const menuSections = {
  create: (menuId: number, data: MenuSectionInput) =>
    request<MenuSectionWrite>(`/menu-sections/menu/${menuId}/sections`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: number, data: MenuSectionUpdateInput) =>
    request<MenuSectionWrite>(`/menu-sections/sections/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  delete: (id: number) =>
    request<CompositionMessageResponse>(`/menu-sections/sections/${id}`, { method: 'DELETE' }),
  /** Refused, like the reorder of the bottles, when the composition changed since it was read. */
  reorder: (menuId: number, data: MenuSectionReorderInput) =>
    request<CompositionMessageResponse>(`/menu-sections/menu/${menuId}/sections/reorder`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// Public
export const publicApi = {
  ...publicReadApi,
  exportCocktail: (id: number) => requestCocktailExport(`/public/cocktails/${id}/export`, id),
};

// Shortages
export const shortages = {
  list: (signal?: AbortSignal) => request<Shortage[]>('/shortages', { signal }),
};

// Settings (admin)
export const settings = {
  get: (signal?: AbortSignal) => request<AdminSiteSettings>('/settings', { signal }),
  update: (data: SiteSettingsInput) =>
    request<AdminSiteSettings>('/settings', { method: 'PUT', body: JSON.stringify(data) }),
  updateProfile: (data: ProfileInput) =>
    request<ProfileResponse>('/settings/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  // Session only: no API token may turn Code Mode on
  updateCodeMode: (data: CodeModeInput) =>
    request<AdminSiteSettings>('/settings/code-mode', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
};

// API tokens of scripts and MCP clients (admin session only)
export const apiTokens = {
  list: (signal?: AbortSignal) => request<ApiToken[]>('/api-tokens', { signal }),
  /** The only answer that carries the token itself: it is never readable again. */
  create: (data: ApiTokenInput) =>
    request<CreatedApiToken>('/api-tokens', { method: 'POST', body: JSON.stringify(data) }),
  revoke: (id: number) => request<MessageResponse>(`/api-tokens/${id}`, { method: 'DELETE' }),
};

// System (admin)
export const system = {
  /** null when there is no notice to show (204). */
  getUpgradeNotice: async (signal?: AbortSignal) =>
    (await request<UpgradeNotice | undefined>('/system/upgrade-notice', { signal })) ?? null,
  acknowledgeUpgradeNotice: () =>
    request<void>('/system/upgrade-notice/acknowledge', { method: 'POST' }),
};

// OpenAPI document (admin)
export const openApi = {
  /** Every route of the API, as the API page shows them. The viewer reads it as is. */
  getDocument: (signal?: AbortSignal) =>
    request<Record<string, unknown>>('/openapi/full.json', { signal }),
};

// Backup
export const backup = {
  exportBackup: async () => {
    const res = await send('/backup/export');
    const blob = await res.blob();
    downloadBlob(
      blob,
      attachmentFilename(res, `backup-${new Date().toISOString().slice(0, 10)}.zip`),
    );
  },
  importBackup: (file: File) => {
    const formData = new FormData();
    formData.append('backup', file);
    return request<BackupRestoreResult>('/backup/import', {
      method: 'POST',
      body: formData,
    });
  },
};
