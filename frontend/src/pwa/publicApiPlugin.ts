/**
 * Workbox runtime-caching callbacks for guest `/api/public/` reads.
 * Imported at build time by `vite.config.ts` and never bundled into the browser entry chunk.
 * Each callback is serialized standalone into `sw.js` by `workbox-build`, so none of them
 * may reference outer-scope variables or helpers. No object spread either: `workbox-build`
 * compiles it to a helper that `sw.js` cannot reach, which only the built worker shows.
 */

interface LatestPublicEntry {
  seq: number;
  done: boolean;
}

interface PublicApiTracker {
  epoch: string;
  seq: number;
  /** The last request sent for each path, whatever its outcome. */
  started: Map<string, number>;
  latest: Map<string, LatestPublicEntry>;
  waiters: Map<string, Map<string, number>>;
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
  caches?: {
    open(cacheName: string): Promise<{
      match(request: Request): Promise<Response | undefined>;
      put(request: Request, response: Response): Promise<void>;
    }>;
  };
  navigator?: { onLine: boolean };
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

/** The callbacks `fetchDidFail` reaches through `this`, the plugin Workbox calls it on. */
interface PublicApiResponseCallbacks {
  requestWillFetch(context: Omit<WorkboxCallbackContext, 'event'>): Promise<Request>;
  cacheWillUpdate(
    context: WorkboxCallbackContext & { response: Response },
  ): Promise<Response | null>;
  cacheDidUpdate(
    context: Omit<WorkboxCallbackContext, 'event'> & { newResponse: Response },
  ): Promise<void>;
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
 * Orders concurrent responses by per-worker monotonic sequence after buffering the full body,
 * stamps direct and fallback responses with synthetic `X-Carta-Sw-*` headers so the page can
 * tie each result to its own request, keeps metadata bounded without retaining parsed JSON,
 * and delivers fresh 200/404 responses to waiting guest tabs without extra network traffic.
 * Only a request that failed without any answer is sent again (see `fetchDidFail`).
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
    const tracker = (scope.cartaPublicApi ??= {
      epoch: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      seq: 0,
      started: new Map(),
      latest: new Map(),
      waiters: new Map(),
    });
    const seq = ++tracker.seq;
    (state as PublicApiPluginState).seq = seq;
    const path = new URL(request.url).pathname;
    tracker.started.delete(path);
    tracker.started.set(path, seq);
    if (tracker.started.size > 100) {
      const oldest = tracker.started.keys().next().value;
      if (oldest !== undefined) tracker.started.delete(oldest);
    }
    return request;
  },

