import { describe, it, expect, vi } from 'vitest';
import { buildPublicCocktail, buildPublicMenu, buildUnit } from '../test/factories';
import { createTestQueryClient } from '../test/test-utils';
import { publicGuestQueryForPath, qk } from '../queries/keys';
import {
  PUBLIC_FALLBACK_MESSAGE,
  PUBLIC_UPDATED_MESSAGE,
  SW_FALLBACK_HEADER,
  SW_SEQ_HEADER,
  applyPublicRefreshMessage,
  beginGuestRead,
  endGuestRead,
  hasPublicFallbackPath,
  invalidateFallbackQueries,
  markPublicFallbackPath,
  parsePublicRefreshMessage,
  readGuestResponseMeta,
  resolveGuestRead,
  subscribePublicRefresh,
} from './menuRefresh';

const summer = buildPublicMenu({ id: 1, name: 'Summer', slug: 'summer' });
const winter = buildPublicMenu({ id: 2, name: 'Winter', slug: 'winter' });
const updatedSummer = buildPublicMenu({ id: 1, name: 'Summer Fresh', slug: 'summer' });
const newerSummer = buildPublicMenu({ id: 1, name: 'Summer Newer', slug: 'summer' });
const daiquiri = buildPublicCocktail({ id: 7, name: 'Daiquiri' });
const updatedDaiquiri = buildPublicCocktail({ id: 7, name: 'Daiquiri Fresh' });
const units = [buildUnit({ id: 1 })];

describe('publicGuestQueryForPath', () => {
  it('maps guest public API paths to guest-only query keys', () => {
    expect(publicGuestQueryForPath('/api/public/menus')).toEqual({
      kind: 'menus',
      queryKey: qk.publicMenus,
      allowNotFound: false,
    });
    expect(publicGuestQueryForPath('/api/public/units')).toEqual({
      kind: 'units',
      queryKey: qk.publicUnits,
      allowNotFound: false,
    });
    expect(publicGuestQueryForPath('/api/public/menus/summer')).toEqual({
      kind: 'menu',
      slug: 'summer',
      queryKey: qk.publicMenu('summer', 'guest'),
      allowNotFound: true,
    });
    expect(publicGuestQueryForPath('/api/public/menus/caf%C3%A9')).toEqual({
      kind: 'menu',
      slug: 'café',
      queryKey: qk.publicMenu('café', 'guest'),
      allowNotFound: true,
    });
    expect(publicGuestQueryForPath('/api/public/cocktails/7')).toEqual({
      kind: 'cocktail',
      id: 7,
      queryKey: qk.publicCocktail(7, 'guest'),
      allowNotFound: true,
    });
  });

  it.each([
    '/api/public/settings',
    '/api/public/menus/%E0%A4%A',
    '/api/public/cocktails/0',
    '/api/public/cocktails/abc',
    '/api/public/cocktails/7/export',
    '/api/menus/1',
  ])('returns null for unmapped or invalid path %s', (path) => {
    expect(publicGuestQueryForPath(path)).toBeNull();
  });
});

