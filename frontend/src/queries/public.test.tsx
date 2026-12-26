import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClientProvider, onlineManager, type UseQueryResult } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { ApiError } from '../services/api';
import { AppProviders } from '../test/appProviders';
import { buildPublicCocktail, buildPublicMenu, buildUnit } from '../test/factories';
import { server } from '../test/msw/server';
import { captureRequest, mockApiError, mockApiResponse, mockNetworkError } from '../test/msw/utils';
import { act, createTestQueryClient, waitFor } from '../test/test-utils';
import {
  PUBLIC_FALLBACK_MESSAGE,
  PUBLIC_UPDATED_MESSAGE,
  SW_FALLBACK_HEADER,
  SW_SEQ_HEADER,
} from '../pwa/menuRefresh';
import { qk } from './keys';
import { createQueryClient } from './queryClient';
import {
  isNotFoundError,
  useCachedPublicMenu,
  usePublicCocktail,
  usePublicMenu,
  usePublicMenus,
  usePublicUnits,
} from './public';

const summer = buildPublicMenu({ id: 1, name: 'Summer', slug: 'summer' });
const daiquiri = buildPublicCocktail({ id: 7, name: 'Daiquiri' });
const units = [buildUnit({ id: 1 }), buildUnit({ id: 2 })];

/** The viewer follows the stored token: the real AuthProvider reads it when the hook mounts. */
function signIn(token: string | null) {
  if (token) localStorage.setItem('token', token);
  else localStorage.removeItem('token');
}

/** Renders a public query hook as a page does, inside the real session provider. */
function renderPublicHook<Result>(hook: () => Result, queryClient = createTestQueryClient()) {
  return renderHook(hook, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <AppProviders>{children}</AppProviders>
      </QueryClientProvider>
    ),
  });
}

beforeEach(() => {
  onlineManager.setOnline(true);
  signIn(null);
  mockApiResponse('get', '/api/public/menus', []);
  mockApiResponse('get', '/api/public/menus/:slug', summer);
  mockApiResponse('get', '/api/public/cocktails/:id', daiquiri);
  mockApiResponse('get', '/api/public/units', units);
});

describe('public query hooks', () => {
  it('caches a menu per slug and per viewer, since an admin gets private fields', async () => {
    const requests = captureRequest('get', '/api/public/menus/:slug');
    const queryClient = createTestQueryClient();
    const { result } = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect((await requests.url).pathname).toBe('/api/public/menus/summer');
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'guest'))).toEqual(summer);

    signIn('token');
    const admin = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(admin.result.current.isSuccess).toBe(true));
    expect(queryClient.getQueryData(qk.publicMenu('summer', 'admin'))).toEqual(summer);
    expect(requests.count()).toBe(2);
  });

  it('omits a withdrawn menu from the recipe link while keeping the admin preview', async () => {
    const queryClient = createTestQueryClient();
    const guest = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(guest.result.current.isSuccess).toBe(true));

    mockApiError('get', '/api/public/menus/:slug', 404, 'Not found');
    await guest.result.current.refetch();
    guest.unmount();
    const cachedMenu = () => renderPublicHook(() => useCachedPublicMenu('summer'), queryClient);
    expect(cachedMenu().result.current).toBeUndefined();

    signIn('token');
    const preview = { ...summer, isPublic: false };
    mockApiResponse('get', '/api/public/menus/:slug', preview);
    const admin = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(admin.result.current.data).toEqual(preview));
    expect(cachedMenu().result.current).toEqual(preview);
  });

  it('serves a guest from the cache when coming back to a menu', async () => {
    const requests = captureRequest('get', '/api/public/menus/:slug');
    const queryClient = createTestQueryClient();
    const first = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();

    const second = renderPublicHook(() => usePublicMenu('summer'), queryClient);

    expect(second.result.current.data).toEqual(summer);
    expect(second.result.current.isFetching).toBe(false);
    expect(requests.count()).toBe(1);
  });

  it('refreshes an admin preview in the background, since admin edits do not invalidate it', async () => {
    signIn('token');
    const requests = captureRequest('get', '/api/public/menus/:slug');
    const queryClient = createTestQueryClient();
    const first = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();

    const second = renderPublicHook(() => usePublicMenu('summer'), queryClient);

    expect(second.result.current.data).toEqual(summer);
    await waitFor(() => expect(requests.count()).toBe(2));
  });

  it('loads the list of public menus', async () => {
    const queryClient = createTestQueryClient();
    const { result } = renderPublicHook(() => usePublicMenus(), queryClient);

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(queryClient.getQueryData(qk.publicMenus)).toEqual([]);
  });

  it('loads a public cocktail by id', async () => {
    const request = captureRequest('get', '/api/public/cocktails/:id');
    const queryClient = createTestQueryClient();
    const { result } = renderPublicHook(() => usePublicCocktail(7), queryClient);

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect((await request.url).pathname).toBe('/api/public/cocktails/7');
    expect(queryClient.getQueryData(qk.publicCocktail(7, 'guest'))).toEqual(daiquiri);
  });
});

