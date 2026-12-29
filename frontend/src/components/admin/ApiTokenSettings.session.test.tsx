import { onlineManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider, useAuth } from '../../contexts/AuthContext';
import { ConfirmProvider } from '../../contexts/ConfirmContext';
import { qk } from '../../queries/keys';
import { currentTokenSession } from '../../queries/apiTokens';
import { createQueryClient } from '../../queries/queryClient';
import { buildApiToken } from '../../test/factories';
import { server } from '../../test/msw/server';
import { captureRequest, errorResponse, mockApiError, mockApiResponse } from '../../test/msw/utils';
import { act, render, screen, waitFor, within } from '../../test/test-utils';
import { toast } from '../ui/ToastStore';
import ApiTokenSettings from './ApiTokenSettings';

const account = { id: 1, email: 'admin@example.test' };
const path = '/api/api-tokens';
const item = buildApiToken({ id: 7, name: 'Report' });
const other = buildApiToken({ id: 8, name: 'Second session' });

beforeEach(() => {
  vi.spyOn(toast, 'success').mockReturnValue('success');
  vi.spyOn(toast, 'error').mockReturnValue('error');
});

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

function barrier() {
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release };
}

async function openSettings() {
  const queryClient = createQueryClient();
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  const login = async () => {
    await act(() => result.current.login(account.email, 'synthetic'));
  };
  mockApiResponse('post', '/api/auth/login', { user: account, token: 'first' });
  await login();
  return {
    queryClient,
    open: () =>
      render(
        <ConfirmProvider>
          <ApiTokenSettings />
        </ConfirmProvider>,
        { queryClient },
      ),
    changeSession: async (session: 'same' | 'new' | 'login' | 'rotated' | 'failed') => {
      if (session === 'new') act(() => result.current.logout());
      if (session === 'new' || session === 'login') {
        mockApiResponse('post', '/api/auth/login', { user: account, token: 'second' });
        await login();
      }
      if (session === 'rotated') act(() => result.current.updateSession(account, 'rotated'));
      if (session === 'failed') {
        mockApiError('post', '/api/auth/login', 401, 'Refused');
        await act(async () => {
          await expect(result.current.login(account.email, 'invalid')).rejects.toMatchObject({
            status: 401,
          });
        });
      }
    },
  };
}

async function submit(user: ReturnType<typeof userEvent.setup>, method: 'post' | 'delete') {
  if (method === 'post') {
    await user.type(screen.getByLabelText(/Token name/), item.name);
    await user.click(screen.getByRole('button', { name: 'Create token' }));
  } else {
    await user.click(screen.getByRole('button', { name: 'Revoke Report' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revoke' }),
    );
  }
}

function expectFeedback(revoked: boolean, refused: boolean) {
  expect(toast.success).toHaveBeenCalledTimes(Number(revoked));
  if (revoked) expect(toast.success).toHaveBeenCalledWith('Token revoked');
  expect(toast.error).toHaveBeenCalledTimes(Number(refused));
  if (refused)
    expect(toast.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'Refused' }));
}

async function expectList(rows: (typeof item)[]) {
  expect(await screen.findByText(rows[0]?.name ?? 'No API token yet.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Revoke Report' }) !== null).toBe(
    rows.includes(item),
  );
}

describe.each(['post', 'delete'] as const)('return while %s is pending', (method) => {
  const writePath = method === 'post' ? path : path + '/7';
  const initial = method === 'post' ? [] : [item];
  const saved = method === 'post' ? [item] : [];

  it.each([
    ['same', true, true],
    ['same', true, false],
    ['same', false, true],
    ['same', false, false],
    ['new', true, true],
    ['new', true, false],
    ['new', false, true],
    ['new', false, false],
    ['login', true, true],
    ['login', true, false],
    ['login', false, true],
    ['login', false, false],
    ['failed', true, false],
    ['failed', false, true],
    ['rotated', true, true],
    ['rotated', true, false],
    ['rotated', false, true],
    ['rotated', false, false],
  ] as const)(
    '%s session, accepted %s, return read pending %s',
    async (session, accepted, pending) => {
      const user = userEvent.setup();
      const { queryClient, open, changeSession } = await openSettings();
      const replaced = session === 'new' || session === 'login';
      const write = barrier();
      const read = barrier();
      const snapshots: string[][] = [];
      const signals: AbortSignal[] = [];
      let rows = initial;
      server.use(
        http.get(path, async ({ request }) => {
          const snapshot = rows;
          signals.push(request.signal);
          snapshots.push(snapshot.map(({ name }) => name));
          if (pending && snapshots.length === 2) await read.ready;
          return HttpResponse.json(snapshot);
        }),
        http[method](writePath, async () => {
          await write.ready;
          if (!accepted) return errorResponse(409, 'Refused');
          if (!replaced) rows = saved;
          return HttpResponse.json(method === 'post' ? { ...item, token: 'synthetic' } : {});
        }),
      );
      const writes = captureRequest(method, writePath);
      const first = open();
      const firstKey = qk.apiTokens(currentTokenSession());
      await expectList(initial);
      await submit(user, method);
      await writes.body;
      first.unmount();
      await changeSession(session);
      if (replaced) rows = [other];
      await waitFor(() => expect(queryClient.getQueryState(firstKey)).toBeUndefined());
      expect.soft(currentTokenSession() === firstKey[1]).toBe(!replaced);
      open();
      await waitFor(() => expect(snapshots).toHaveLength(2));
      const before = rows;
      if (!pending) await expectList(before);
      const draft = screen.getByLabelText(/Token name/);
      await user.type(draft, 'Draft B');
      write.release();
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      read.release();
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      const refresh = accepted && !replaced;
      expect(signals[1]?.aborted).toBe(pending && refresh);
      expect(snapshots).toEqual(
        [initial, before, ...(refresh ? [saved] : [])].map((list) => list.map(({ name }) => name)),
      );
      await expectList(rows);
      expect(screen.queryByLabelText('New token')).not.toBeInTheDocument();
      expect(draft).toHaveValue('Draft B');
      expect(writes.count()).toBe(1);
      expectFeedback(refresh && method === 'delete', !accepted && !replaced);
    },
  );

  it.each([true, false])(
    'does not send an offline write after login (logout: %s)',
    async (logout) => {
      const { open, changeSession, queryClient } = await openSettings();
      mockApiResponse('get', path, initial);
      const writes = captureRequest(method, writePath);
      const first = open();
      await expectList(initial);
      onlineManager.setOnline(false);
      await submit(userEvent.setup(), method);
      await waitFor(() =>
        expect(queryClient.getMutationCache().getAll()[0]?.state.isPaused).toBe(true),
      );
      first.unmount();
      await changeSession(logout ? 'new' : 'login');
      mockApiResponse('get', path, [other]);
      open();
      await act(async () => onlineManager.setOnline(true));
      await screen.findByText(other.name);
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      expect(writes.count()).toBe(0);
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    },
  );
});
