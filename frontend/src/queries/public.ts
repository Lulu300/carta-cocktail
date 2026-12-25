import {
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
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

export function usePublicMenus(): UseQueryResult<MenuSummary[], Error> {
  const viewer = usePublicViewer();
  return useQuery({
    queryKey: qk.publicMenus,
    queryFn: ({ signal }) => publicApi.listMenus(signal),
    staleTime: staleTimeFor(viewer),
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
  load: (signal: AbortSignal) => Promise<T>,
): UseQueryResult<T | null, Error> {
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      try {
        return await load(signal);
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
    staleTime: ({ state }) => (state.data === null ? 0 : staleTimeFor(viewer)),
    ...OFFLINE_FIRST,
  });
}

export function usePublicMenu(slug: string): UseQueryResult<PublicMenu | null, Error> {
  const viewer = usePublicViewer();
  return usePublicDetail(viewer, qk.publicMenu(slug, viewer), (signal) =>
    publicApi.getMenu(slug, signal),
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
  return usePublicDetail(viewer, qk.publicCocktail(id, viewer), (signal) =>
    publicApi.getCocktail(id, signal),
  );
}

/**
 * The units a recipe converts its quantities into, shared by its lines and by the next recipes.
 * `enabled` is false for a line that cannot be converted: such a recipe never requests them.
 */
export function usePublicUnits(enabled: boolean): UseQueryResult<Unit[], Error> {
  const viewer = usePublicViewer();
  return useQuery({
    queryKey: qk.publicUnits,
    queryFn: ({ signal }) => publicApi.listUnits(signal),
    staleTime: staleTimeFor(viewer),
    enabled,
    ...OFFLINE_FIRST,
  });
}
