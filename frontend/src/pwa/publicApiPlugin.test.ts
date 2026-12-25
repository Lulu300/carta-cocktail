import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import {
  isPublicApiCacheableRequest,
  publicApiCacheabilityPlugin,
  publicApiRefreshPlugin,
} from './publicApiPlugin';

type AnyFn = (...args: never[]) => unknown;

/**
 * Re-evaluates a callback from its source string, exactly as `workbox-build` does when
 * emitting `sw.js`, ensuring no callback relies on outer-scope bindings.
 */
function serializeCallback<T extends AnyFn>(fn: T): T {
  return new Function(`return (${fn.toString()})`)() as T;
}

interface MockClients {
  sent: Record<string, unknown[]>;
  failingIds: Set<string>;
}

const ORIGIN = 'https://menu.example';

function makeRequest(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, { headers });
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeEvent(clientId = 'tabA'): Event {
  return Object.assign(new Event('fetch'), { clientId });
}

function installSwGlobals(): MockClients {
  const state: MockClients = { sent: { tabA: [], tabB: [] }, failingIds: new Set() };
  Reflect.deleteProperty(globalThis, 'cartaPublicApi');
  Object.defineProperty(globalThis, 'clients', {
    configurable: true,
    writable: true,
    value: {
      get: async (id: string) => {
        if (state.failingIds.has(id)) throw new Error('Tab closed');
        if (!(id in state.sent)) return undefined;
        return {
          postMessage: (msg: unknown) => {
            state.sent[id]!.push(msg);
          },
        };
      },
    },
  });
  return state;
}

