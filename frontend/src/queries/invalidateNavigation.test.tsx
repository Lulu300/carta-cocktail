import { CancelledError } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { afterEach, expect, it } from 'vitest';
import IngredientsPage from '../pages/admin/IngredientsPage';
import UnitsPage from '../pages/admin/UnitsPage';
import { units } from '../services/api';
import {
  buildCocktailDetail,
  buildCocktailIngredient,
  buildIngredientListItem,
  buildUnitListItem,
} from '../test/factories';
import { clearToasts, renderWithFeedback } from '../test/feedback';
import { server } from '../test/msw/server';
import { captureRequest, holdApiResponse, mockApiResponse } from '../test/msw/utils';
import { act, renderHook, screen, waitFor, within } from '../test/test-utils';
import { useCocktail, useCocktails, useDeleteCocktail } from './cocktails';
import { useCatalogUpdate } from './invalidate';
import { qk } from './keys';
import { createQueryClient } from './queryClient';

afterEach(clearToasts);

const usage = { id: 1, name: 'Summer' };
const unit = buildUnitListItem({ id: 1, name: 'Dash' });
const ingredient = buildIngredientListItem({ id: 1, name: 'Mint' });

it.each([200, 409])(
  'keeps only valid first reads across navigation and DELETE %i',
  async (status) => {
    const user = userEvent.setup();
    const client = createQueryClient();
    const path = '/api/cocktails/1';
    const release = holdApiResponse(
      'delete',
      path,
      status === 200 ? {} : { error: 'Conflict' },
      status,
    );
    const deletion = captureRequest('delete', path);
    const source = renderHook(useDeleteCocktail, { queryClient: client });
    act(() => source.result.current.mutate(1));
    await deletion.body;
    source.unmount();

    const signals: AbortSignal[] = [];
    const reads = [
      { item: unit, key: qk.units },
      { item: ingredient, key: qk.ingredients },
    ].map(({ item, key }) => {
      const url = '/api/' + key[0];
      const finish = holdApiResponse('get', url, [{ ...item, cocktails: [usage] }]);
      server.use(
        http.get(url, ({ request }) => {
          signals.push(request.signal);
        }),
      );
      return { key, url, item, finish };
    });
    renderWithFeedback(
      <>
        <UnitsPage />
        <IngredientsPage />
      </>,
      { queryClient: client },
    );
    await waitFor(() => expect(signals).toHaveLength(2));
    const first = reads.map(({ key }) => client.getQueryCache().find({ queryKey: key })!.promise);
    const useful = reads.map(({ url, item }) => {
      mockApiResponse('get', url, [item]);
      return captureRequest('get', url);
    });
    release();
    await waitFor(() => expect(client.isMutating()).toBe(0));
    for (const read of reads) read.finish();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(deletion.count()).toBe(1);
    for (const { key } of reads) expect(client.getQueryState(key)?.dataUpdateCount).toBe(1);
    if (status === 409) {
      expect(await screen.findByText('In 1 cocktail')).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Show the 1 recipe that uses Dash' }),
      ).toBeVisible();
      expect(signals.every((signal) => !signal.aborted)).toBe(true);
      expect(useful.map((read) => read.count())).toEqual([0, 0]);
      return;
    }
    expect(useful.map((read) => read.count())).toEqual([1, 1]);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
    for (const promise of first) await expect(promise).rejects.toBeInstanceOf(CancelledError);
    expect(await screen.findByText('In no cocktail')).toBeVisible();
    const row = screen.getByText('Unused').closest('tr')!;
    const remove = captureRequest('delete', '/api/units/1');
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(remove.count()).toBe(0);
    await user.click(dialog.getByRole('button', { name: 'Delete' }));
    await screen.findByText('Unit deleted');
    expect(remove.count()).toBe(1);
  },
);

it('replaces pending recipe reads after a late unit rename without starting inactive queries', async () => {
  const queryClient = createQueryClient();
  const updated = { ...unit, name: 'Drop' };
  const release = holdApiResponse('put', '/api/units/1', updated);
  const put = captureRequest('put', '/api/units/1');
  const source = renderHook(() => useCatalogUpdate(units.update, qk.units), { queryClient });
  const rename = source.result.current(1, { name: updated.name });
  await put.body;
  source.unmount();
  const old = buildCocktailDetail({ ...usage, ingredients: [buildCocktailIngredient({ unit })] });
  const next = { ...old, ingredients: [{ ...old.ingredients[0], unit: updated }] };
  const list = '/api/cocktails';
  const detail = list + '/1';
  const finishList = holdApiResponse('get', list, [old]);
  const finishDetail = holdApiResponse('get', detail, old);
  const pending = [list, detail].map((url) => captureRequest('get', url));
  queryClient.setQueryData(qk.cocktail(2), { ...old, id: 2 });
  const inactive = captureRequest('get', list + '/2');
  const { result } = renderHook(() => [useCocktails().data?.[0], useCocktail(1).data], {
    queryClient,
  });
  await Promise.all(pending.map((read) => read.body));
  mockApiResponse('get', list, [next]);
  mockApiResponse('get', detail, next);
  const useful = [list, detail].map((url) => captureRequest('get', url));
  release();
  await rename;
  finishList();
  finishDetail();
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(useful.map((read) => read.count())).toEqual([1, 1]);
  for (const key of [qk.cocktails, qk.cocktail(1)]) {
    expect(queryClient.getQueryState(key)?.dataUpdateCount).toBe(1);
  }
  expect(put.count()).toBe(1);
  expect(inactive.count()).toBe(0);
  expect(queryClient.getQueryState(qk.cocktail(2))?.isInvalidated).toBe(true);
  await waitFor(() =>
    expect(result.current.map((item) => item?.ingredients[0]?.unit.name)).toEqual(['Drop', 'Drop']),
  );
});
