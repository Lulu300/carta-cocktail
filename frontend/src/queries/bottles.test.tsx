import { CancelledError } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { useBottleReads } from '../components/import/useImportReferenceLists';
import { storeSessionToken } from '../services/sessionToken';
import { buildBottle, buildCocktailDetail, buildCocktailIngredient } from '../test/factories';
import { captureRequest, holdApiResponse, mockApiError, mockApiResponse } from '../test/msw/utils';
import { act, renderHook } from '../test/test-utils';
import { bottleDeletions, refreshBottleStock } from './bottles';
import { useDeleteBottle } from './invalidate';
import { qk } from './keys';
import { createQueryClient } from './queryClient';

const bottles = [buildBottle({ id: 7 }), buildBottle({ id: 8 })];
const stock = { bottles, version: '' };
const path = '/api/bottles';
const success = {
  deleted: true,
  message: 'Deleted',
  impact: { bottles: [], cocktails: [], menus: [] },
};

function setup() {
  const queryClient = createQueryClient();
  queryClient.setQueryData(qk.bottles, stock);
  const { result } = renderHook(useDeleteBottle, { queryClient });
  const excluded = () => [...bottleDeletions(queryClient).getSnapshot()];
  return { queryClient, excluded, remove: result.current };
}

it('only releases exclusions confirmed before a successful stock read started', async () => {
  const { queryClient, excluded, remove } = setup();
  const reads = renderHook(useBottleReads, { queryClient });
  const release = holdApiResponse('get', path, bottles);
  const started = captureRequest('get', path);
  await remove(7, {});
  const first = refreshBottleStock(queryClient);
  await started.url;
  await remove(8, {});
  expect(excluded()).toEqual([7, 8]);
  expect(queryClient.getQueryData(qk.bottles)).toBe(stock);
  expect(reads.result.current.completed).toBe(0);
  await act(async () => {
    release();
    await first;
  });
  expect(reads.result.current.completed).toBe(1);
  expect(excluded()).toEqual([8]);
  // Neither structural sharing nor a missing version tells when this data was read.
  expect(queryClient.getQueryData(qk.bottles)).toBe(stock);
  act(() => {
    queryClient.setQueryData(qk.bottles, stock);
  });
  expect(excluded()).toEqual([8]);
  mockApiError('get', path, 429, 'Busy');
  await expect(refreshBottleStock(queryClient)).rejects.toMatchObject({ status: 429 });
  expect(excluded()).toEqual([8]);
  mockApiResponse('get', path, bottles);
  await act(async () => {
    await refreshBottleStock(queryClient);
  });
  expect(excluded()).toEqual([]);
});

it('scopes exclusions to retained stock across login changes without inventing a read', async () => {
  const { queryClient, excluded, remove } = setup();
  const reads = renderHook(useBottleReads, { queryClient });
  const other = setup();
  await remove(7, {});
  expect(other.excluded()).toEqual([]);
  expect(excluded()).toEqual([7]);
  queryClient.removeQueries({ queryKey: qk.bottles });
  queryClient.setQueryData(qk.bottles, stock);
  expect(excluded()).toEqual([]);
  await remove(8, {});
  expect(excluded()).toEqual([8]);
  storeSessionToken('rotation');
  expect(excluded()).toEqual([8]);
  storeSessionToken('replacement', undefined, true);
  expect.soft(excluded()).toEqual([8]);
  expect(other.excluded()).toEqual([]);
  expect(queryClient.getQueryData(qk.bottles)).toBe(stock);
  expect(reads.result.current.completed).toBe(0);
  mockApiResponse('get', path, bottles);
  await act(async () => {
    await refreshBottleStock(queryClient);
  });
  expect(reads.result.current.completed).toBe(1);
  expect(excluded()).toEqual([]);
});

it('marks inactive data stale without applying a previous login’s deletion', async () => {
  storeSessionToken('admin-token');
  const { queryClient, excluded, remove } = setup();
  const release = holdApiResponse('delete', '/api/bottles/7', success);
  const started = captureRequest('delete', '/api/bottles/7');
  const pending = remove(7, {});
  await started.url;
  localStorage.setItem('token', 'replacement');
  const recipe = buildCocktailDetail({
    ingredients: [
      buildCocktailIngredient({
        sourceType: 'CATEGORY',
        preferredBottles: [{ id: 8, cocktailIngredientId: 1, bottleId: 7, bottle: bottles[0]! }],
      }),
    ],
  });
  queryClient.setQueryData(qk.cocktail(1), recipe);
  release();
  await expect(pending).rejects.toBeInstanceOf(CancelledError);
  expect(excluded()).toEqual([]);
  expect(queryClient.getQueryData(qk.cocktail(1))).toBe(recipe);
  expect(queryClient.getQueryState(qk.cocktail(1))?.isInvalidated).toBe(true);
  expect(queryClient.getQueryData(qk.bottles)).toBe(stock);
  expect(queryClient.getQueryState(qk.bottles)?.isInvalidated).toBe(true);
});

it('does not confirm a forced deletion, an unconfirmed response or a refusal', async () => {
  const { excluded, remove } = setup();
  await remove(7, { force: true });
  mockApiResponse('delete', '/api/bottles/7', { ...success, deleted: false });
  await remove(7, {});
  mockApiError('delete', '/api/bottles/7', 429, 'Busy');
  await expect(remove(7, {})).rejects.toMatchObject({ status: 429 });
  expect(excluded()).toEqual([]);
});