describe('readGuestResponseMeta and parsePublicRefreshMessage', () => {
  it('parses synthetic SW response headers and ignores malformed tokens', () => {
    expect(
      readGuestResponseMeta(
        new Response(null, { headers: { [SW_SEQ_HEADER]: 'e1:4', [SW_FALLBACK_HEADER]: '1' } }),
      ),
    ).toEqual({ token: { epoch: 'e1', seq: 4 }, fromFallback: true });

    expect(
      readGuestResponseMeta(new Response(null, { headers: { [SW_SEQ_HEADER]: 'e1:5' } })),
    ).toEqual({ token: { epoch: 'e1', seq: 5 }, fromFallback: false });

    expect(
      readGuestResponseMeta(new Response(null, { headers: { [SW_SEQ_HEADER]: 'bad' } })),
    ).toEqual({ token: undefined, fromFallback: false });

    expect(
      readGuestResponseMeta(new Response(null, { headers: { [SW_SEQ_HEADER]: 'e1:0' } })),
    ).toEqual({ token: undefined, fromFallback: false });
  });

  it('accepts fallback, 200 update and 404 update messages for /api/public/', () => {
    expect(
      parsePublicRefreshMessage({
        type: PUBLIC_FALLBACK_MESSAGE,
        path: '/api/public/menus/summer',
        seq: 'e1:1',
      }),
    ).toEqual({
      type: PUBLIC_FALLBACK_MESSAGE,
      path: '/api/public/menus/summer',
      token: { epoch: 'e1', seq: 1 },
    });

    expect(
      parsePublicRefreshMessage({
        type: PUBLIC_UPDATED_MESSAGE,
        path: '/api/public/menus/summer',
        seq: 'e1:2',
        status: 200,
        data: updatedSummer,
      }),
    ).toEqual({
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/summer',
      token: { epoch: 'e1', seq: 2 },
      status: 200,
      data: updatedSummer,
    });

    expect(
      parsePublicRefreshMessage({
        type: PUBLIC_UPDATED_MESSAGE,
        path: '/api/public/cocktails/7',
        status: 404,
      }),
    ).toEqual({
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/cocktails/7',
      token: undefined,
      status: 404,
      data: null,
    });
  });

  it.each([
    null,
    'text',
    { type: PUBLIC_FALLBACK_MESSAGE, path: '/api/menus/1' },
    { type: 'other', path: '/api/public/menus/summer' },
    { type: PUBLIC_UPDATED_MESSAGE, path: '/api/public/menus/summer', status: 503, data: {} },
    { type: PUBLIC_UPDATED_MESSAGE, path: '/api/public/menus/summer', status: 200, data: null },
    { type: PUBLIC_UPDATED_MESSAGE, path: '/api/public/menus/summer', status: 200 },
  ])('rejects invalid payload %o', (payload) => {
    expect(parsePublicRefreshMessage(payload)).toBeNull();
  });
});

