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
  beginGuestRead,
  endGuestRead,
  hasPublicFallbackPath,
  readGuestResponseMeta,
  resolveGuestRead,
  subscribePublicRefresh,
  type GuestResponseMeta,
} from '../pwa/menuRefresh';
import { ApiError, publicReadApi as publicApi } from '../services/http';
import type { PublicCocktail, PublicMenu, MenuSummary, Unit } from '../types';
import { publicQk, type PublicViewer } from './publicKeys';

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

async function runGuestRead<T>(
  queryClient: QueryClient,
  viewer: PublicViewer,
  path: string,
  load: (onResponse?: (res: Response) => void) => Promise<T>,
): Promise<T> {
  if (viewer !== 'guest') return load();
  let meta: GuestResponseMeta | undefined;
  const read = beginGuestRead(queryClient, path);
  try {
    const result = await load((res) => {
      meta = readGuestResponseMeta(res);
    });
    return resolveGuestRead(queryClient, path, read, result, meta, onlineManager.isOnline());
  } finally {
    endGuestRead(queryClient, path);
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
    queryKey: publicQk.publicMenus,
    queryFn: ({ signal }) =>
      runGuestRead(queryClient, viewer, path, (onResponse) =>
        publicApi.listMenus(signal, onResponse),
      ),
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
  load: (signal: AbortSignal, onResponse?: (res: Response) => void) => Promise<T>,
): UseQueryResult<T | null, Error> {
  const queryClient = useQueryClient();
  useGuestRefreshSync(viewer);
  return useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      runGuestRead(queryClient, viewer, path, async (onResponse) => {
        try {
          return await load(signal, onResponse);
        } catch (error) {
          if (isNotFoundError(error)) return null;
          throw error;
        }
      }),
    staleTime: ({ state }) => guestAwareStaleTime(queryClient, viewer, path, state.data === null),
    ...OFFLINE_FIRST,
  });
}

export function usePublicMenu(slug: string): UseQueryResult<PublicMenu | null, Error> {
  const viewer = usePublicViewer();
  return usePublicDetail(
    viewer,
    publicQk.publicMenu(slug, viewer),
    `/api/public/menus/${slug}`,
    (signal, onResponse) => publicApi.getMenu(slug, signal, onResponse),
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
  return (
    queryClient.getQueryData<PublicMenu | null>(publicQk.publicMenu(slug, viewer)) ?? undefined
  );
}

export function usePublicCocktail(id: number): UseQueryResult<PublicCocktail | null, Error> {
  const viewer = usePublicViewer();
  return usePublicDetail(
    viewer,
    publicQk.publicCocktail(id, viewer),
    `/api/public/cocktails/${id}`,
    (signal, onResponse) => publicApi.getCocktail(id, signal, onResponse),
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
    queryKey: publicQk.publicUnits,
    queryFn: ({ signal }) =>
      runGuestRead(queryClient, viewer, path, (onResponse) =>
        publicApi.listUnits(signal, onResponse),
      ),
    staleTime: () => guestAwareStaleTime(queryClient, viewer, path),
    enabled,
    ...OFFLINE_FIRST,
  });
}
