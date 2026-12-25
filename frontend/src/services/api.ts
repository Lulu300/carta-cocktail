import type {
  AdminSiteSettings,
  ApiToken,
  ApiTokenInput,
  BackupRestoreResult,
  Bottle,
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
  CocktailAvailabilities,
  CocktailDetail,
  CocktailExportFile,
  CocktailImportInput,
  CocktailInput,
  CocktailRow,
  CodeModeInput,
  CreatedApiToken,
  DeletionImpact,
  DeletionResponse,
  EntityResolutionAction,
  ImportPreviewResponse,
  Ingredient,
  IngredientAvailabilityImpact,
  IngredientInput,
  IngredientListItem,
  IngredientUpdateInput,
  LoginResponse,
  MenuBottle,
  MenuBottleExclusion,
  MenuBottleGroupUpdateInput,
  MenuBottleUpdateInput,
  MenuCreateInput,
  MenuDetail,
  MenuRow,
  MenuSection,
  MenuSectionInput,
  MenuSectionUpdateInput,
  MenuOverview,
  MenuSummary,
  MenuSyncResponse,
  MenuUpdateInput,
  MessageResponse,
  MissingExportSources,
  ProfileInput,
  ProfileResponse,
  PublicCocktail,
  PublicMenu,
  Shortage,
  SiteSettings,
  SiteSettingsInput,
  Unit,
  UnitInput,
  UnitListItem,
  UnitUpdateInput,
  UpdatedMenu,
  UpgradeNotice,
  User,
} from '../types';

import i18n from '../i18n';
import { FALLBACK_LANGUAGE } from '../utils/localization';
import { downloadBlob } from '../utils/downloadBlob';

const API_BASE = '/api';
const LOGIN_URL = '/auth/login';

/** A rule an input broke, from the `details` of a validation 400: `path` is `body.ingredients.1.quantity`. */
export interface ValidationIssue {
  path: string;
  code: string;
}

function isValidationIssue(value: unknown): value is ValidationIssue {
  const issue = value as Partial<ValidationIssue> | null;
  return typeof issue?.path === 'string' && typeof issue.code === 'string';
}

/**
 * A recipe line the import cannot write, from the `details` of an `importUnresolved` 400: `line`
 * is its index in the recipe (0 for the first), `kind` what is missing (`unit`, `category`,
 * `bottle`, `ingredient`), `name` the unit abbreviation or the source name of the file, null
 * for a line without unit.
 */
export interface UnresolvedReference {
  line: number;
  kind: string;
  name: string | null;
}

/**
 * A recipe line naming a row that no longer exists, from the `details` of an `unknownReference`
 * 400: `line` is its index in the request, `field` the key naming it (`unitId`, `bottleId`…).
 */
export interface UnknownReference {
  line: number;
  field: string;
  id: number;
}

/**
 * A preferred bottle outside the category of its recipe line, from the `details` of a
 * `preferredBottleCategory` 400: `line` is its index in the request, `categoryId` the line's.
 */
export interface ForeignPreference {
  line: number;
  categoryId: number;
  bottleId: number;
}

/**
 * A preferred bottle the imported file puts in another category than its line, still without an
 * explicit choice, from the `details` of an `importPreferenceConflict` 400: both indexes start at 0.
 */
export interface UnsettledPreference {
  line: number;
  preferredIndex: number;
  name: string;
}

function isLineIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isUnresolvedReference(value: unknown): value is UnresolvedReference {
  const reference = value as Partial<UnresolvedReference> | null;
  return (
    isLineIndex(reference?.line) &&
    typeof reference.kind === 'string' &&
    (typeof reference.name === 'string' || reference.name === null)
  );
}

function isUnknownReference(value: unknown): value is UnknownReference {
  const reference = value as Partial<UnknownReference> | null;
  return (
    isLineIndex(reference?.line) &&
    typeof reference.field === 'string' &&
    typeof reference.id === 'number'
  );
}

function isForeignPreference(value: unknown): value is ForeignPreference {
  const preference = value as Partial<ForeignPreference> | null;
  return (
    isLineIndex(preference?.line) &&
    typeof preference.categoryId === 'number' &&
    typeof preference.bottleId === 'number'
  );
}