describe('usePublicUnits', () => {
  const MINUTE = 60_000;

  afterEach(() => vi.restoreAllMocks());

  /** Mounts the hook as a recipe does, once the units have settled. */
  async function visit(queryClient: ReturnType<typeof createTestQueryClient>) {
    const visited = renderPublicHook(() => usePublicUnits(true), queryClient);
    await waitFor(() => expect(visited.result.current.fetchStatus).toBe('idle'));
    expect(visited.result.current.data).toEqual(units);
    visited.unmount();
  }

  it('does not request the units while disabled', async () => {
    const requests = captureRequest('get', '/api/public/units');
    const { result } = renderPublicHook(() => usePublicUnits(false));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(result.current.fetchStatus).toBe('idle');
    expect(requests.count()).toBe(0);
  });

  it('keeps the units of a guest for five minutes, then requests them once more', async () => {
    const requests = captureRequest('get', '/api/public/units');
    const queryClient = createTestQueryClient();
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);

    await visit(queryClient);
    clock.mockReturnValue(start + 5 * MINUTE - 1);
    await visit(queryClient);
    expect(requests.count()).toBe(1);

    clock.mockReturnValue(start + 5 * MINUTE);
    await visit(queryClient);
    expect(requests.count()).toBe(2);
  });

  it('refreshes the units on each visit of an admin, who may have just edited them', async () => {
    signIn('token');
    const requests = captureRequest('get', '/api/public/units');
    const queryClient = createTestQueryClient();

    await visit(queryClient);
    await visit(queryClient);

    expect(requests.count()).toBe(2);
  });
});

describe('public query hooks when the network drops during the visit', () => {
  beforeEach(() => onlineManager.setOnline(false));

  it.each<[string, () => UseQueryResult<unknown, Error>]>([
    ['menu list', () => usePublicMenus()],
    ['menu', () => usePublicMenu('summer')],
    ['cocktail', () => usePublicCocktail(7)],
    ['units', () => usePublicUnits(true)],
  ])(
    'still sends the %s request, which the service worker answers from its cache',
    async (_name, hook) => {
      const { result } = renderPublicHook(hook);

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    },
  );

  it('shows the error state, not an endless loading, when nothing is cached', async () => {
    mockNetworkError('get', '/api/public/cocktails/:id');
    const { result } = renderPublicHook(() => usePublicCocktail(7), createQueryClient());

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.fetchStatus).toBe('idle');
  });
});

describe('isNotFoundError', () => {
  it('only recognizes a 404 from the API', () => {
    expect(isNotFoundError(new ApiError(404, 'Not found'))).toBe(true);
    expect(isNotFoundError(new ApiError(500, 'Server error'))).toBe(false);
    expect(isNotFoundError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isNotFoundError(null)).toBe(false);
  });
});

