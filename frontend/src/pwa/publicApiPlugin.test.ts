import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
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

interface MockSwEnv {
  sent: Record<string, unknown[]>;
  failingIds: Set<string>;
  cacheStore: Map<string, Response>;
  putCache(request: Request, response: Response): void;
}

const ORIGIN = 'https://menu.example';

function makeRequest(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, { headers });
}

function makeJsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

function makeEvent(clientId = 'tabA'): Event {
  return Object.assign(new Event('fetch'), { clientId });
}

function installSwGlobals(): MockSwEnv {
  const state: MockSwEnv = {
    sent: { tabA: [], tabB: [] },
    failingIds: new Set(),
    cacheStore: new Map(),
    putCache(request: Request, response: Response) {
      state.cacheStore.set(new URL(request.url).pathname, response.clone());
    },
  };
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
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    writable: true,
    value: {
      open: async (name: string) => {
        expect(name).toBe('public-api');
        return {
          match: async (req: Request) => {
            const hit = state.cacheStore.get(new URL(req.url).pathname);
            return hit ? hit.clone() : undefined;
          },
          put: async (req: Request, res: Response) => state.putCache(req, res),
        };
      },
    },
  });
  return state;
}

describe('publicApiPlugin (Workbox callbacks)', () => {
  let env: MockSwEnv;

  beforeEach(() => {
    env = installSwGlobals();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'cartaPublicApi');
    Reflect.deleteProperty(globalThis, 'clients');
    Reflect.deleteProperty(globalThis, 'caches');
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

  it('stamps X-Carta-Sw-Seq on direct 200/404 responses, stamps fallback headers, and strips them before caching', async () => {
    const req1 = makeRequest('/api/public/menus/summer');
    const state1: Record<string, unknown> = {};
    await publicApiRefreshPlugin.requestWillFetch({ request: req1, state: state1 });
    const epoch = (globalThis as unknown as { cartaPublicApi: { epoch: string } }).cartaPublicApi
      .epoch;

    const direct200 = await publicApiRefreshPlugin.fetchDidSucceed({
      request: req1,
      response: makeJsonResponse({ slug: 'summer', name: 'Direct' }, 200, {
        'X-Carta-Sw-Fallback': '1',
      }),
      state: state1,
    });
    expect(direct200.headers.get('X-Carta-Sw-Seq')).toBe(`${epoch}:1`);
    expect(direct200.headers.get('X-Carta-Sw-Fallback')).toBeNull();

    const cached = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req1,
      response: direct200.clone(),
      event: makeEvent('tabA'),
      state: state1,
    });
    expect(cached?.headers.get('X-Carta-Sw-Seq')).toBeNull();
    expect(cached?.headers.get('X-Carta-Sw-Fallback')).toBeNull();

    // Direct 404 also receives X-Carta-Sw-Seq; 503 is returned untouched
    const req2 = makeRequest('/api/public/menus/summer');
    const state2: Record<string, unknown> = {};
    await publicApiRefreshPlugin.requestWillFetch({ request: req2, state: state2 });
    const direct404 = await publicApiRefreshPlugin.fetchDidSucceed({
      request: req2,
      response: makeJsonResponse({ error: 'Not found' }, 404),
      state: state2,
    });
    expect(direct404.headers.get('X-Carta-Sw-Seq')).toBe(`${epoch}:2`);
    expect(direct404.headers.get('X-Carta-Sw-Fallback')).toBeNull();

    const raw503 = makeJsonResponse({ error: 'Down' }, 503);
    expect(
      await publicApiRefreshPlugin.fetchDidSucceed({
        request: req2,
        response: raw503,
        state: state2,
      }),
    ).toBe(raw503);

    // Fallback response carries both X-Carta-Sw-Seq and X-Carta-Sw-Fallback: 1
    const req3 = makeRequest('/api/public/menus/summer');
    const state3: Record<string, unknown> = {};
    await publicApiRefreshPlugin.requestWillFetch({ request: req3, state: state3 });
    const fallback = await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: req3,
      cachedResponse: makeJsonResponse({ slug: 'summer', name: 'Cached' }, 200),
      event: makeEvent('tabA'),
      state: state3,
    });
    expect(fallback?.headers.get('X-Carta-Sw-Seq')).toBe(`${epoch}:3`);
    expect(fallback?.headers.get('X-Carta-Sw-Fallback')).toBe('1');
  });

  it('updates a fallback tab as soon as another tab receives a newer 404 and keeps zero JSON in latest', async () => {
    const req1 = makeRequest('/api/public/menus/summer');
    const req2 = makeRequest('/api/public/menus/summer');
    const state1: Record<string, unknown> = {};
    const state2: Record<string, unknown> = {};

    await publicApiRefreshPlugin.requestWillFetch({ request: req1, state: state1 });
    const epoch = (globalThis as unknown as { cartaPublicApi: { epoch: string } }).cartaPublicApi
      .epoch;
    const fallback = await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: req1,
      cachedResponse: makeJsonResponse({ slug: 'summer', name: 'Old' }, 200),
      event: makeEvent('tabA'),
      state: state1,
    });
    expect(fallback?.headers.get('X-Carta-Sw-Fallback')).toBe('1');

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
    env.putCache(req2, kept2!);
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: req2,
      newResponse: kept2!.clone(),
      state: state2,
    });

    // Tracker latest holds only { seq, done } with no retained JSON payload
    const tracker = (
      globalThis as unknown as {
        cartaPublicApi: { latest: Map<string, Record<string, unknown>> };
      }
    ).cartaPublicApi;
    expect(tracker.latest.get('/api/public/menus/summer')).toEqual({ seq: 2, done: true });

    // Tab A immediately gets the 404 update; Tab B received it directly so gets no SW message
    expect(env.sent.tabA).toEqual([
      { type: 'carta:public-fallback', path: '/api/public/menus/summer', seq: `${epoch}:1` },
      {
        type: 'carta:public-updated',
        path: '/api/public/menus/summer',
        seq: `${epoch}:2`,
        status: 404,
        data: null,
      },
    ]);
    expect(env.sent.tabB).toEqual([]);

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

  it('awaits catch-up delivery from Cache Storage when a fallback tab enters waiters after a newer response settled', async () => {
    const req1 = makeRequest('/api/public/menus/summer');
    const req2 = makeRequest('/api/public/menus/summer');
    const state1: Record<string, unknown> = {};
    const state2: Record<string, unknown> = {};

    // Req 1 starts first, Req 2 finishes and caches 404 before Tab A's fallback registers
    await publicApiRefreshPlugin.requestWillFetch({ request: req1, state: state1 });
    const epoch = (globalThis as unknown as { cartaPublicApi: { epoch: string } }).cartaPublicApi
      .epoch;
    await publicApiRefreshPlugin.requestWillFetch({ request: req2, state: state2 });
    const kept2 = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req2,
      response: makeJsonResponse({ error: 'Not found' }, 404),
      event: makeEvent('tabB'),
      state: state2,
    });
    env.putCache(req2, kept2!);
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: req2,
      newResponse: kept2!.clone(),
      state: state2,
    });

    // Tab A falls back and later Req 1 arrives and is rejected -> catch-up is awaited before return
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

    // No extra microtask wait: catch-up was awaited inside cacheWillUpdate
    expect(env.sent.tabA).toEqual([
      { type: 'carta:public-fallback', path: '/api/public/menus/summer', seq: `${epoch}:1` },
      {
        type: 'carta:public-updated',
        path: '/api/public/menus/summer',
        seq: `${epoch}:2`,
        status: 404,
        data: null,
      },
    ]);

    // Also verify 200 catch-up reading JSON from Cache Storage
    const req3 = makeRequest('/api/public/menus/autumn');
    const req4 = makeRequest('/api/public/menus/autumn');
    const state3: Record<string, unknown> = {};
    const state4: Record<string, unknown> = {};
    await publicApiRefreshPlugin.requestWillFetch({ request: req3, state: state3 });
    await publicApiRefreshPlugin.requestWillFetch({ request: req4, state: state4 });
    const kept4 = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req4,
      response: makeJsonResponse({ slug: 'autumn', name: 'Fresh Autumn' }, 200),
      event: makeEvent('tabB'),
      state: state4,
    });
    env.putCache(req4, kept4!);
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: req4,
      newResponse: kept4!.clone(),
      state: state4,
    });
    await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: req3,
      cachedResponse: makeJsonResponse({ slug: 'autumn', name: 'Old Autumn' }, 200),
      event: makeEvent('tabA'),
      state: state3,
    });
    expect(
      await publicApiRefreshPlugin.cacheWillUpdate({
        request: req3,
        response: makeJsonResponse({ slug: 'autumn', name: 'Stale Autumn' }, 200),
        event: makeEvent('tabA'),
        state: state3,
      }),
    ).toBeNull();
    expect(env.sent.tabA!.at(-1)).toEqual({
      type: 'carta:public-updated',
      path: '/api/public/menus/autumn',
      seq: `${epoch}:4`,
      status: 200,
      data: { slug: 'autumn', name: 'Fresh Autumn' },
    });
  });

  it('buffers a slow-streaming older 200 body before checking order so it cannot overwrite a newer 404', async () => {
    const req1 = makeRequest('/api/public/menus/winter');
    const req2 = makeRequest('/api/public/menus/winter');
    const state1: Record<string, unknown> = {};
    const state2: Record<string, unknown> = {};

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
      env.putCache(req1, kept);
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
    env.putCache(req2, kept2!);

    // Now req1's slow body finishes: cacheWillUpdate rejects it and cache stays 404
    releaseBody();
    expect(await pendingPut1).toBeNull();
    expect(env.cacheStore.get('/api/public/menus/winter')?.status).toBe(404);
  });

  it('bounds latest and waiters maps and prunes closed clients', async () => {
    const trackerRef = () =>
      (
        globalThis as unknown as {
          cartaPublicApi: {
            latest: Map<string, unknown>;
            waiters: Map<string, Map<string, number>>;
          };
        }
      ).cartaPublicApi;

    // Exceed 100 tracked paths in latest and waiters
    for (let i = 0; i < 105; i += 1) {
      const req = makeRequest(`/api/public/menus/m-${i}`);
      const st: Record<string, unknown> = {};
      await publicApiRefreshPlugin.requestWillFetch({ request: req, state: st });
      await publicApiRefreshPlugin.cachedResponseWillBeUsed({
        request: req,
        cachedResponse: makeJsonResponse({ slug: `m-${i}` }, 200),
        event: makeEvent('tabA'),
        state: st,
      });
      await publicApiRefreshPlugin.cacheWillUpdate({
        request: req,
        response: makeJsonResponse({ slug: `m-${i}` }, 200),
        event: makeEvent('tabA'),
        state: st,
      });
    }
    expect(trackerRef().latest.size).toBe(100);
    expect(trackerRef().waiters.size).toBe(100);

    // Exceed 32 clients for one path
    const sharedReq = makeRequest('/api/public/menus/shared');
    for (let i = 0; i < 36; i += 1) {
      const id = `client-${i}`;
      env.sent[id] = [];
      const st: Record<string, unknown> = {};
      await publicApiRefreshPlugin.requestWillFetch({ request: sharedReq, state: st });
      await publicApiRefreshPlugin.cachedResponseWillBeUsed({
        request: sharedReq,
        cachedResponse: makeJsonResponse({ slug: 'shared' }, 200),
        event: makeEvent(id),
        state: st,
      });
    }
    expect(trackerRef().waiters.get('/api/public/menus/shared')?.size).toBe(32);

    // Unknown (closed) client is pruned immediately instead of retained
    const closedReq = makeRequest('/api/public/menus/gone-tab');
    const closedSt: Record<string, unknown> = {};
    await publicApiRefreshPlugin.requestWillFetch({ request: closedReq, state: closedSt });
    await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: closedReq,
      cachedResponse: makeJsonResponse({ slug: 'gone-tab' }, 200),
      event: makeEvent('missing-tab'),
      state: closedSt,
    });
    expect(trackerRef().waiters.has('/api/public/menus/gone-tab')).toBe(false);
  });

  it('keeps a tab waiting for a newer fallback when an older update finishes first', async () => {
    const req1 = makeRequest('/api/public/menus/summer');
    const req2 = makeRequest('/api/public/menus/summer');
    const state1: Record<string, unknown> = {};
    const state2: Record<string, unknown> = {};

    await publicApiRefreshPlugin.requestWillFetch({ request: req1, state: state1 });
    await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: req1,
      cachedResponse: makeJsonResponse({ slug: 'summer', name: 'Old' }, 200),
      event: makeEvent('tabA'),
      state: state1,
    });
    await publicApiRefreshPlugin.requestWillFetch({ request: req2, state: state2 });
    await publicApiRefreshPlugin.cachedResponseWillBeUsed({
      request: req2,
      cachedResponse: makeJsonResponse({ slug: 'summer', name: 'Old' }, 200),
      event: makeEvent('tabA'),
      state: state2,
    });

    // Req 1 finishes first: tabA gets seq 1 AND stays registered for seq 2
    const kept1 = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req1,
      response: makeJsonResponse({ slug: 'summer', name: 'V1' }, 200),
      event: makeEvent('tabA'),
      state: state1,
    });
    env.putCache(req1, kept1!);
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: req1,
      newResponse: kept1!.clone(),
      state: state1,
    });

    // Req 2 finishes next: tabA also receives seq 2
    const kept2 = await publicApiRefreshPlugin.cacheWillUpdate({
      request: req2,
      response: makeJsonResponse({ slug: 'summer', name: 'V2' }, 200),
      event: makeEvent('tabA'),
      state: state2,
    });
    env.putCache(req2, kept2!);
    await publicApiRefreshPlugin.cacheDidUpdate({
      request: req2,
      newResponse: kept2!.clone(),
      state: state2,
    });

    const updates = env.sent.tabA!.filter(
      (msg) => (msg as { type?: string }).type === 'carta:public-updated',
    );
    expect(updates).toHaveLength(2);
    expect((updates[0] as { seq: string }).seq).toMatch(/:1$/);
    expect((updates[1] as { seq: string }).seq).toMatch(/:2$/);
  });

  it('executes all serialized callbacks standalone for ordering, header stamping, and error handling', async () => {
    const serialized = {
      requestWillFetch: serializeCallback(publicApiRefreshPlugin.requestWillFetch),
      fetchDidSucceed: serializeCallback(publicApiRefreshPlugin.fetchDidSucceed),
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
    expect(env.sent.tabA).toEqual([]);

    // cacheDidUpdate with no tracker is a no-op
    await serialized.cacheDidUpdate({
      request: makeRequest('/api/public/menus/cold'),
      newResponse: makeJsonResponse({ slug: 'cold' }, 200),
      state: {},
    });

    // Serialized ordering: Tab A falls back (seq 1), Tab B gets newer direct 404 (seq 2),
    // Tab A receives 404 update, then older 200 (seq 1) is rejected.
    const req1 = makeRequest('/api/public/menus/race');
    const req2 = makeRequest('/api/public/menus/race');
    const s1: Record<string, unknown> = {};
    const s2: Record<string, unknown> = {};
    await serialized.requestWillFetch({ request: req1, state: s1 });
    const fb = await serialized.cachedResponseWillBeUsed({
      request: req1,
      cachedResponse: makeJsonResponse({ slug: 'race', name: 'Old' }, 200),
      event: makeEvent('tabA'),
      state: s1,
    });
    expect(fb?.headers.get('X-Carta-Sw-Fallback')).toBe('1');

    await serialized.requestWillFetch({ request: req2, state: s2 });
    const direct404 = await serialized.fetchDidSucceed({
      request: req2,
      response: makeJsonResponse({ error: 'Not found' }, 404),
      state: s2,
    });
    expect(direct404.headers.get('X-Carta-Sw-Fallback')).toBeNull();
    expect(direct404.headers.get('X-Carta-Sw-Seq')).toMatch(/:2$/);
    const kept404 = await serialized.cacheWillUpdate({
      request: req2,
      response: direct404.clone(),
      event: makeEvent('tabB'),
      state: s2,
    });
    env.putCache(req2, kept404!);
    await serialized.cacheDidUpdate({
      request: req2,
      newResponse: kept404!.clone(),
      state: s2,
    });
    expect(
      await serialized.cacheWillUpdate({
        request: req1,
        response: makeJsonResponse({ slug: 'race', name: 'Stale' }, 200),
        event: makeEvent('tabA'),
        state: s1,
      }),
    ).toBeNull();
    expect(env.sent.tabA!.at(-1)).toMatchObject({
      type: 'carta:public-updated',
      path: '/api/public/menus/race',
      status: 404,
      data: null,
    });
    expect((env.sent.tabA!.at(-1) as { seq: string }).seq).toMatch(/:2$/);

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
    expect(env.sent.tabA!.at(-1)).toMatchObject({
      type: 'carta:public-fallback',
      path: '/api/public/menus/bad',
    });

    // Closed/failing client errors are swallowed cleanly in fallback, update, and catch-up paths
    env.failingIds.add('tabA');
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

// Rebuilt from their source, on one object, as Workbox calls them in sw.js
const serializedPlugin = Object.fromEntries(
  Object.entries(publicApiRefreshPlugin).map(([name, fn]) => [name, serializeCallback(fn)]),
) as typeof publicApiRefreshPlugin;

// Coverage only counts the source, and only the copy proves that nothing outside is needed
describe.each([
  { form: 'source', plugin: publicApiRefreshPlugin },
  { form: 'serialized', plugin: serializedPlugin },
])('fetchDidFail (background retry after a failed request, $form)', ({ plugin }) => {
  const MENU = '/api/public/menus/summer';
  const network = vi.fn<(request: Request) => Promise<Response>>();
  let env: MockSwEnv;
  let isOnline: boolean;

  beforeEach(() => {
    env = installSwGlobals();
    isOnline = true;
    vi.useFakeTimers();
    vi.stubGlobal('fetch', network);
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => isOnline);
    network.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'cartaPublicApi');
    Reflect.deleteProperty(globalThis, 'clients');
    Reflect.deleteProperty(globalThis, 'caches');
  });

  /** A guest read that fails in the worker, then gets the cached answer, as NetworkFirst does. */
  async function failThenFallBack(path = MENU, clientId = 'tabA', request = makeRequest(path)) {
    const waitUntil = vi.fn<(promise: Promise<void>) => void>();
    const event = Object.assign(makeEvent(clientId), { waitUntil });
    const state: Record<string, unknown> = {};
    await plugin.requestWillFetch({ request, state });
    await plugin.fetchDidFail({ request, event, state });
    await plugin.cachedResponseWillBeUsed({
      request,
      cachedResponse: makeJsonResponse({ slug: 'summer', name: 'Old' }),
      event,
      state,
    });
    return waitUntil;
  }

  const updatesOf = (tab: string) =>
    env.sent[tab]!.filter((msg) => (msg as { type: string }).type === 'carta:public-updated');

  it('delivers the menu to the waiting tab with one more request', async () => {
    network.mockImplementation(async () => makeJsonResponse({ slug: 'summer', name: 'Fresh' }));
    const waitUntil = await failThenFallBack();
    expect(waitUntil).toHaveBeenCalledOnce();
    expect(network).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(updatesOf('tabA')).toEqual([
      {
        type: 'carta:public-updated',
        path: MENU,
        seq: expect.stringMatching(/:2$/),
        status: 200,
        data: { slug: 'summer', name: 'Fresh' },
      },
    ]);
    expect(await env.cacheStore.get(MENU)?.json()).toEqual({ slug: 'summer', name: 'Fresh' });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).toHaveBeenCalledOnce();
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
  });

  it('applies a confirmed absence once the network answers', async () => {
    network
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation(async () => makeJsonResponse({ error: 'Not found' }, 404));
    await failThenFallBack();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).toHaveBeenCalledTimes(2);
    expect(updatesOf('tabA')).toMatchObject([{ status: 404, data: null }]);
    expect(env.cacheStore.get(MENU)?.status).toBe(404);
  });

  it('stops after three attempts when the network never answers', async () => {
    const waitUntil = await failThenFallBack();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(network).toHaveBeenCalledTimes(3);
    expect(updatesOf('tabA')).toEqual([]);
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
  });

  it('sends nothing while the device is offline, then uses the attempts left', async () => {
    isOnline = false;
    network.mockImplementation(async () => makeJsonResponse({ slug: 'summer', name: 'Fresh' }));
    await failThenFallBack();
    await vi.advanceTimersByTimeAsync(2000);
    expect(network).not.toHaveBeenCalled();
    isOnline = true;
    await vi.advanceTimersByTimeAsync(4000);
    expect(network).toHaveBeenCalledOnce();
    expect(updatesOf('tabA')).toHaveLength(1);

    isOnline = false;
    await failThenFallBack('/api/public/menus/winter');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).toHaveBeenCalledOnce();
  });

  it('leaves the refresh to a newer request for the same path', async () => {
    await failThenFallBack();
    await plugin.requestWillFetch({ request: makeRequest(MENU), state: {} });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).not.toHaveBeenCalled();
  });

  it('shares one retry between the tabs waiting for a path, even once the last one closes', async () => {
    network.mockImplementation(async () => makeJsonResponse({ slug: 'summer', name: 'Fresh' }));
    await failThenFallBack(MENU, 'tabA');
    await failThenFallBack(MENU, 'tabB');
    delete env.sent.tabB;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).toHaveBeenCalledOnce();
    expect(updatesOf('tabA')).toHaveLength(1);
  });

  it('sends nothing once every waiting tab is closed', async () => {
    await failThenFallBack();
    delete env.sent.tabA;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    { path: MENU, status: 503 },
    { path: MENU, status: 429 },
    { path: '/api/public/menus', status: 404 },
  ])('takes a $status on $path as an answer and keeps the cached one', async ({ path, status }) => {
    network.mockImplementation(async () => makeJsonResponse({ error: 'No' }, status));
    await failThenFallBack(path);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).toHaveBeenCalledOnce();
    expect(updatesOf('tabA')).toEqual([]);
    expect(env.cacheStore.has(path)).toBe(false);
  });

  it('never replaces a newer 404 with the answer of a retry sent before it', async () => {
    let answerRetry!: (response: Response) => void;
    network.mockReturnValue(
      new Promise((resolve) => {
        answerRetry = resolve;
      }),
    );
    await failThenFallBack();
    await vi.advanceTimersByTimeAsync(500);
    expect(network).toHaveBeenCalledOnce();

    const request = makeRequest(MENU);
    const state: Record<string, unknown> = {};
    await plugin.requestWillFetch({ request, state });
    const response = makeJsonResponse({ error: 'Not found' }, 404);
    const kept = await plugin.cacheWillUpdate({ request, response, event: makeEvent(), state });
    env.putCache(request, kept!);
    await plugin.cacheDidUpdate({ request, newResponse: kept!, state });

    answerRetry(makeJsonResponse({ slug: 'summer', name: 'Outdated' }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(updatesOf('tabA')).toMatchObject([{ status: 404 }]);
    expect(env.cacheStore.get(MENU)?.status).toBe(404);
    expect(network).toHaveBeenCalledOnce();
  });

  it.each(['/api/public/menus', '/api/public/units', '/api/public/cocktails/7'])(
    'also retries %s',
    async (path) => {
      expect(await failThenFallBack(path)).toHaveBeenCalledOnce();
    },
  );

  it('ignores the data no page refreshes in place and the requests a page cancelled', async () => {
    expect(await failThenFallBack('/api/public/settings')).not.toHaveBeenCalled();
    const cancelled = new Request(`${ORIGIN}${MENU}`, { signal: AbortSignal.abort() });
    expect(await failThenFallBack(MENU, 'tabA', cancelled)).not.toHaveBeenCalled();
  });

  it('remembers the last request of 100 paths at most', async () => {
    for (let i = 0; i < 105; i += 1) {
      await plugin.requestWillFetch({
        request: makeRequest(`/api/public/menus/m-${i}`),
        state: {},
      });
    }
    const { started } = (
      globalThis as unknown as { cartaPublicApi: { started: Map<string, number> } }
    ).cartaPublicApi;
    expect(started.size).toBe(100);
    expect(started.get('/api/public/menus/m-104')).toBe(105);
  });
});