describe('applyPublicRefreshMessage, ordering, and fallback invalidation', () => {
  it('replaces only the matching guest query and leaves other slugs and admin entries alone', () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);
    queryClient.setQueryData(qk.publicMenu('winter', 'guest'), winter);
    queryClient.setQueryData(qk.publicMenu('summer', 'admin'), { ...summer, isPublic: false });

    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/summer',
      status: 200,
      data: updatedSummer,
    });

    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(updatedSummer);
    expect(queryClient.getQueryData(qk.publicMenu('winter', 'guest'))).toEqual(winter);
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'admin'))).toEqual({
      ...summer,
      isPublic: false,
    });
  });

  it('stores null for a late 404 on a detail query, but ignores 404 on list endpoints', () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.publicCocktail(7, 'guest'), daiquiri);
    queryClient.setQueryData(qk.publicMenus, []);
    queryClient.setQueryData(qk.publicUnits, units);

    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/cocktails/7',
      status: 404,
      data: null,
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus',
      status: 404,
      data: null,
    });

    expect(queryClient.getQueryData(qk.publicCocktail(7, 'guest'))).toBeNull();
    expect(queryClient.getQueryData(qk.publicMenus)).toEqual([]);
    expect(queryClient.getQueryData(qk.publicUnits)).toEqual(units);
  });

  it('does not create cache entries for unvisited slugs or unmapped paths', () => {
    const queryClient = createTestQueryClient();

    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/unvisited',
      status: 200,
      data: summer,
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/settings',
      status: 200,
      data: { siteName: 'Ignored' },
    });

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('rejects 200 payloads whose menu slug, cocktail id, or list shape does not match the path', () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);
    queryClient.setQueryData(qk.publicCocktail(7, 'guest'), daiquiri);
    queryClient.setQueryData(qk.publicMenus, []);
    queryClient.setQueryData(qk.publicUnits, units);

    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/summer',
      status: 200,
      data: winter,
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/summer',
      status: 200,
      data: 'not-an-object',
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/cocktails/7',
      status: 200,
      data: buildPublicCocktail({ id: 8, name: 'Wrong Id' }),
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus',
      status: 200,
      data: { not: 'an array' },
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/units',
      status: 200,
      data: 'not-an-array',
    });

    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);
    expect(queryClient.getQueryData(qk.publicCocktail(7, 'guest'))).toEqual(daiquiri);
    expect(queryClient.getQueryData(qk.publicMenus)).toEqual([]);
    expect(queryClient.getQueryData(qk.publicUnits)).toEqual(units);

    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/units',
      status: 200,
      data: [],
    });
    expect(queryClient.getQueryData(qk.publicUnits)).toEqual([]);
  });

  it('keeps the fallback marker when a late update payload is rejected', () => {
    const queryClient = createTestQueryClient();
    const path = '/api/public/menus/summer';
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);
    markPublicFallbackPath(queryClient, path);

    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      status: 200,
      data: winter,
    });

    expect(hasPublicFallbackPath(queryClient, path)).toBe(true);
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);
  });

  it('gives priority to a newer direct response over older updates and delayed fallback messages', () => {
    const queryClient = createTestQueryClient();
    const path = '/api/public/menus/summer';
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);

    // Request 2 starts while Request 1's delayed fallback and late 200 (e1:1) arrive in flight
    const read2 = beginGuestRead(queryClient, path);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_FALLBACK_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 1 },
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 1 },
      status: 200,
      data: updatedSummer,
    });

    // Direct 404 (e1:2) wins over older e1:1 update and clears fallback marker
    expect(
      resolveGuestRead(
        queryClient,
        path,
        read2,
        null,
        { token: { epoch: 'e1', seq: 2 }, fromFallback: false },
        true,
      ),
    ).toBeNull();
    endGuestRead(queryClient, path);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(false);

    // Delayed messages for e1:1 arriving AFTER e1:2 direct response are ignored completely
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), null);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 1 },
      status: 200,
      data: updatedSummer,
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_FALLBACK_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 1 },
    });
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toBeNull();
    expect(hasPublicFallbackPath(queryClient, path)).toBe(false);

    // A direct response still yields to a strictly newer SW update (e1:3 > e1:2)
    const readSlowDirect = beginGuestRead(queryClient, path);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 3 },
      status: 200,
      data: newerSummer,
    });
    expect(
      resolveGuestRead(
        queryClient,
        path,
        readSlowDirect,
        updatedSummer,
        { token: { epoch: 'e1', seq: 2 }, fromFallback: false },
        true,
      ),
    ).toEqual(newerSummer);
    endGuestRead(queryClient, path);

    // After a service worker restart (new epoch e2), seq 1 is accepted for both messages and reads
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e2', seq: 1 },
      status: 200,
      data: summer,
    });
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);

    // A direct response carrying a valid SW sequence keeps priority even if the browser goes offline before body read ends
    const readBeforeDrop = beginGuestRead(queryClient, path);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e2', seq: 2 },
      status: 200,
      data: updatedSummer,
    });
    expect(
      resolveGuestRead(
        queryClient,
        path,
        readBeforeDrop,
        null,
        { token: { epoch: 'e2', seq: 3 }, fromFallback: false },
        false,
      ),
    ).toBeNull();
    endGuestRead(queryClient, path);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(false);

    // Epoch change on a direct read (e3:1 after e2:3) and on a fallback read (e4:1 after e3:1)
    const readNewEpoch = beginGuestRead(queryClient, path);
    expect(
      resolveGuestRead(
        queryClient,
        path,
        readNewEpoch,
        newerSummer,
        { token: { epoch: 'e3', seq: 1 }, fromFallback: false },
        true,
      ),
    ).toEqual(newerSummer);
    endGuestRead(queryClient, path);
    // Older/same message in e3 is ignored, newer e3:2 is accepted
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), newerSummer);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e3', seq: 1 },
      status: 200,
      data: summer,
    });
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(newerSummer);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e3', seq: 2 },
      status: 200,
      data: updatedSummer,
    });
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(updatedSummer);

    const readFallbackNewEpoch = beginGuestRead(queryClient, path);
    expect(
      resolveGuestRead(
        queryClient,
        path,
        readFallbackNewEpoch,
        updatedSummer,
        { token: { epoch: 'e4', seq: 1 }, fromFallback: true },
        true,
      ),
    ).toEqual(updatedSummer);
    endGuestRead(queryClient, path);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(true);
  });

  it('resolves slow fallback reads in favor of newer updates while preserving markers when needed', () => {
    const queryClient = createTestQueryClient();
    const path = '/api/public/menus/summer';
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);

    // Offline read marks fallback; subsequent online direct read clears it
    const offlineRead = beginGuestRead(queryClient, path);
    expect(resolveGuestRead(queryClient, path, offlineRead, summer, undefined, false)).toEqual(
      summer,
    );
    endGuestRead(queryClient, path);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(true);

    const directRead = beginGuestRead(queryClient, path);
    expect(
      resolveGuestRead(queryClient, path, directRead, updatedSummer, { fromFallback: false }, true),
    ).toEqual(updatedSummer);
    endGuestRead(queryClient, path);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(false);

    // Slow fallback body (e1:1) finishing after its late update (e1:1) yields to the late update
    const fbRead1 = beginGuestRead(queryClient, path);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 1 },
      status: 200,
      data: updatedSummer,
    });
    expect(
      resolveGuestRead(
        queryClient,
        path,
        fbRead1,
        summer,
        { token: { epoch: 'e1', seq: 1 }, fromFallback: true },
        true,
      ),
    ).toEqual(updatedSummer);
    endGuestRead(queryClient, path);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(false);

    // Double fallback: e1:2 fell back while e1:1 late update arrived -> returns e1:1 AND keeps marker for e1:2
    const fbRead2 = beginGuestRead(queryClient, path);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 2 },
      status: 200,
      data: updatedSummer,
    });
    expect(
      resolveGuestRead(
        queryClient,
        path,
        fbRead2,
        summer,
        { token: { epoch: 'e1', seq: 3 }, fromFallback: true },
        true,
      ),
    ).toEqual(updatedSummer);
    endGuestRead(queryClient, path);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(true);

    // Concurrent reads keep pendingApplied alive until the last endGuestRead
    const rA = beginGuestRead(queryClient, path);
    const rB = beginGuestRead(queryClient, path);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      token: { epoch: 'e1', seq: 4 },
      status: 200,
      data: newerSummer,
    });
    endGuestRead(queryClient, path);
    expect(
      resolveGuestRead(
        queryClient,
        path,
        rB,
        summer,
        { token: { epoch: 'e1', seq: 3 }, fromFallback: true },
        true,
      ),
    ).toEqual(newerSummer);
    endGuestRead(queryClient, path);
    expect(rA.updateVersion).toBeLessThanOrEqual(rB.updateVersion);

    // endGuestRead on an untracked client is a safe no-op
    endGuestRead(createTestQueryClient(), path);
  });

  it('bounds tracked fallback and fresh-sequence maps to 100 paths', () => {
    const queryClient = createTestQueryClient();
    for (let i = 0; i < 105; i += 1) {
      markPublicFallbackPath(queryClient, `/api/public/menus/m-${i}`, { epoch: 'e1', seq: i + 1 });
    }
    expect(hasPublicFallbackPath(queryClient, '/api/public/menus/m-0')).toBe(false);
    expect(hasPublicFallbackPath(queryClient, '/api/public/menus/m-104')).toBe(true);

    // Fill latestFresh with 105 direct responses (e1:10) and verify LRU eviction of the oldest path
    for (let i = 0; i < 105; i += 1) {
      const p = `/api/public/menus/f-${i}`;
      const r = beginGuestRead(queryClient, p);
      resolveGuestRead(
        queryClient,
        p,
        r,
        buildPublicMenu({ id: i + 1, name: `Menu ${i}`, slug: `f-${i}` }),
        { token: { epoch: 'e1', seq: 10 }, fromFallback: false },
        true,
      );
      endGuestRead(queryClient, p);
    }
    const oldestMenu = buildPublicMenu({ id: 1, name: 'Oldest Current', slug: 'f-0' });
    const oldestReplacement = buildPublicMenu({ id: 1, name: 'Oldest Accepted', slug: 'f-0' });
    const newestMenu = buildPublicMenu({ id: 105, name: 'Newest Current', slug: 'f-104' });
    const newestStale = buildPublicMenu({ id: 105, name: 'Newest Stale', slug: 'f-104' });
    queryClient.setQueryData(qk.publicMenu('f-0', 'guest'), oldestMenu);
    queryClient.setQueryData(qk.publicMenu('f-104', 'guest'), newestMenu);

    // f-0 was evicted from latestFresh so e1:5 is accepted; f-104 is still tracked at e1:10 so e1:5 is ignored
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/f-0',
      token: { epoch: 'e1', seq: 5 },
      status: 200,
      data: oldestReplacement,
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/f-104',
      token: { epoch: 'e1', seq: 5 },
      status: 200,
      data: newestStale,
    });
    expect(queryClient.getQueryData(qk.publicMenu('f-0', 'guest'))).toEqual(oldestReplacement);
    expect(queryClient.getQueryData(qk.publicMenu('f-104', 'guest'))).toEqual(newestMenu);
  });

  it('invalidates only recorded fallback paths on reconnect, and clears them once updated or invalidated', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    invalidateFallbackQueries(queryClient);
    expect(invalidate).not.toHaveBeenCalled();

    markPublicFallbackPath(queryClient, '/api/public/settings');
    invalidateFallbackQueries(queryClient);
    expect(invalidate).not.toHaveBeenCalled();

    queryClient.setQueryData(qk.publicCocktail(7, 'guest'), daiquiri);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_FALLBACK_MESSAGE,
      path: '/api/public/cocktails/7',
      token: { epoch: 'e1', seq: 1 },
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/cocktails/7',
      token: { epoch: 'e1', seq: 1 },
      status: 200,
      data: updatedDaiquiri,
    });
    markPublicFallbackPath(queryClient, '/api/public/menus/summer');

    invalidateFallbackQueries(queryClient);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(
      {
        queryKey: qk.publicMenu('summer', 'guest'),
        exact: true,
        refetchType: 'active',
      },
      { cancelRefetch: false },
    );

    invalidate.mockClear();
    invalidateFallbackQueries(queryClient);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe('subscribePublicRefresh', () => {
  it('shares listeners across subscribers on one client and detaches on the last unsubscribe', async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);
    const sw = new EventTarget();
    const win = new EventTarget();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    const unsub1 = subscribePublicRefresh(queryClient, { serviceWorker: sw, window: win });
    const unsub2 = subscribePublicRefresh(queryClient, { serviceWorker: sw, window: win });

    sw.dispatchEvent(new MessageEvent('message', { data: { type: 'unrelated' } }));
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);

    sw.dispatchEvent(
      new MessageEvent('message', {
        data: { type: PUBLIC_FALLBACK_MESSAGE, path: '/api/public/menus/summer' },
      }),
    );
    win.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(
      {
        queryKey: qk.publicMenu('summer', 'guest'),
        exact: true,
        refetchType: 'active',
      },
      { cancelRefetch: false },
    );

    unsub1();
    unsub1();
    sw.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: PUBLIC_UPDATED_MESSAGE,
          path: '/api/public/menus/summer',
          status: 200,
          data: updatedSummer,
        },
      }),
    );
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(updatedSummer);

    unsub2();
    sw.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: PUBLIC_UPDATED_MESSAGE,
          path: '/api/public/menus/summer',
          status: 404,
        },
      }),
    );
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(updatedSummer);
  });

  it('works cleanly when serviceWorker is unavailable', async () => {
    const queryClient = createTestQueryClient();
    const win = new EventTarget();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const unsub = subscribePublicRefresh(queryClient, { window: win });

    markPublicFallbackPath(queryClient, '/api/public/menus');
    win.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(
      {
        queryKey: qk.publicMenus,
        exact: true,
        refetchType: 'active',
      },
      { cancelRefetch: false },
    );
    unsub();
  });

  it('ignores messages when reading serviceWorker.controller throws', () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);
    const sw = new EventTarget();
    Object.defineProperty(sw, 'controller', {
      get() {
        throw new DOMException('Denied', 'SecurityError');
      },
    });
    const unsub = subscribePublicRefresh(queryClient, {
      serviceWorker: sw as ServiceWorkerContainer,
      window: new EventTarget(),
      origin: 'https://menu.example',
    });

    sw.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://menu.example',
        data: {
          type: PUBLIC_UPDATED_MESSAGE,
          path: '/api/public/menus/summer',
          status: 200,
          data: updatedSummer,
        },
      }),
    );
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);
    unsub();
  });

  it('ignores messages from a foreign origin or a non-controlling service worker', () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);
    const activeWorker = {} as ServiceWorker;
    const staleWorker = {} as ServiceWorker;
    const sw = Object.assign(new EventTarget(), { controller: activeWorker });
    const win = new EventTarget();
    const unsub = subscribePublicRefresh(queryClient, {
      serviceWorker: sw,
      window: win,
      origin: 'https://menu.example',
    });

    sw.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.example',
        data: {
          type: PUBLIC_UPDATED_MESSAGE,
          path: '/api/public/menus/summer',
          status: 200,
          data: updatedSummer,
        },
      }),
    );
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);

    sw.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://menu.example',
        source: staleWorker,
        data: {
          type: PUBLIC_UPDATED_MESSAGE,
          path: '/api/public/menus/summer',
          status: 200,
          data: updatedSummer,
        },
      }),
    );
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);

    sw.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://menu.example',
        source: activeWorker,
        data: {
          type: PUBLIC_UPDATED_MESSAGE,
          path: '/api/public/menus/summer',
          status: 200,
          data: updatedSummer,
        },
      }),
    );
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(updatedSummer);
    unsub();
  });
});
