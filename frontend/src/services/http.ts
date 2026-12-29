import type {
  CocktailAvailabilities,
  LoginResponse,
  MenuSummary,
  PublicCocktail,
  PublicMenu,
  SiteSettings,
  Unit,
  User,
} from '../types';
import i18n from '../i18n';
import { FALLBACK_LANGUAGE } from '../utils/localization';
import { clearSessionToken, readSessionToken, sessionGeneration } from './sessionToken';

const API_BASE = '/api';
const LOGIN_URL = '/auth/login';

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

// A rejected request may have ended this login or used an already superseded
// token. Only the former explains the redirect, until the next session starts.
const expirations = new WeakMap<ApiError, number>();

export function endedCurrentSession(error: ApiError): boolean {
  readSessionToken();
  return expirations.get(error) === sessionGeneration;
}

function handleUnauthorized(url: string, requestToken: string | null, error: ApiError): void {
  // A 401 on login means wrong credentials, and without a token there is no session to end.
  if (requestToken === null || url === LOGIN_URL) return;
  // A late 401 for a request sent with an older token must not end the newer session.
  if (readSessionToken() !== requestToken) return;
  clearSessionToken(requestToken);
  expirations.set(error, sessionGeneration);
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
export async function send(
  url: string,
  init: RequestInit = {},
  onResponse?: (res: Response) => void,
): Promise<Response> {
  const token = readSessionToken();
  const res = await fetch(`${API_BASE}${url}`, {
    ...init,
    headers: buildHeaders(init, token),
  });
  onResponse?.(res);

  if (res.ok) return res;

  const body = await readErrorBody(res);
  // A request abandoned while its error body was read is not a rejected session, and not an error to show.
  if (init.signal?.aborted) throw init.signal.reason;
  const error = new ApiError(res.status, errorMessage(res.status, body), body, readRetryAfter(res));
  if (res.status === 401) handleUnauthorized(url, token, error);
  throw error;
}

export async function request<T>(
  url: string,
  init?: RequestInit,
  onResponse?: (res: Response) => void,
): Promise<T> {
  const res = await send(url, init, onResponse);
  // 204 No Content has no body to parse
  if (res.status === 204) return undefined as T;
  return res.json();
}

// Session endpoints used by AuthContext before any admin chunk is loaded.
export const authSession = {
  login: (email: string, password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<User>('/auth/me'),
};

// Public read endpoints loaded on guest pages.
export const publicReadApi = {
  listMenus: (signal?: AbortSignal, onResponse?: (res: Response) => void) =>
    request<MenuSummary[]>('/public/menus', { signal }, onResponse),
  getMenu: (slug: string, signal?: AbortSignal, onResponse?: (res: Response) => void) =>
    request<PublicMenu>(`/public/menus/${slug}`, { signal }, onResponse),
  getCocktail: (id: number, signal?: AbortSignal, onResponse?: (res: Response) => void) =>
    request<PublicCocktail>(`/public/cocktails/${id}`, { signal }, onResponse),
  getSettings: () => request<SiteSettings>('/public/settings'),
  listUnits: (signal?: AbortSignal, onResponse?: (res: Response) => void) =>
    request<Unit[]>('/public/units', { signal }, onResponse),
};

// Availability read endpoint shared with the public menu when an admin is signed in.
export const availability = {
  getAllCocktails: (signal?: AbortSignal) =>
    request<CocktailAvailabilities>('/availability/cocktails', { signal }),
};