describe('publicApiPlugin (Workbox callbacks)', () => {
  let clients: MockClients;

  beforeEach(() => {
    clients = installSwGlobals();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'cartaPublicApi');
    Reflect.deleteProperty(globalThis, 'clients');
  });

  it('matches only same-origin unauthenticated non-navigate /api/public/ requests', () => {
    const matcher = serializeCallback(isPublicApiCacheableRequest);
    const url = new URL(`${ORIGIN}/api/public/menus/summer`);
    expect(
      matcher({ url, request: makeRequest('/api/public/menus/summer'), sameOrigin: true }),
    ).toBe(true);
    expect(
      matcher({
        url,
        request: makeRequest('/api/public/menus/summer', { Authorization: 'Bearer secret' }),
        sameOrigin: true,
      }),
    ).toBe(false);
    expect(
      matcher({ url, request: makeRequest('/api/public/menus/summer'), sameOrigin: false }),
    ).toBe(false);
    expect(
      matcher({
        url: new URL(`${ORIGIN}/api/menus`),
        request: makeRequest('/api/menus'),
        sameOrigin: true,
      }),
    ).toBe(false);
    const navigateReq = { headers: new Headers(), mode: 'navigate' } as Request;
    expect(
      matcher({
        url: new URL(`${ORIGIN}/api/public/share/menu/summer`),
        request: navigateReq,
        sameOrigin: true,
      }),
    ).toBe(false);
  });

  it('caches 200 on any public path and 404 only on single menu or cocktail paths', async () => {
    const filter = serializeCallback(publicApiCacheabilityPlugin.cacheWillUpdate);
    const ok = makeJsonResponse([]);
    expect(await filter({ request: makeRequest('/api/public/menus'), response: ok })).toBe(ok);

    const menu404 = makeJsonResponse({ error: 'Not found' }, 404);
    expect(
      await filter({ request: makeRequest('/api/public/menus/summer'), response: menu404 }),
    ).toBe(menu404);
    const cocktail404 = makeJsonResponse({ error: 'Not found' }, 404);
    expect(
      await filter({ request: makeRequest('/api/public/cocktails/7'), response: cocktail404 }),
    ).toBe(cocktail404);
    expect(
      await filter({
        request: makeRequest('/api/public/menus'),
        response: makeJsonResponse({ error: 'Not found' }, 404),
      }),
    ).toBeNull();
    expect(
      await filter({
        request: makeRequest('/api/public/menus/summer'),
        response: makeJsonResponse({ error: 'Down' }, 503),
      }),
    ).toBeNull();
  });

  it('updates a fallback tab as soon as another tab receives a newer 404 and rejects the older 200', async () => {
    // Run directly on exported callbacks for V8 coverage, and also assert serialized callbacks work
    const req1 = makeRequest('/api/public/menus/summer');
    const req2 = makeRequest('/api/public/menus/summer');
    const state1: Record<string, unknown> = {};
    const state2: Record<string, unknown> = {};

    await publicApiRefreshPlugin.requestWillFetch({ request: req1, state: state1 });
    const fallback = makeJsonResponse({ slug: 'summer', name: 'Old' }, 200);
    expect(
      await publicApiRefreshPlugin.cachedResponseWillBeUsed({
        request: req1,
        cachedResponse: fallback,
        event: makeEvent('tabA'),
        state: state1,
      }),
    ).toBe(fallback);

    // Tab B requests the same menu and gets a fast 404
    await publicApiRefreshPlugin.requestWillFetch({ request: req2, state: state2 });
    const res404 = makeJsonResponse({ error: 'Not found' }, 404);
    const kept2 = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req2,
      response: res404,
      event: makeEvent('tabB'),
      state: state2,
    });
    expect(kept2?.status).toBe(404);
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: req2,
      newResponse: kept2!.clone(),
      state: state2,
    });

    // Tab A immediately gets the 404 update; Tab B received it directly so gets no SW message
    expect(clients.sent.tabA).toEqual([
      { type: 'carta:public-fallback', path: '/api/public/menus/summer' },
      { type: 'carta:public-updated', path: '/api/public/menus/summer', status: 404, data: null },
    ]);
    expect(clients.sent.tabB).toEqual([]);

    // Older 200 from Tab A arrives later and is rejected without replacing the 404
    const stale200 = makeJsonResponse({ slug: 'summer', name: 'Stale' }, 200);
    expect(
      await publicApiRefreshPlugin.cacheWillUpdate({
        request: req1,
        response: stale200,
        event: makeEvent('tabA'),
        state: state1,
      }),
    ).toBeNull();
  });

  it('forwards the latest state if a fallback tab enters waiters after a newer response already updated', async () => {
    const req1 = makeRequest('/api/public/menus/summer');
    const req2 = makeRequest('/api/public/menus/summer');
    const state1: Record<string, unknown> = {};
    const state2: Record<string, unknown> = {};

    // Req 1 starts first, Req 2 finishes and caches 404 before Tab A's fallback registers
    await publicApiRefreshPlugin.requestWillFetch({ request: req1, state: state1 });
    await publicApiRefreshPlugin.requestWillFetch({ request: req2, state: state2 });
    const kept2 = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req2,
      response: makeJsonResponse({ error: 'Not found' }, 404),
      event: makeEvent('tabB'),
      state: state2,
    });
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: req2,
      newResponse: kept2!.clone(),
      state: state2,
    });

    // Tab A now falls back and later Req 1 arrives and is rejected -> forwards the newer 404
    await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: req1,
      cachedResponse: makeJsonResponse({ slug: 'summer', name: 'Old' }, 200),
      event: makeEvent('tabA'),
      state: state1,
    });
    expect(
      await publicApiRefreshPlugin.cacheWillUpdate({
        request: req1,
        response: makeJsonResponse({ slug: 'summer', name: 'Stale' }, 200),
        event: makeEvent('tabA'),
        state: state1,
      }),
    ).toBeNull();

    await Promise.resolve();
    await Promise.resolve();
    expect(clients.sent.tabA).toEqual([
      { type: 'carta:public-fallback', path: '/api/public/menus/summer' },
      { type: 'carta:public-updated', path: '/api/public/menus/summer', status: 404, data: null },
    ]);
  });

  it('buffers a slow-streaming older 200 body before checking order so it cannot overwrite a newer 404', async () => {
    const req1 = makeRequest('/api/public/menus/winter');
    const req2 = makeRequest('/api/public/menus/winter');
    const state1: Record<string, unknown> = {};
    const state2: Record<string, unknown> = {};
    const cacheStore = new Map<string, { status: number; body: string }>();

    let releaseBody = () => {};
    const slowStream = new ReadableStream<Uint8Array>({
      start(controller) {
        releaseBody = () => {
          controller.enqueue(
            new TextEncoder().encode(JSON.stringify({ slug: 'winter', name: 'SlowBody' })),
          );
          controller.close();
        };
      },
    });

    await publicApiRefreshPlugin.requestWillFetch({ request: req1, state: state1 });
    const slow200 = new Response(slowStream, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const pendingPut1 = (async () => {
      const kept = await publicApiRefreshPlugin.cacheWillUpdate({
        request: req1,
        response: slow200,
        event: makeEvent('tabA'),
        state: state1,
      });
      if (!kept) return null;
      cacheStore.set('/api/public/menus/winter', { status: kept.status, body: await kept.text() });
      return kept;
    })();

    // While req1 body is still streaming, req2 completes with 404 and updates cache
    await publicApiRefreshPlugin.requestWillFetch({ request: req2, state: state2 });
    const kept2 = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req2,
      response: makeJsonResponse({ error: 'Not found' }, 404),
      event: makeEvent('tabB'),
      state: state2,
    });
    expect(kept2?.status).toBe(404);
    cacheStore.set('/api/public/menus/winter', {
      status: kept2!.status,
      body: await kept2!.text(),
    });

    // Now req1's slow body finishes: cacheWillUpdate rejects it and cache stays 404
    releaseBody();
    expect(await pendingPut1).toBeNull();
    expect(cacheStore.get('/api/public/menus/winter')?.status).toBe(404);
  });

  it('handles cold cache misses, invalid JSON 200 bodies, closed clients, and serialized execution', async () => {
    const serialized = {
      requestWillFetch: serializeCallback(publicApiRefreshPlugin.requestWillFetch),
      cachedResponseWillBeUsed: serializeCallback(publicApiRefreshPlugin.cachedResponseWillBeUsed),
      cacheWillUpdate: serializeCallback(publicApiRefreshPlugin.cacheWillUpdate),
      cacheDidUpdate: serializeCallback(publicApiRefreshPlugin.cacheDidUpdate),
    };

    // Cold cache miss sends nothing
    expect(
      await serialized.cachedResponseWillBeUsed({
        request: makeRequest('/api/public/menus/cold'),
        cachedResponse: undefined,
        event: makeEvent('tabA'),
        state: {},
      }),
    ).toBeUndefined();
    expect(clients.sent.tabA).toEqual([]);

    // cacheDidUpdate with no tracker is a no-op
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: makeRequest('/api/public/menus/cold'),
      newResponse: makeJsonResponse({ slug: 'cold' }, 200),
      state: {},
    });

    // Late 200 with invalid JSON does not post corrupted data
    const reqBad = makeRequest('/api/public/menus/bad');
    const badState: Record<string, unknown> = {};
    await publicApiRefreshPlugin.requestWillFetch({ request: reqBad, state: badState });
    await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: reqBad,
      cachedResponse: makeJsonResponse({ slug: 'bad', name: 'Old' }, 200),
      event: makeEvent('tabA'),
      state: badState,
    });
    const keptBad = await publicApiRefreshPlugin.cacheWillUpdate({
      request: reqBad,
      response: new Response('<html>proxy</html>', { status: 200 }),
      event: makeEvent('tabA'),
      state: badState,
    });
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: reqBad,
      newResponse: keptBad!.clone(),
      state: badState,
    });
    expect(clients.sent.tabA).toEqual([
      { type: 'carta:public-fallback', path: '/api/public/menus/bad' },
    ]);

    // Closed/failing client errors are swallowed cleanly in both fallback and update paths
    clients.failingIds.add('tabA');
    const reqClosed = makeRequest('/api/public/menus/closed');
    const closedState: Record<string, unknown> = {};
    await serialized.requestWillFetch({ request: reqClosed, state: closedState });
    await serialized.cachedResponseWillBeUsed({
      request: reqClosed,
      cachedResponse: makeJsonResponse({ slug: 'closed', name: 'Old' }, 200),
      event: makeEvent('tabA'),
      state: closedState,
    });
    const keptClosed = await serialized.cacheWillUpdate({
      request: reqClosed,
      response: makeJsonResponse({ slug: 'closed', name: 'Fresh' }, 200),
      event: makeEvent('tabA'),
      state: closedState,
    });
    await serialized.cacheDidUpdate({
      request: reqClosed,
      newResponse: keptClosed!.clone(),
      state: closedState,
    });

    // Stale cacheDidUpdate (seq < latest) is ignored
    const reqNewer = makeRequest('/api/public/menus/closed');
    const newerState: Record<string, unknown> = {};
    await publicApiRefreshPlugin.requestWillFetch({ request: reqNewer, state: newerState });
    await publicApiRefreshPlugin.cacheWillUpdate({
      request: reqNewer,
      response: makeJsonResponse({ slug: 'closed', name: 'Newer' }, 200),
      event: makeEvent('tabB'),
      state: newerState,
    });
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: reqClosed,
      newResponse: keptClosed!.clone(),
      state: closedState,
    });
  });
});