function isUnsettledPreference(value: unknown): value is UnsettledPreference {
  const preference = value as Partial<UnsettledPreference> | null;
  return (
    isLineIndex(preference?.line) &&
    isLineIndex(preference.preferredIndex) &&
    typeof preference.name === 'string'
  );
}

function isMissingExportSources(value: unknown): value is MissingExportSources {
  const cocktails = (value as Partial<MissingExportSources> | null | undefined)?.cocktails;
  return (
    Array.isArray(cocktails) &&
    cocktails.length > 0 &&
    cocktails.every(
      (cocktail) =>
        typeof cocktail?.id === 'number' &&
        typeof cocktail.name === 'string' &&
        Array.isArray(cocktail.lines),
    )
  );
}

/** HTTP error that keeps the server message and status code. */
export class ApiError extends Error {
  readonly status: number;
  readonly body?: unknown;
  /** Seconds the server asks to wait before trying again (Retry-After of a 429). */
  readonly retryAfterSeconds?: number;

  constructor(status: number, message: string, body?: unknown, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /**
   * The issues of a 400 refused by the backend's validation, empty for any other error.
   * Other 400s send `details` of another shape (unresolved or unknown references, foreign
   * preferences): their entries are left out, `body` keeps them as sent.
   */
  validationIssues(): ValidationIssue[] {
    return this.badRequestDetails()
      .filter(isValidationIssue)
      .map(({ path, code }) => ({ path, code }));
  }

  /** The lines of an import confirmation refused with `importUnresolved`, empty for any other error. */
  unresolvedReferences(): UnresolvedReference[] {
    return this.badRequestDetails()
      .filter(isUnresolvedReference)
      .map(({ line, kind, name }) => ({ line, kind, name }));
  }

  /** The lines of a recipe refused with `unknownReference`, empty for any other error. */
  unknownReferences(): UnknownReference[] {
    return this.badRequestDetails()
      .filter(isUnknownReference)
      .map(({ line, field, id }) => ({ line, field, id }));
  }

  /** The preferences of a recipe refused with `preferredBottleCategory`, empty for any other error. */
  foreignPreferences(): ForeignPreference[] {
    return this.badRequestDetails()
      .filter(isForeignPreference)
      .map(({ line, categoryId, bottleId }) => ({ line, categoryId, bottleId }));
  }

  /** The preferences an import refused with `importPreferenceConflict`, empty for any other error. */
  unsettledPreferences(): UnsettledPreference[] {
    return this.badRequestDetails()
      .filter(isUnsettledPreference)
      .map(({ line, preferredIndex, name }) => ({ line, preferredIndex, name }));
  }

  /** The recipe lines without source that block an export (409), null for any other error. */
  missingExportSources(): MissingExportSources | null {
    if (this.status !== 409) return null;
    const details = (this.body as { details?: unknown } | undefined)?.details;
    return isMissingExportSources(details) ? details : null;
  }

  // Each 400 sends its own shape of details: the callers keep the entries of the shape they read.
  private badRequestDetails(): unknown[] {
    if (this.status !== 400) return [];
    const details = (this.body as { details?: unknown } | undefined)?.details;
    return Array.isArray(details) ? details : [];
  }
}

let unauthorizedHandler: (() => void) | null = null;

/** Registers the callback run when the session is rejected (expired or invalid token). */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

function buildHeaders(init: RequestInit, token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
    // Server error messages and the import's dates must follow the language chosen in the UI, not
    // the browser's. The chosen code, not resolvedLanguage: English (UK) resolves to the `en`
    // messages, but the import reads its dates day first.
    'Accept-Language': i18n.language || FALLBACK_LANGUAGE,
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Don't set Content-Type for FormData (browser sets it with boundary)
  if (!(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  return headers;
}

function handleUnauthorized(url: string, requestToken: string | null): void {
  // A 401 on login means wrong credentials, and without a token there is no session to end.
  if (requestToken === null || url === LOGIN_URL) return;
  // A late 401 for a request sent with an older token must not end the newer session.
  if (localStorage.getItem('token') !== requestToken) return;
  localStorage.removeItem('token');
  unauthorizedHandler?.();
}

async function readErrorBody(res: Response): Promise<{ error?: unknown }> {
  return res.json().catch(() => ({}));
}

/**
 * Retry-After of a rate-limited answer, in seconds. The backend's limiter sends a
 * number of seconds, never the HTTP-date form.
 */
function readRetryAfter(res: Response): number | undefined {
  if (res.status !== 429) return undefined;
  const header = res.headers.get('Retry-After')?.trim() ?? '';
  return /^\d+$/.test(header) ? Number(header) : undefined;
}

/**
 * Message of a failed answer. The backend always sends an `error` it has translated: keep it.
 * Without one, something in front of the backend answered: nginx sends an HTML page with a 502
 * while the backend is stopped or starting and a 504 when it does not answer in time, and Vite's
 * dev proxy an empty 502. "HTTP 502" would tell the admin nothing; the status stays in ApiError.
 * A 4xx without one was refused before reaching the routes: mostly nginx's 413 for a body over
 * client_max_body_size, whose limit depends on the route, so the message gives no size. Otherwise
 * nginx's 400 or 414 (headers or URL too long), Node's 408 or 431, or a proxy's own page: the
 * message keeps the status, the only detail the admin can report.
 */
function errorMessage(status: number, body: { error?: unknown }): string {
  if (typeof body.error === 'string') return body.error;
  if (status >= 500) return i18n.t('common.serverUnavailable');
  if (status === 413) return i18n.t('common.requestTooLarge');
  return i18n.t('common.requestFailed', { status });
}

/** Sends an API request and throws an ApiError carrying the server message on failure. */
async function send(url: string, init: RequestInit = {}): Promise<Response> {
  const token = localStorage.getItem('token');
  const res = await fetch(`${API_BASE}${url}`, {
    ...init,
    headers: buildHeaders(init, token),
  });

  if (res.ok) return res;

  const body = await readErrorBody(res);
  // A request abandoned while its error body was read is not a rejected session, and not an error to show.
  if (init.signal?.aborted) throw init.signal.reason;
  if (res.status === 401) {
    handleUnauthorized(url, token);
  }
  throw new ApiError(res.status, errorMessage(res.status, body), body, readRetryAfter(res));
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await send(url, init);
  // 204 No Content has no body to parse
  if (res.status === 204) return undefined as T;
  return res.json();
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
  login: (email: string, password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<User>('/auth/me'),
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
    request<DeletionResponse>(deletionUrl(`/categories/${id}`, options), { method: 'DELETE' }),
};

// Bottles
export const bottles = {
  list: (params?: { categoryId?: number; type?: string }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams();
    if (params?.categoryId) searchParams.set('categoryId', String(params.categoryId));
    if (params?.type) searchParams.set('type', params.type);
    const query = searchParams.toString();
    return request<Bottle[]>(`/bottles${query ? `?${query}` : ''}`, { signal });
  },
  create: (data: BottleInput) =>
    request<Bottle | Bottle[]>('/bottles', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: BottleUpdateInput) =>
    request<Bottle>(`/bottles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  /** What deleting the bottle would change, without deleting it. */
  deletionImpact: (id: number) => request<DeletionImpact>(`/bottles/${id}/deletion-impact`),
  delete: (id: number, options: DeleteOptions = {}) =>
    request<DeletionResponse>(deletionUrl(`/bottles/${id}`, options), { method: 'DELETE' }),
  exportFile: async (
    format: 'json' | 'csv',
    filters?: { categoryId?: number; type?: string; search?: string; location?: string },
  ) => {
    const searchParams = new URLSearchParams({ format });
    if (filters?.categoryId) searchParams.set('categoryId', String(filters.categoryId));
    if (filters?.type) searchParams.set('type', filters.type);
    if (filters?.search) searchParams.set('search', filters.search);
    if (filters?.location) searchParams.set('location', filters.location);
    const res = await send(`/bottles/export?${searchParams.toString()}`);
    const blob = await res.blob();
    downloadBlob(
      blob,
      attachmentFilename(res, `bottles-${new Date().toISOString().slice(0, 10)}.${format}`),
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
    request<DeletionResponse>(deletionUrl(`/ingredients/${id}`, options), { method: 'DELETE' }),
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
  update: (id: number, data: CocktailInput) =>
    request<Cocktail>(`/cocktails/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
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
    request<MenuRow>('/menus', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: MenuUpdateInput) =>
    request<UpdatedMenu>(`/menus/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) => request<MessageResponse>(`/menus/${id}`, { method: 'DELETE' }),
};

// Menu Bottles
export const menuBottles = {
  update: (id: number, data: MenuBottleUpdateInput) =>
    request<MenuBottle>(`/menu-bottles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  /** Applies the same change to these entries (`MenuBottle.id`) of the menu, all of them or none. */
  updateEntries: (
    menuId: number,
    ids: number[],
    changes: Omit<MenuBottleGroupUpdateInput, 'ids'>,
  ) =>
    request<MessageResponse>(`/menu-bottles/menu/${menuId}/entries`, {
      method: 'PUT',
      body: JSON.stringify({ ids, ...changes }),
    }),
  /** Adds these bottles at the end of a personal menu, in this order, all of them or none. */
  addBottles: (menuId: number, bottleIds: number[]) =>
    request<MessageResponse>(`/menu-bottles/menu/${menuId}/entries`, {
      method: 'POST',
      body: JSON.stringify({ bottleIds }),
    }),
  /** Removes these entries (`MenuBottle.id`) of the menu, all of them or none; a system menu keeps them as exclusions. */
  removeEntries: (menuId: number, ids: number[]) =>
    request<MessageResponse>(`/menu-bottles/menu/${menuId}/entries/remove`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  sync: (menuId: number) =>
    request<MenuSyncResponse>(`/menu-bottles/menu/${menuId}/sync`, { method: 'POST' }),
  /** `ids` lists every entry (`MenuBottle.id`) of the menu, in the new order: one transaction. */
  reorder: (menuId: number, ids: number[]) =>
    request<MessageResponse>(`/menu-bottles/menu/${menuId}/reorder`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  exclusions: (menuId: number) =>
    request<MenuBottleExclusion[]>(`/menu-bottles/menu/${menuId}/exclusions`),
  /** Removes these bottles from a system menu, all of them or none. */
  exclude: (menuId: number, bottleIds: number[]) =>
    request<MessageResponse>(`/menu-bottles/menu/${menuId}/exclusions`, {
      method: 'POST',
      body: JSON.stringify({ bottleIds }),
    }),
  /** Puts these excluded bottles back at the end of the menu, all of them or none. */
  restore: (menuId: number, bottleIds: number[]) =>
    request<MessageResponse>(`/menu-bottles/menu/${menuId}/exclusions/restore`, {
      method: 'POST',
      body: JSON.stringify({ bottleIds }),
    }),
};

// Menu Sections
export const menuSections = {
  create: (menuId: number, data: MenuSectionInput) =>
    request<MenuSection>(`/menu-sections/menu/${menuId}/sections`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: number, data: MenuSectionUpdateInput) =>
    request<MenuSection>(`/menu-sections/sections/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  delete: (id: number) =>
    request<MessageResponse>(`/menu-sections/sections/${id}`, { method: 'DELETE' }),
  reorder: (menuId: number, sectionIds: number[]) =>
    request<MessageResponse>(`/menu-sections/menu/${menuId}/sections/reorder`, {
      method: 'POST',
      body: JSON.stringify({ sectionIds }),
    }),
};

// Public
export const publicApi = {
  listMenus: (signal?: AbortSignal) => request<MenuSummary[]>('/public/menus', { signal }),
  getMenu: (slug: string, signal?: AbortSignal) =>
    request<PublicMenu>(`/public/menus/${slug}`, { signal }),
  getCocktail: (id: number, signal?: AbortSignal) =>
    request<PublicCocktail>(`/public/cocktails/${id}`, { signal }),
  exportCocktail: (id: number) => requestCocktailExport(`/public/cocktails/${id}/export`, id),
  getSettings: () => request<SiteSettings>('/public/settings'),
  listUnits: (signal?: AbortSignal) => request<Unit[]>('/public/units', { signal }),
};

// Shortages
export const shortages = {
  list: (signal?: AbortSignal) => request<Shortage[]>('/shortages', { signal }),
};

// Availability
export const availability = {
  getAllCocktails: (signal?: AbortSignal) =>
    request<CocktailAvailabilities>('/availability/cocktails', { signal }),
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
