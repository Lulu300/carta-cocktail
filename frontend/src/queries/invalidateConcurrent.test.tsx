import { onlineManager } from '@tanstack/react-query';
import { afterEach, expect, it } from 'vitest';
import { updateMenu, useMenuMutation } from '../components/admin/menus/useMenuMutation';
import { menus } from '../services/api';
import { buildBottle, buildMenu, buildUnitListItem } from '../test/factories';
import { captureRequest, holdApiResponse, mockApiError, mockApiResponse } from '../test/msw/utils';
import { act, renderHook, waitFor } from '../test/test-utils';
import { refreshBottleStock, useBottleStock } from './bottles';
import { useInvalidateAfterWrite } from './invalidate';
import { qk } from './keys';
import { useMenu } from './menus';
import { createQueryClient } from './queryClient';
import { useUnits } from './units';

afterEach(() => onlineManager.setOnline(true));

it('preserves a paused menu change and performs its single final read on reconnect', async () => {
  const queryClient = createQueryClient();
  const menu = buildMenu({ id: 5, description: 'Old' });
  queryClient.setQueryData(qk.menu(5), menu);
  const path = '/api/menus/5';
  const saved = { ...menu, description: 'New' };
  const finish = holdApiResponse('put', path, saved);
  const writes = captureRequest('put', path);
  mockApiResponse('get', path, saved);
  const reads = captureRequest('get', path);
  const { result } = renderHook(
    () => ({
      menu: useMenu(5),
      refresh: useInvalidateAfterWrite(),
      edit: useMenuMutation<void>({
        menuId: 5,
        mutationFn: () => menus.update(5, { description: saved.description }),
        applyOptimistic: (state) => updateMenu(state, () => saved),
      }),
    }),
    { queryClient },
  );
  onlineManager.setOnline(false);
  act(() => result.current.edit.mutate());
  await waitFor(() => expect(result.current.menu.data?.description).toBe('New'));
  expect(result.current.edit.isPaused).toBe(true);
  expect(writes.count()).toBe(0);
  act(() => result.current.refresh([qk.menus]));
  await act(async () => onlineManager.setOnline(true));
  await writes.body;
  expect(reads.count()).toBe(0);
  expect(result.current.menu.data?.description).toBe('New');
  finish();
  await waitFor(() => expect(result.current.edit.isSuccess).toBe(true));
  expect(reads.count()).toBe(1);
  expect(writes.count()).toBe(1);
});

it.each([true, false])(
  'delivers the replacement stock to an imperative import read (cached: %s)',
  async (cached) => {
    const queryClient = createQueryClient();
    const path = '/api/bottles';
    const before = buildBottle({ name: 'Before' });
    const after = { ...before, name: 'After' };
    if (cached) queryClient.setQueryData(qk.bottles, { bottles: [before], version: '' });
    const release = holdApiResponse('get', path, [before]);
    const reads = captureRequest('get', path);
    const { result } = renderHook(
      () => ({ stock: useBottleStock(), refresh: useInvalidateAfterWrite() }),
      { queryClient },
    );
    if (!cached) await reads.body;
    const review = refreshBottleStock(queryClient).catch((error: unknown) => error);
    await waitFor(() => expect(reads.count()).toBe(cached ? 1 : 2));
    mockApiResponse('get', path, [after]);
    const replacement = captureRequest('get', path);
    const confirm = captureRequest('post', '/api/bottles/import/confirm');
    act(() => result.current.refresh([qk.bottles]));
    release();
    await waitFor(() => expect(result.current.stock.data?.bottles).toEqual([after]));
    expect(replacement.count()).toBe(1);
    expect(confirm.count()).toBe(0);
    expect(await review).toEqual({ bottles: [after], version: '' });
  },
);

it.each(['refused', 'superseded', 'unmounted'])(
  'settles a stock review when the replacement read is %s',
  async (phase) => {
    const queryClient = createQueryClient();
    const path = '/api/bottles';
    const before = buildBottle({ name: 'Before' });
    const after = { ...before, name: 'After' };
    queryClient.setQueryData(qk.bottles, { bottles: [before], version: '' });
    const stock = renderHook(() => useBottleStock().data, { queryClient });
    const { result } = renderHook(useInvalidateAfterWrite, { queryClient });
    const confirm = captureRequest('post', '/api/bottles/import/confirm');
    const first = holdApiResponse('get', path, [before]);
    const started = captureRequest('get', path);
    const review = refreshBottleStock(queryClient).catch((error: unknown) => error);
    await started.body;

    const refused = phase === 'refused';
    const release = holdApiResponse(
      'get',
      path,
      refused ? { error: 'Busy' } : [{ ...before, name: 'Intermediate' }],
      refused ? 429 : 200,
    );
    const replacement = captureRequest('get', path);
    act(() => result.current([qk.bottles]));
    await replacement.body;
    mockApiResponse('get', path, [after]);
    const useful = captureRequest('get', path);
    if (phase === 'unmounted') stock.unmount();
    const expected = { bottles: [after], version: '' };
    await act(async () => {
      if (phase === 'superseded') result.current([qk.bottles]);
      release();
      first();
      if (phase === 'superseded') expect(await review).toEqual(expected);
      else if (refused) expect(await review).toMatchObject({ status: 429 });
      // TanStack reverts to the cached data after the last observer leaves.
      else expect(await review).toMatchObject({ bottles: [before] });
    });
    if (phase !== 'superseded') {
      expect(useful.count()).toBe(0);
      expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: [before] });
      await act(async () => expect(await refreshBottleStock(queryClient)).toEqual(expected));
    }
    if (phase !== 'unmounted') await waitFor(() => expect(stock.result.current).toEqual(expected));
    expect(queryClient.getQueryData(qk.bottles)).toEqual(expected);
    expect(useful.count()).toBe(1);
    expect(replacement.count()).toBe(1);
    expect(confirm.count()).toBe(0);
  },
);

it.each(['initial', 'retry', 'unmounted'])(
  'resumes only a useful units read after an offline %s',
  async (phase) => {
    const queryClient = createQueryClient();
    const path = '/api/units';
    const { result } = renderHook(useInvalidateAfterWrite, { queryClient });
    if (phase === 'retry') {
      mockApiError('get', path, 503, 'Busy');
      // Let the retry policy decide while still online, then lose the network before the attempt.
      queryClient.setQueryDefaults(qk.units, {
        retryDelay: () => {
          queueMicrotask(() => onlineManager.setOnline(false));
          return 0;
        },
      });
    } else onlineManager.setOnline(false);
    const started = captureRequest('get', path);
    const page = renderHook(useUnits, { queryClient });
    const state = () => queryClient.getQueryState(qk.units);
    await waitFor(() => expect(state()?.fetchStatus).toBe('paused'));
    expect(started.count()).toBe(Number(phase === 'retry'));
    if (phase === 'unmounted') page.unmount();
    const unit = buildUnitListItem({ name: 'Fresh' });
    mockApiResponse('get', path, [unit]);
    const useful = captureRequest('get', path);
    act(() => result.current([qk.units]));
    expect(useful.count()).toBe(0);
    await act(async () => onlineManager.setOnline(true));
    if (phase === 'unmounted') {
      expect(useful.count()).toBe(0);
      renderHook(useUnits, { queryClient });
    }
    await waitFor(() => expect(state()?.data).toEqual([unit]));
    expect(useful.count()).toBe(1);
    expect(state()?.dataUpdateCount).toBe(1);
  },
);
