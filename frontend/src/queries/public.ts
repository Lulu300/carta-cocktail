import { useLayoutEffect } from 'react';
import {
  onlineManager,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import {
  clearPublicFallbackPath,
  hasPublicFallbackPath,
  markPublicFallbackPath,
  publicFallbackVersion,
  subscribePublicRefresh,
} from '../pwa/menuRefresh';
import { ApiError, publicReadApi as publicApi } from '../services/http';
import type { PublicCocktail, PublicMenu, MenuSummary, Unit } from '../types';
import { qk, type PublicViewer } from './keys';

// A menu rarely changes during an evening: a guest coming back from a cocktail
// gets the menu from the cache, without a request on a saturated bar network.
const GUEST_STALE_TIME = 5 * 60_000;

/**
 * The request sends the stored token, so the viewer follows the token rather than
 * the user (still unknown while the token is being checked at startup).
 */
function usePublicViewer(): PublicViewer {
  const { token } = useAuth();
  return token ? 'admin' : 'guest';
}

/**
 * The service worker answers these requests from its cache. TanStack Query only learns that
 * the network went down from the `offline` event: in the default `online` mode, a request made
 * after that event would never start, though the service worker has the answer. `offlineFirst`
 * sends it once and shows the error state when nothing is cached (see `shouldRetryQuery`).
 */
const OFFLINE_FIRST = { networkMode: 'offlineFirst' } as const;

/**
 * Admin pages do not invalidate the public queries: an admin previewing a menu
 * they just edited sees the cached version at once, refreshed in the background.
 */
function staleTimeFor(viewer: PublicViewer): number {
  return viewer === 'admin' ? 0 : GUEST_STALE_TIME;
}

/** A 404 means the page does not exist (or is not published); anything else may be retried. */
export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Subscribes guest views to service-worker fallback/late-update messages before the
 * query's first fetch runs, and detaches when an admin session is active.
 */
function useGuestRefreshSync(viewer: PublicViewer): void {
  const queryClient = useQueryClient();
  useLayoutEffect(() => {
    if (viewer !== 'guest') return;
    return subscribePublicRefresh(queryClient);
  }, [queryClient, viewer]);
}

function finishGuestRead(
  queryClient: QueryClient,
  viewer: PublicViewer,
  path: string,
  wasOffline: boolean,
  fallbackBefore: number,
): void {
  if (viewer !== 'guest') return;
  if (wasOffline || !onlineManager.isOnline()) {
    markPublicFallbackPath(queryClient, path);
    return;
  }
  if (publicFallbackVersion(queryClient, path) === fallbackBefore) {
    clearPublicFallbackPath(queryClient, path);
  }
}

function guestAwareStaleTime(
  queryClient: QueryClient,
  viewer: PublicViewer,
  path: string,
  isAbsent = false,
): number {
  if (isAbsent || (viewer === 'guest' && hasPublicFallbackPath(queryClient, path))) return 0;
  return staleTimeFor(viewer);
}

export function usePublicMenus(): UseQueryResult<MenuSummary[], Error> {
  const viewer = usePublicViewer();
  const queryClient = useQueryClient();
  const path = '/api/public/menus';
  useGuestRefreshSync(viewer);
  return useQuery({
    queryKey: qk.publicMenus,
    queryFn: async ({ signal }) => {
      const wasOffline = !onlineManager.isOnline();
      const fallbackBefore = publicFallbackVersion(queryClient, path);
      const menus = await publicApi.listMenus(signal);
      finishGuestRead(queryClient, viewer, path, wasOffline, fallbackBefore);
      return menus;
    },
    staleTime: () => guestAwareStaleTime(queryClient, viewer, path),
    ...OFFLINE_FIRST,
  });
}

/**
 * A rejected refresh keeps the last data. Store a confirmed absence as null so that
 * a later network failure cannot bring the old menu or recipe back. Check again on
 * the next visit in case the admin has republished it.
 */
function usePublicDetail<T>(
  viewer: PublicViewer,
  queryKey: QueryKey,
  path: string,
  load: (signal: AbortSignal) => Promise<T>,
): UseQueryResult<T | null, Error> {
  const queryClient = useQueryClient();
  useGuestRefreshSync(viewer);
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const wasOffline = !onlineManager.isOnline();
      const fallbackBefore = publicFallbackVersion(queryClient, path);
      try {
        const result = await load(signal);
        finishGuestRead(queryClient, viewer, path, wasOffline, fallbackBefore);
        return result;
      } catch (error) {
        if (isNotFoundError(error)) {
          finishGuestRead(queryClient, viewer, path, wasOffline, fallbackBefore);
          return null;
        }
        throw error;
      }
    },
    staleTime: ({ state }) => guestAwareStaleTime(queryClient, viewer, path, state.data === null),
    ...OFFLINE_FIRST,
  });
}

export function usePublicMenu(slug: string): UseQueryResult<PublicMenu | null, Error> {
  const viewer = usePublicViewer();
  return usePublicDetail(
    viewer,
    qk.publicMenu(slug, viewer),
    `/api/public/menus/${slug}`,
    (signal) => publicApi.getMenu(slug, signal),
  );
}

/**
 * The menu as the cache already holds it, without a request: undefined on a direct visit.
 * The cocktail page reads the menu's name and the cocktail's section from it.
 */
export function useCachedPublicMenu(slug: string | undefined): PublicMenu | undefined {
  const viewer = usePublicViewer();
  const queryClient = useQueryClient();
  if (!slug) return undefined;
  return queryClient.getQueryData<PublicMenu | null>(qk.publicMenu(slug, viewer)) ?? undefined;
}

export function usePublicCocktail(id: number): UseQueryResult<PublicCocktail | null, Error> {
  const viewer = usePublicViewer();
  return usePublicDetail(
    viewer,
    qk.publicCocktail(id, viewer),
    `/api/public/cocktails/${id}`,
    (signal) => publicApi.getCocktail(id, signal),
  );
}

/**
 * The units a recipe converts its quantities into, shared by its lines and by the next recipes.
 * `enabled` is false for a line that cannot be converted: such a recipe never requests them.
 */
export function usePublicUnits(enabled: boolean): UseQueryResult<Unit[], Error> {
  const viewer = usePublicViewer();
  const queryClient = useQueryClient();
  const path = '/api/public/units';
  useGuestRefreshSync(viewer);
  return useQuery({
    queryKey: qk.publicUnits,
    queryFn: async ({ signal }) => {
      const wasOffline = !onlineManager.isOnline();
      const fallbackBefore = publicFallbackVersion(queryClient, path);
      const units = await publicApi.listUnits(signal);
      finishGuestRead(queryClient, viewer, path, wasOffline, fallbackBefore);
      return units;
    },
    staleTime: () => guestAwareStaleTime(queryClient, viewer, path),
    enabled,
    ...OFFLINE_FIRST,
  });
}
