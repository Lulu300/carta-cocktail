import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { http } from 'msw';
import { authSession, publicReadApi } from '../services/http';
import { sessionGeneration } from '../services/sessionToken';
import { ADMIN_USER } from '../test/msw/handlers';
import { server } from '../test/msw/server';
import { captureRequest, holdApiResponse, mockApiError } from '../test/msw/utils';
import { AuthProvider, useAuth } from './AuthContext';

function denied(): never {
  throw new DOMException('Storage denied', 'SecurityError');
}

beforeEach(() => {
  expect(window.localStorage.length).toBe(0);
  expect(vi.mocked(window.localStorage.getItem).mock.calls.length).toBe(0);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function expectMenuRequest(token: string | null) {
  let matches = false;
  server.use(
    http.get(
      '/api/public/menus',
      ({ request }) => {
        matches = request.headers.get('authorization') === (token ? `Bearer ${token}` : null);
      },
      { once: true },
    ),
  );
  await publicReadApi.listMenus();
  expect(matches).toBe(true);
}

it('installs the same storage double on globalThis and window', () => {
  expect(globalThis.localStorage === window.localStorage).toBe(true);
  expect(vi.isMockFunction(window.localStorage.getItem)).toBe(true);
});

it('retains the active session if reading storage stops working after login', async () => {
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await act(() => result.current.login(ADMIN_USER.email, 'password'));
  vi.mocked(localStorage.getItem).mockImplementation(denied);
  await expectMenuRequest('test-token');
});

it.each(['property', 'getItem', 'setItem'])(
  'keeps login, renewal and logout in sync when %s fails',
  async (failure) => {
    const me = captureRequest('get', '/api/auth/me');
    const storage = window.localStorage;
    if (failure !== 'setItem') storage.setItem('token', 'hidden');
    if (failure === 'property') vi.spyOn(window, 'localStorage', 'get').mockImplementation(denied);
    else if (failure === 'getItem') vi.mocked(storage.getItem).mockImplementationOnce(denied);
    else vi.mocked(storage.setItem).mockImplementation(denied);

    const { result } = renderHook(useAuth, { wrapper: AuthProvider });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.token === null).toBe(true);
    await expectMenuRequest(null);
    expect(me.count()).toBe(0);

    await act(() => result.current.login(ADMIN_USER.email, 'password'));
    expect(result.current.user).toEqual(ADMIN_USER);
    expect(result.current.token === 'test-token').toBe(true);
    await expectMenuRequest('test-token');
    const first = sessionGeneration;
    // Even an identical login response starts a new session in this document.
    await act(() => result.current.login(ADMIN_USER.email, 'password'));
    expect(sessionGeneration).not.toBe(first);
    const second = sessionGeneration;
    act(() => result.current.updateSession(ADMIN_USER, 'renewed'));
    await expectMenuRequest('renewed');
    expect(sessionGeneration).toBe(second);
    expect(storage.getItem('token') === (failure === 'setItem' ? null : 'hidden')).toBe(true);

    act(() => result.current.logout());
    expect(result.current.user).toBeNull();
    expect(result.current.token === null).toBe(true);
    await expectMenuRequest(null);
  },
);

it.each([
  ['logout', 'removeItem'],
  ['401', 'removeItem'],
  ['logout', 'read-only'],
  ['401', 'read-only'],
])('keeps guests signed out after %s with %s denied', async (end, failure) => {
  localStorage.setItem('token', 'stored');
  vi.mocked(localStorage.removeItem).mockImplementation(denied);
  if (failure === 'read-only') vi.mocked(localStorage.setItem).mockImplementation(denied);
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.user).toEqual(ADMIN_USER));
  if (end === 'logout') act(() => result.current.logout());
  else {
    mockApiError('get', '/api/auth/me', 401, 'Expired');
    await act(async () => {
      await expect(authSession.me()).rejects.toMatchObject({ status: 401 });
    });
  }
  expect(result.current.user).toBeNull();
  expect(result.current.token === null).toBe(true);
  expect(Boolean(localStorage.getItem('token'))).toBe(failure === 'read-only');
  vi.mocked(localStorage.setItem).mockReset();
  vi.mocked(localStorage.removeItem).mockReset();
  await expectMenuRequest(null);
});

it('treats a cleared value as absent on startup', async () => {
  localStorage.setItem('token', '');
  const me = captureRequest('get', '/api/auth/me');
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  expect(result.current.token === null).toBe(true);
  expect(result.current.isLoading).toBe(false);
  await expectMenuRequest(null);
  expect(me.count()).toBe(0);
});

it('masks a value even when storage silently ignores removal', async () => {
  localStorage.setItem('token', 'stored');
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.user).toEqual(ADMIN_USER));
  vi.mocked(localStorage.removeItem).mockImplementationOnce(() => undefined);
  act(() => result.current.logout());
  await expectMenuRequest(null);
});

it('keeps a replacement in memory through a late 401, then expires it on its own 401', async () => {
  localStorage.setItem('token', 'stored');
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.user).toEqual(ADMIN_USER));
  const release = holdApiResponse('get', '/api/auth/me', { error: 'Expired' }, 401);
  const sent = captureRequest('get', '/api/auth/me');
  const pending = authSession.me();
  await sent.body;
  vi.mocked(localStorage.setItem).mockImplementation(denied);
  act(() => result.current.updateSession(ADMIN_USER, 'renewed'));
  expect(localStorage.getItem('token') === null).toBe(true);
  release();
  await expect(pending).rejects.toMatchObject({ status: 401 });
  expect(result.current.token === 'renewed').toBe(true);
  await expectMenuRequest('renewed');
  await act(async () => {
    await expect(authSession.me()).rejects.toMatchObject({ status: 401 });
  });
  expect(result.current.user).toBeNull();
  expect(localStorage.getItem('token') === null).toBe(true);
  await expectMenuRequest(null);
});

it.each(['401', 'logout'])('preserves another tab after %s in a memory session', async (end) => {
  vi.mocked(localStorage.getItem).mockImplementationOnce(denied);
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await act(() => result.current.login(ADMIN_USER.email, 'password'));
  const release = holdApiResponse('get', '/api/auth/me', { error: 'Expired' }, 401);
  const sent = captureRequest('get', '/api/auth/me');
  const pending = authSession.me();
  await sent.body;
  localStorage.setItem('token', 'other');
  if (end === 'logout') act(() => result.current.logout());
  await act(async () => {
    release();
    await expect(pending).rejects.toMatchObject({ status: 401 });
  });
  expect(result.current.user).toBeNull();
  expect(localStorage.getItem('token') === 'other').toBe(true);
  await expectMenuRequest(null);
});

it('preserves another tab when a renewed session cannot be stored', async () => {
  localStorage.setItem('token', 'first');
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.user).toEqual(ADMIN_USER));
  localStorage.setItem('token', 'other');
  vi.mocked(localStorage.setItem).mockImplementationOnce(denied);
  act(() => result.current.updateSession(ADMIN_USER, 'renewed'));
  expect(localStorage.getItem('token') === 'other').toBe(true);
  await expectMenuRequest('renewed');
  act(() => result.current.logout());
  expect(localStorage.getItem('token') === 'other').toBe(true);
  await expectMenuRequest(null);
});
