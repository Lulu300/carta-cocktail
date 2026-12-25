import { describe, it, expect, vi } from 'vitest';
import { buildPublicCocktail, buildPublicMenu, buildUnit } from '../test/factories';
import { createTestQueryClient } from '../test/test-utils';
import { publicGuestQueryForPath, qk } from '../queries/keys';
import {
  PUBLIC_FALLBACK_MESSAGE,
  PUBLIC_UPDATED_MESSAGE,
  applyPublicRefreshMessage,
  hasPublicFallbackPath,
  invalidateFallbackQueries,
  markPublicFallbackPath,
  parsePublicRefreshMessage,
  resolveGuestRead,
  snapshotGuestRead,
  subscribePublicRefresh,
} from './menuRefresh';

const summer = buildPublicMenu({ id: 1, name: 'Summer', slug: 'summer' });
const winter = buildPublicMenu({ id: 2, name: 'Winter', slug: 'winter' });
const updatedSummer = buildPublicMenu({ id: 1, name: 'Summer Fresh', slug: 'summer' });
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

describe('parsePublicRefreshMessage', () => {
  it('accepts fallback, 200 update and 404 update messages for /api/public/', () => {
    expect(
      parsePublicRefreshMessage({
        type: PUBLIC_FALLBACK_MESSAGE,
        path: '/api/public/menus/summer',
      }),
    ).toEqual({ type: PUBLIC_FALLBACK_MESSAGE, path: '/api/public/menus/summer' });

    expect(
      parsePublicRefreshMessage({
        type: PUBLIC_UPDATED_MESSAGE,
        path: '/api/public/menus/summer',
        status: 200,
        data: updatedSummer,
      }),
    ).toEqual({
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/menus/summer',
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

describe('applyPublicRefreshMessage and fallback invalidation', () => {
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

    // Valid list payloads do update in place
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

  it('tracks fallback presence, snapshots versions, and resolves late updates over fallback reads', () => {
    const queryClient = createTestQueryClient();
    const path = '/api/public/menus/summer';
    queryClient.setQueryData(qk.publicMenu('summer', 'guest'), summer);

    expect(hasPublicFallbackPath(queryClient, path)).toBe(false);
    const before = snapshotGuestRead(queryClient, path);
    expect(before).toEqual({ fallbackVersion: 0, updateVersion: 0 });

    // Offline read marks fallback
    expect(resolveGuestRead(queryClient, path, before, summer, false)).toEqual(summer);
    expect(hasPublicFallbackPath(queryClient, path)).toBe(true);

    // Online read with no fallback during the read clears the marker
    const afterOffline = snapshotGuestRead(queryClient, path);
    expect(afterOffline.fallbackVersion).toBe(1);
    expect(resolveGuestRead(queryClient, path, afterOffline, updatedSummer, true)).toEqual(
      updatedSummer,
    );
    expect(hasPublicFallbackPath(queryClient, path)).toBe(false);

    // A late update arriving before resolveGuestRead wins over the older fallback body
    const slowBefore = snapshotGuestRead(queryClient, path);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path,
      status: 200,
      data: updatedSummer,
    });
    expect(resolveGuestRead(queryClient, path, slowBefore, summer, true)).toEqual(updatedSummer);
  });

  it('invalidates only recorded fallback paths on reconnect, and clears them once updated or invalidated', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    // No-op when nothing fell back
    invalidateFallbackQueries(queryClient);
    expect(invalidate).not.toHaveBeenCalled();

    // Unmapped path is ignored
    markPublicFallbackPath(queryClient, '/api/public/settings');
    invalidateFallbackQueries(queryClient);
    expect(invalidate).not.toHaveBeenCalled();

    // A path that later received its slow update is no longer pending on reconnect
    queryClient.setQueryData(qk.publicCocktail(7, 'guest'), daiquiri);
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_FALLBACK_MESSAGE,
      path: '/api/public/cocktails/7',
    });
    applyPublicRefreshMessage(queryClient, {
      type: PUBLIC_UPDATED_MESSAGE,
      path: '/api/public/cocktails/7',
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

    // A second reconnect without another fallback sends nothing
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

    // Ignore invalid SW messages
    sw.dispatchEvent(new MessageEvent('message', { data: { type: 'unrelated' } }));
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);

    // Apply fallback then online reconnect (deferred by microtask so onlineManager updates first)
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

    // Unsubscribing the first caller keeps listeners active (and double unsubscribe is idempotent)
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

    // Unsubscribing the last caller detaches listeners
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

    // Foreign origin is rejected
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

    // Non-controlling worker source is rejected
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

    // Same origin + active controller is accepted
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
