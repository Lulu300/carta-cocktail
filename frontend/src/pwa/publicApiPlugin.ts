/**
 * Workbox runtime-caching callbacks for guest `/api/public/` reads.
 * Imported at build time by `vite.config.ts` and never bundled into the browser entry chunk.
 * Each callback is serialized standalone into `sw.js` by `workbox-build`, so none of them
 * may reference outer-scope variables or helpers.
 */

interface LatestPublicEntry {
  seq: number;
  status: number;
  data: unknown;
}

interface PublicApiTracker {
  seq: number;
  latest: Map<string, LatestPublicEntry>;
  waiters: Map<string, Set<string>>;
}

interface PublicApiPluginState {
  seq?: number;
  parsedData?: unknown;
}

interface SwGlobalScope {
  cartaPublicApi?: PublicApiTracker;
  clients?: {
    get(id: string): Promise<{ postMessage(message: unknown): void } | undefined>;
  };
}

interface RouteMatchContext {
  url: URL;
  request: Request;
  sameOrigin: boolean;
}

interface WorkboxCallbackContext {
  request: Request;
  event: Event;
  state?: Record<string, unknown>;
}

/**
 * Matches only unauthenticated guest reads of `/api/public/`.
 * Admin requests carry an `Authorization` header and skip the service worker cache completely.
 */
export function isPublicApiCacheableRequest({
  url,
  request,
  sameOrigin,
}: RouteMatchContext): boolean {
  return (
    sameOrigin &&
    url.pathname.startsWith('/api/public/') &&
    !request.headers.has('Authorization') &&
    // The link preview pages of /api/public/share/ are documents, not menu data
    request.mode !== 'navigate'
  );
}

/**
 * Filters cacheable statuses before buffering or ordering: 200 for any public API path,
 * and 404 for single menu or cocktail endpoints so a withdrawn item supersedes the last 200.
 */
export const publicApiCacheabilityPlugin = {
  cacheWillUpdate: async ({
    request,
    response,
  }: {
    request: Request;
    response: Response;
  }): Promise<Response | null> => {
    if (response.status === 200) return response;
    const path = new URL(request.url).pathname;
    return response.status === 404 && /^\/api\/public\/(menus|cocktails)\/[^/]+$/.test(path)
      ? response
      : null;
  },
};

/**
 * Orders concurrent responses by request sequence after buffering the full body, tracks
 * clients served from the 3 s or offline fallback, and delivers the fresh 200/404 response
 * to waiting guest tabs without extra network traffic.
 */
export const publicApiRefreshPlugin = {
  requestWillFetch: async ({
    request,
    state,
  }: {
    request: Request;
    state?: Record<string, unknown>;
  }): Promise<Request> => {
    const scope = globalThis as unknown as SwGlobalScope;
    const tracker = (scope.cartaPublicApi ??= { seq: 0, latest: new Map(), waiters: new Map() });
    (state as PublicApiPluginState).seq = ++tracker.seq;
    return request;
  },

  cachedResponseWillBeUsed: async ({
    request,
    cachedResponse,
    event,
  }: WorkboxCallbackContext & {
    cachedResponse?: Response;
  }): Promise<Response | undefined> => {
    if (!cachedResponse) return undefined;
    const clientId = (event as { clientId?: string }).clientId;
    if (clientId) {
      const scope = globalThis as unknown as SwGlobalScope;
      const tracker = (scope.cartaPublicApi ??= { seq: 0, latest: new Map(), waiters: new Map() });
      const path = new URL(request.url).pathname;
      const waiters = tracker.waiters.get(path) ?? new Set<string>();
      tracker.waiters.set(path, waiters);
      waiters.add(clientId);
      try {
        const client = await scope.clients?.get(clientId);
        client?.postMessage({ type: 'carta:public-fallback', path });
      } catch {
        // Leave the cached fallback unaffected if the tab cannot receive messages.
      }
    }
    return cachedResponse;
  },

  cacheWillUpdate: async ({
    request,
    response,
    event,
    state,
  }: WorkboxCallbackContext & {
    response: Response;
  }): Promise<Response | null> => {
    // Buffer the entire body before checking sequence order so a slow-streaming older 200
    // cannot finish cache.put after a faster, newer 404 or 200 already updated the cache.
    const body = await response.arrayBuffer();
    const path = new URL(request.url).pathname;
    const scope = globalThis as unknown as SwGlobalScope;
    const tracker = (scope.cartaPublicApi ??= { seq: 0, latest: new Map(), waiters: new Map() });
    const pluginState = state as PublicApiPluginState;
    const current = tracker.latest.get(path);
    if (pluginState.seq && current && pluginState.seq < current.seq) {
      const clientId = (event as { clientId?: string }).clientId;
      if (clientId && tracker.waiters.get(path)?.delete(clientId)) {
        void scope.clients
          ?.get(clientId)
          .then((client) =>
            client?.postMessage({
              type: 'carta:public-updated',
              path,
              status: current.status,
              data: current.data,
            }),
          )
          .catch(() => undefined);
      }
      return null;
    }
    let data: unknown = null;
    if (response.status === 200) {
      try {
        data = JSON.parse(new TextDecoder().decode(body));
      } catch {
        data = undefined;
      }
    }
    if (pluginState.seq)
      tracker.latest.set(path, { seq: pluginState.seq, status: response.status, data });
    pluginState.parsedData = data;
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  },

  cacheDidUpdate: async ({
    request,
    newResponse,
    state,
  }: {
    request: Request;
    newResponse: Response;
    state?: Record<string, unknown>;
  }): Promise<void> => {
    const scope = globalThis as unknown as SwGlobalScope;
    const tracker = scope.cartaPublicApi;
    if (!tracker) return;
    const path = new URL(request.url).pathname;
    const pluginState = state as PublicApiPluginState;
    const current = tracker.latest.get(path);
    if (pluginState.seq && current && pluginState.seq < current.seq) return;
    const waiting = tracker.waiters.get(path);
    if (!waiting || waiting.size === 0) return;
    const status = newResponse.status;
    const data = status === 404 ? null : pluginState.parsedData;
    if (status === 200 && data === undefined) return;
    const clientIds = [...waiting];
    waiting.clear();
    await Promise.all(
      clientIds.map(async (id) => {
        try {
          const client = await scope.clients?.get(id);
          client?.postMessage({ type: 'carta:public-updated', path, status, data });
        } catch {
          // Ignore closed tabs; Cache Storage already holds the updated response.
        }
      }),
    );
  },
};