describe('slow-network and reconnect refresh for guests', () => {
  let serviceWorkerEvents: EventTarget;

  beforeEach(() => {
    serviceWorkerEvents = new EventTarget();
    vi.stubGlobal('navigator', {
      ...navigator,
      serviceWorker: serviceWorkerEvents,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies a late 200 menu update in place without refetching and isolates other slugs', async () => {
    const winter = buildPublicMenu({ id: 2, name: 'Winter', slug: 'winter' });
    const freshSummer = buildPublicMenu({ id: 1, name: 'Summer Updated', slug: 'summer' });
    mockApiResponse('get', '/api/public/menus/winter', winter);
    const requests = captureRequest('get', '/api/public/menus/:slug');
    const queryClient = createTestQueryClient();

    const summerHook = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    const winterHook = renderPublicHook(() => usePublicMenu('winter'), queryClient);
    await waitFor(() => expect(summerHook.result.current.data).toEqual(summer));
    await waitFor(() => expect(winterHook.result.current.data).toEqual(winter));
    expect(requests.count()).toBe(2);

    act(() => {
      serviceWorkerEvents.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: PUBLIC_UPDATED_MESSAGE,
            path: '/api/public/menus/summer',
            status: 200,
            data: freshSummer,
          },
        }),
      );
    });

    await waitFor(() => expect(summerHook.result.current.data).toEqual(freshSummer));
    expect(winterHook.result.current.data).toEqual(winter);
    expect(requests.count()).toBe(2);
  });

  it('switches an active guest menu to null on a late 404 without reviving it', async () => {
    const queryClient = createTestQueryClient();
    const { result } = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(result.current.data).toEqual(summer));

    act(() => {
      serviceWorkerEvents.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PUBLIC_UPDATED_MESSAGE, path: '/api/public/menus/summer', status: 404 },
        }),
      );
    });

    await waitFor(() => expect(result.current.data).toBeNull());
  });

  it('keeps an admin session isolated from guest service-worker updates', async () => {
    signIn('token');
    const preview = { ...summer, name: 'Admin Preview', isPublic: false };
    mockApiResponse('get', '/api/public/menus/:slug', preview);
    const queryClient = createTestQueryClient();
    const { result } = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(result.current.data).toEqual(preview));

    act(() => {
      serviceWorkerEvents.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: PUBLIC_UPDATED_MESSAGE,
            path: '/api/public/menus/summer',
            status: 200,
            data: { ...summer, name: 'Guest Overwrite' },
          },
        }),
      );
    });

    expect(result.current.data).toEqual(preview);
  });

  it('refetches a fallback-served guest menu on reconnect, but leaves a fresh online menu alone', async () => {
    const freshAfterReconnect = buildPublicMenu({ id: 1, name: 'Summer Online', slug: 'summer' });
    const onlineRequests = captureRequest('get', '/api/public/menus/:slug');
    const queryClient = createTestQueryClient();

    // Loaded while online with no fallback: reconnecting sends nothing
    const onlineHook = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(onlineHook.result.current.data).toEqual(summer));
    expect(onlineRequests.count()).toBe(1);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(onlineRequests.count()).toBe(1);
    onlineHook.unmount();

    // Served from fallback (offline or 3 s timeout): reconnecting fetches fresh data
    const offlineClient = createTestQueryClient();
    onlineManager.setOnline(false);
    const offlineHook = renderPublicHook(() => usePublicMenu('summer'), offlineClient);
    await waitFor(() => expect(offlineHook.result.current.data).toEqual(summer));
    expect(onlineRequests.count()).toBe(2);

    mockApiResponse('get', '/api/public/menus/:slug', freshAfterReconnect);
    const reconnectRequests = captureRequest('get', '/api/public/menus/:slug');
    act(() => {
      onlineManager.setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(offlineHook.result.current.data).toEqual(freshAfterReconnect));
    expect(reconnectRequests.count()).toBe(1);

    // Fallback reported via SW message while online also refreshes on reconnect
    mockApiResponse('get', '/api/public/menus/:slug', summer);
    const swFallbackRequests = captureRequest('get', '/api/public/menus/:slug');
    act(() => {
      serviceWorkerEvents.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PUBLIC_FALLBACK_MESSAGE, path: '/api/public/menus/summer' },
        }),
      );
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(offlineHook.result.current.data).toEqual(summer));
    expect(swFallbackRequests.count()).toBe(1);
  });

  it('marks an offline 404 fallback so reconnecting checks whether the menu was republished', async () => {
    onlineManager.setOnline(false);
    mockApiError('get', '/api/public/menus/:slug', 404, 'Not found');
    const queryClient = createTestQueryClient();
    const { result } = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(result.current.data).toBeNull());

    mockApiResponse('get', '/api/public/menus/:slug', summer);
    act(() => {
      onlineManager.setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(result.current.data).toEqual(summer));
  });

  it('refreshes on reopen when a fallback view was left before its late response arrived, then restores 5-minute freshness', async () => {
    const fresh = buildPublicMenu({ id: 1, name: 'Summer Reopened', slug: 'summer' });
    const queryClient = createTestQueryClient();
    const first = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(first.result.current.data).toEqual(summer));

    // SW served a fallback while on the page, then the guest left before the late update arrived
    act(() => {
      serviceWorkerEvents.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PUBLIC_FALLBACK_MESSAGE, path: '/api/public/menus/summer' },
        }),
      );
    });
    first.unmount();

    // Reopening immediately refetches even within 5 minutes, and clears the fallback flag
    mockApiResponse('get', '/api/public/menus/:slug', fresh);
    const reopenRequests = captureRequest('get', '/api/public/menus/:slug');
    const second = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(second.result.current.data).toEqual(fresh));
    expect(reopenRequests.count()).toBe(1);
    second.unmount();

    // A third visit within 5 minutes now reuses the fresh cache without another request
    const third = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    expect(third.result.current.data).toEqual(fresh);
    expect(third.result.current.isFetching).toBe(false);
    expect(reopenRequests.count()).toBe(1);
  });

  it.each(['200', '404'] as const)(
    'keeps a late %s update even if the page finishes reading the fallback response afterwards',
    async (status) => {
      const fresh = buildPublicMenu({ id: 1, name: 'Summer Late Winner', slug: 'summer' });
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.get('/api/public/menus/:slug', async () => {
          await released;
          return HttpResponse.json(summer, {
            status: 200,
            headers: { [SW_FALLBACK_HEADER]: '1', [SW_SEQ_HEADER]: 'e1:1' },
          });
        }),
      );
      const requests = captureRequest('get', '/api/public/menus/:slug');
      const queryClient = createTestQueryClient();
      const { result } = renderPublicHook(() => usePublicMenu('summer'), queryClient);

      await requests.url;
      act(() => {
        serviceWorkerEvents.dispatchEvent(
          new MessageEvent('message', {
            data:
              status === '200'
                ? {
                    type: PUBLIC_UPDATED_MESSAGE,
                    path: '/api/public/menus/summer',
                    seq: 'e1:1',
                    status: 200,
                    data: fresh,
                  }
                : {
                    type: PUBLIC_UPDATED_MESSAGE,
                    path: '/api/public/menus/summer',
                    seq: 'e1:1',
                    status: 404,
                  },
          }),
        );
      });

      release();
      await waitFor(() => expect(result.current.fetchStatus).toBe('idle'));
      expect(result.current.data).toEqual(status === '200' ? fresh : null);
    },
  );

  it('keeps guest pages working when reading navigator.serviceWorker throws SecurityError', async () => {
    vi.unstubAllGlobals();
    const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      get() {
        throw new DOMException('Service worker access denied', 'SecurityError');
      },
    });
    try {
      const queryClient = createTestQueryClient();
      const { result } = renderPublicHook(() => usePublicMenu('summer'), queryClient);
      await waitFor(() => expect(result.current.data).toEqual(summer));
    } finally {
      if (originalDescriptor) Object.defineProperty(navigator, 'serviceWorker', originalDescriptor);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('sends a single uncancelled request on reconnect even after SPA navigation and restores 5-minute freshness', async () => {
    const fresh = buildPublicMenu({ id: 1, name: 'Summer Single Reconnect', slug: 'summer' });
    const queryClient = createTestQueryClient();
    onlineManager.setOnline(false);

    // Load offline, unmount, remount (simulating SPA navigation so our online listener registers after TanStack's)
    const first = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(first.result.current.data).toEqual(summer));
    first.unmount();

    const second = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    await waitFor(() => expect(second.result.current.fetchStatus).toBe('idle'));

    mockApiResponse('get', '/api/public/menus/:slug', fresh);
    const reconnectRequests = captureRequest('get', '/api/public/menus/:slug');
    act(() => {
      // Simulates real browser ordering: onlineManager listener runs on window 'online' alongside ours
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(second.result.current.data).toEqual(fresh));
    expect(reconnectRequests.count()).toBe(1);
    second.unmount();

    // Next visit within 5 minutes must reuse the fresh cache with zero extra request
    const third = renderPublicHook(() => usePublicMenu('summer'), queryClient);
    expect(third.result.current.data).toEqual(fresh);
    expect(third.result.current.isFetching).toBe(false);
    expect(reconnectRequests.count()).toBe(1);
  });

  it.each(['404', '200'] as const)(
    'keeps a newer direct %s response over an older late 200 and delayed fallback messages (in flight or after)',
    async (directStatus) => {
      const olderLate = buildPublicMenu({ id: 1, name: 'Summer Older Late', slug: 'summer' });
      const newerDirect = buildPublicMenu({ id: 1, name: 'Summer Newer Direct', slug: 'summer' });
      const queryClient = createTestQueryClient();

      // Request 1 returned a cached fallback tagged by the SW
      server.use(
        http.get('/api/public/menus/:slug', () =>
          HttpResponse.json(summer, {
            status: 200,
            headers: { [SW_FALLBACK_HEADER]: '1', [SW_SEQ_HEADER]: 'e1:1' },
          }),
        ),
      );
      const first = renderPublicHook(() => usePublicMenu('summer'), queryClient);
      await waitFor(() => expect(first.result.current.data).toEqual(summer));
      first.unmount();

      // Reopening starts Request 2 (held so Request 1's delayed fallback and late 200 arrive in flight)
      let releaseDirect = () => {};
      const released = new Promise<void>((resolve) => {
        releaseDirect = resolve;
      });
      server.use(
        http.get('/api/public/menus/:slug', async () => {
          await released;
          return HttpResponse.json(directStatus === '404' ? { error: 'Not found' } : newerDirect, {
            status: directStatus === '404' ? 404 : 200,
            headers: { [SW_SEQ_HEADER]: 'e1:2' },
          });
        }),
      );
      const requests = captureRequest('get', '/api/public/menus/:slug');
      const second = renderPublicHook(() => usePublicMenu('summer'), queryClient);
      await requests.url;

      act(() => {
        serviceWorkerEvents.dispatchEvent(
          new MessageEvent('message', {
            data: {
              type: PUBLIC_FALLBACK_MESSAGE,
              path: '/api/public/menus/summer',
              seq: 'e1:1',
            },
          }),
        );
        serviceWorkerEvents.dispatchEvent(
          new MessageEvent('message', {
            data: {
              type: PUBLIC_UPDATED_MESSAGE,
              path: '/api/public/menus/summer',
              seq: 'e1:1',
              status: 200,
              data: olderLate,
            },
          }),
        );
      });

      releaseDirect();
      await waitFor(() => expect(second.result.current.fetchStatus).toBe('idle'));
      expect(second.result.current.data).toEqual(directStatus === '404' ? null : newerDirect);

      // Even if older messages from Request 1 arrive AFTER Request 2 finished, they are ignored
      act(() => {
        serviceWorkerEvents.dispatchEvent(
          new MessageEvent('message', {
            data: {
              type: PUBLIC_UPDATED_MESSAGE,
              path: '/api/public/menus/summer',
              seq: 'e1:1',
              status: 200,
              data: olderLate,
            },
          }),
        );
        serviceWorkerEvents.dispatchEvent(
          new MessageEvent('message', {
            data: {
              type: PUBLIC_FALLBACK_MESSAGE,
              path: '/api/public/menus/summer',
              seq: 'e1:1',
            },
          }),
        );
      });
      expect(second.result.current.data).toEqual(directStatus === '404' ? null : newerDirect);
      second.unmount();

      // For a newer direct 200, the fallback marker stays cleared so revisiting sends no extra request
      if (directStatus === '200') {
        const third = renderPublicHook(() => usePublicMenu('summer'), queryClient);
        expect(third.result.current.data).toEqual(newerDirect);
        expect(third.result.current.isFetching).toBe(false);
        expect(requests.count()).toBe(1);
      }
    },
  );

  it.each(['404', '200'] as const)(
    'keeps a newer direct %s response with SW sequence even if offline fires before the read completes',
    async (directStatus) => {
      const olderLate = buildPublicMenu({
        id: 1,
        name: 'Summer Older Before Drop',
        slug: 'summer',
      });
      const newerDirect = buildPublicMenu({
        id: 1,
        name: 'Summer Direct Before Drop',
        slug: 'summer',
      });
      const queryClient = createTestQueryClient();

      // Request 1 fell back
      server.use(
        http.get('/api/public/menus/:slug', () =>
          HttpResponse.json(summer, {
            status: 200,
            headers: { [SW_FALLBACK_HEADER]: '1', [SW_SEQ_HEADER]: 'e1:1' },
          }),
        ),
      );
      const first = renderPublicHook(() => usePublicMenu('summer'), queryClient);
      await waitFor(() => expect(first.result.current.data).toEqual(summer));
      first.unmount();

      // Request 2 gets a direct 404 or direct 200 with SW sequence e1:2, while older e1:1 arrives AND offline fires
      let releaseDirect = () => {};
      const released = new Promise<void>((resolve) => {
        releaseDirect = resolve;
      });
      server.use(
        http.get('/api/public/menus/:slug', async () => {
          await released;
          return HttpResponse.json(directStatus === '404' ? { error: 'Not found' } : newerDirect, {
            status: directStatus === '404' ? 404 : 200,
            headers: { [SW_SEQ_HEADER]: 'e1:2' },
          });
        }),
      );
      const requests = captureRequest('get', '/api/public/menus/:slug');
      const second = renderPublicHook(() => usePublicMenu('summer'), queryClient);
      await requests.url;

      act(() => {
        serviceWorkerEvents.dispatchEvent(
          new MessageEvent('message', {
            data: {
              type: PUBLIC_UPDATED_MESSAGE,
              path: '/api/public/menus/summer',
              seq: 'e1:1',
              status: 200,
              data: olderLate,
            },
          }),
        );
        onlineManager.setOnline(false);
      });

      releaseDirect();
      await waitFor(() => expect(second.result.current.fetchStatus).toBe('idle'));
      expect(second.result.current.data).toEqual(directStatus === '404' ? null : newerDirect);
    },
  );
});