  /**
   * When a connection comes back, the page can be online a moment before this worker: its
   * single read then fails here, and no other `online` event follows. The page already has the
   * fallback, so try again in the background, at most three times and only while a tab still
   * waits and no newer request for the path has started. A device that reports itself offline
   * sends nothing: the page asks again on its `online` event.
   * Not an arrow function: `this` is the plugin, whose other callbacks order and deliver the answer.
   */
  fetchDidFail: async function (
    this: PublicApiResponseCallbacks,
    { request, event, state }: WorkboxCallbackContext,
  ): Promise<void> {
    const scope = globalThis as unknown as SwGlobalScope;
    const tracker = scope.cartaPublicApi;
    let seq = (state as PublicApiPluginState | undefined)?.seq;
    const path = new URL(request.url).pathname;
    const isDetail = /^\/api\/public\/(menus|cocktails)\/[^/]+$/.test(path);
    // The paths the page refreshes in place (publicGuestQueryForPath in src/queries/keys.ts)
    const isRefreshed = isDetail || /^\/api\/public\/(menus|units)$/.test(path);
    if (!tracker || !seq || !isRefreshed || request.signal.aborted) return;

    const retry = async () => {
      for (const delay of [500, 1500, 4000]) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (scope.navigator?.onLine === false) continue;
        const waiting = [...(tracker.waiters.get(path)?.keys() ?? [])];
        const tabs = await Promise.all(waiting.map((id) => scope.clients?.get(id)));
        if (!tabs.some(Boolean) || tracker.started.get(path) !== seq) return;

        const retryState: Record<string, unknown> = {};
        await this.requestWillFetch({ request, state: retryState });
        seq = (retryState as PublicApiPluginState).seq;
        let response: Response;
        try {
          response = await fetch(request.clone());
        } catch {
          continue; // Still no network
        }
        // The server answered: an error is its own, as for a first request
        if (response.status !== 200 && !(isDetail && response.status === 404)) return;
        const kept = await this.cacheWillUpdate({ request, response, event, state: retryState });
        if (!kept) return;
        const cache = await scope.caches?.open('public-api');
        await cache?.put(request, kept.clone());
        await this.cacheDidUpdate({ request, newResponse: kept, state: retryState });
        return;
      }
    };
    // Keeps the worker alive without delaying the fallback, which Workbox serves on return.
    (event as unknown as { waitUntil(promise: Promise<void>): void }).waitUntil(retry());
  },

  fetchDidSucceed: async ({
    response,
    state,
  }: {
    request: Request;
    response: Response;
    state?: Record<string, unknown>;
  }): Promise<Response> => {
    const scope = globalThis as unknown as SwGlobalScope;
    const seq = (state as PublicApiPluginState | undefined)?.seq;
    const epoch = scope.cartaPublicApi?.epoch;
    if (!seq || !epoch || response.type === 'opaque') return response;
    if (response.status !== 200 && response.status !== 404) return response;
    const headers = new Headers(response.headers);
    headers.set('X-Carta-Sw-Seq', `${epoch}:${seq}`);
    headers.delete('X-Carta-Sw-Fallback');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },

  cachedResponseWillBeUsed: async ({
    request,
    cachedResponse,
    event,
    state,
  }: WorkboxCallbackContext & {
    cachedResponse?: Response;
  }): Promise<Response | undefined> => {
    if (!cachedResponse) return undefined;
    const scope = globalThis as unknown as SwGlobalScope;
    const tracker = (scope.cartaPublicApi ??= {
      epoch: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      seq: 0,
      started: new Map(),
      latest: new Map(),
      waiters: new Map(),
    });
    const pluginState = (state ?? {}) as PublicApiPluginState;
    const seq = (pluginState.seq ??= ++tracker.seq);
    const token = `${tracker.epoch}:${seq}`;
    const path = new URL(request.url).pathname;
    const clientId = (event as { clientId?: string }).clientId;

    const touch = <V>(map: Map<string, V>, key: string, value: V, limit: number) => {
      map.delete(key);
      map.set(key, value);
      if (map.size > limit) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
    };

    if (clientId) {
      const waiters = tracker.waiters.get(path) ?? new Map<string, number>();
      touch(tracker.waiters, path, waiters, 100);
      touch(waiters, clientId, Math.max(waiters.get(clientId) ?? 0, seq), 32);
      const drop = () => {
        waiters.delete(clientId);
        if (waiters.size === 0) tracker.waiters.delete(path);
      };
      try {
        const client = await scope.clients?.get(clientId);
        if (client) client.postMessage({ type: 'carta:public-fallback', path, seq: token });
        else drop();
      } catch {
        drop();
      }
    }

    const headers = new Headers(cachedResponse.headers);
    headers.set('X-Carta-Sw-Seq', token);
    headers.set('X-Carta-Sw-Fallback', '1');
    return new Response(cachedResponse.body, {
      status: cachedResponse.status,
      statusText: cachedResponse.statusText,
      headers,
    });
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
    const tracker = (scope.cartaPublicApi ??= {
      epoch: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      seq: 0,
      started: new Map(),
      latest: new Map(),
      waiters: new Map(),
    });
    const pluginState = state as PublicApiPluginState;
    const current = tracker.latest.get(path);

    const catchUpClient = async (clientId: string, latestSeq: number) => {
      const waiting = tracker.waiters.get(path);
      const waiterSeq = waiting?.get(clientId);
      if (waiterSeq === undefined || waiterSeq > latestSeq) return;
      waiting?.delete(clientId);
      if (waiting && waiting.size === 0) tracker.waiters.delete(path);
      try {
        const cache = await scope.caches?.open('public-api');
        const latestRes = await cache?.match(request);
        const client = latestRes ? await scope.clients?.get(clientId) : undefined;
        if (!latestRes || !client) return;
        const data = latestRes.status === 404 ? null : await latestRes.json();
        client.postMessage({
          type: 'carta:public-updated',
          path,
          seq: `${tracker.epoch}:${latestSeq}`,
          status: latestRes.status,
          data,
        });
      } catch {
        // Ignore closed tabs or unreadable cached payloads.
      }
    };

    if (pluginState.seq && current && pluginState.seq < current.seq) {
      const clientId = (event as { clientId?: string }).clientId;
      if (clientId && current.done) await catchUpClient(clientId, current.seq);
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
    if (pluginState.seq) {
      tracker.latest.delete(path);
      tracker.latest.set(path, { seq: pluginState.seq, done: false });
      if (tracker.latest.size > 100) {
        const oldest = tracker.latest.keys().next().value;
        if (oldest !== undefined) tracker.latest.delete(oldest);
      }
    }
    pluginState.parsedData = data;
    const headers = new Headers(response.headers);
    headers.delete('X-Carta-Sw-Seq');
    headers.delete('X-Carta-Sw-Fallback');
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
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
    const seq = pluginState.seq;
    const current = tracker.latest.get(path);
    if (seq && current && seq < current.seq) return;
    if (current && (!seq || current.seq === seq)) current.done = true;

    const status = newResponse.status;
    const data = status === 404 ? null : pluginState.parsedData;
    pluginState.parsedData = undefined;
    const waiting = tracker.waiters.get(path);
    if (!waiting || waiting.size === 0 || (status === 200 && data === undefined)) return;

    const entries = [...waiting.entries()];
    for (const [id, waiterSeq] of entries) {
      if (!seq || waiterSeq <= seq) waiting.delete(id);
    }
    const token = seq ? `${tracker.epoch}:${seq}` : undefined;
    await Promise.all(
      entries.map(async ([id]) => {
        try {
          const client = await scope.clients?.get(id);
          if (client) {
            client.postMessage({ type: 'carta:public-updated', path, seq: token, status, data });
          } else {
            waiting.delete(id);
          }
        } catch {
          waiting.delete(id);
        }
      }),
    );
    if (waiting.size === 0) tracker.waiters.delete(path);
  },
};
