import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { CancelledError } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import * as forms from 'react-hook-form';
import { Route, Routes } from 'react-router-dom';
import { server } from '../test/msw/server';
import userEvent from '@testing-library/user-event';
import CocktailForm from '../components/admin/cocktails/CocktailForm';
import type { CocktailFormValues } from '../components/admin/cocktails/cocktailFormSchema';
import i18n from '../i18n';
import { updateMenu, useMenuMutation } from '../components/admin/menus/useMenuMutation';
import { menus, units } from '../services/api';
import BottlesPage from '../pages/admin/BottlesPage';
import CategoriesPage from '../pages/admin/CategoriesPage';
import CocktailsPage from '../pages/admin/CocktailsPage';
import IngredientsPage from '../pages/admin/IngredientsPage';
import MenuBottleEditPage from '../pages/admin/MenuBottleEditPage';
import UnitsPage from '../pages/admin/UnitsPage';
import {
  buildBottle,
  buildCategoryListItem,
  buildCocktailDetail,
  buildCocktailIngredient,
  buildIngredientListItem,
  buildMenu,
  buildMenuBottle,
  buildMenuCocktail,
  buildPublicCocktail,
  buildShortage,
  buildUnitListItem,
} from '../test/factories';
import { clearToasts, renderWithFeedback } from '../test/feedback';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockItemInUse,
} from '../test/msw/utils';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '../test/test-utils';
import { resumeDraft } from '../test/unsavedChanges';
import type { Bottle, CocktailDetail, MenuDetail } from '../types';
import {
  useCocktail,
  useCocktails,
  useCreateCocktail,
  useDeleteCocktail,
  useUpdateCocktail,
} from './cocktails';
import { useCocktailsAvailability } from './availability';
import { bottleDeletions, refreshBottleStock } from './bottles';
import { useCatalogUpdate, useDeleteBottle } from './invalidate';
import { qk } from './keys';
import { useMenu } from './menus';
import { useShortages } from './shortages';
import { createQueryClient } from './queryClient';
import { useUnits } from './units';

vi.mock(import('react-hook-form'), async (original) => ({ ...(await original()) }));

afterEach(clearToasts);

const old = { id: 1, name: 'Original' };
const renamed = { ...old, name: 'Summer' };
const unit = buildUnitListItem({ id: 1, name: 'Dash' });
const ingredient = buildIngredientListItem({ id: 1, name: 'Mint' });

function freshCache() {
  const client = createQueryClient();
  client.setQueryData(qk.publicCocktail(1, 'guest'), old);
  client.setQueryData(qk.publicMenus, []);
  client.setQueryData(qk.publicMenu('summer', 'guest'), old);
  client.setQueryData(qk.publicUnits, []);
  client.setQueryData(qk.apiTokens(7), []);
  return client;
}

function checkUnrelated(client: ReturnType<typeof createQueryClient>) {
  for (const key of [
    qk.publicCocktail(1, 'guest'),
    qk.publicMenus,
    qk.publicMenu('summer', 'guest'),
    qk.publicUnits,
    qk.apiTokens(7),
  ]) {
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  }
}

it.each(['create', 'rename', 'remove line', 'delete'])(
  'shows current usages immediately after recipe change: %s',
  async (action) => {
    const user = userEvent.setup();
    const client = freshCache();
    const before = action === 'create' ? [] : [old];
    const after = action === 'create' || action === 'rename' ? [renamed] : [];
    client.setQueryData(qk.units, [{ ...unit, cocktails: before }]);
    client.setQueryData(qk.ingredients, [{ ...ingredient, cocktails: before }]);
    client.setQueryData(qk.menus, []);
    client.setQueryData(qk.shortages, []);
    client.setQueryData(qk.availability, {});
    client.setQueryData(qk.cocktails, before);
    mockApiResponse('get', '/api/units', [{ ...unit, cocktails: after }]);
    mockApiResponse('get', '/api/ingredients', [{ ...ingredient, cocktails: after }]);
    const unitReads = captureRequest('get', '/api/units');
    const ingredientReads = captureRequest('get', '/api/ingredients');
    const { result } = renderHook(
      () => ({
        create: useCreateCocktail(),
        update: useUpdateCocktail(),
        remove: useDeleteCocktail(),
      }),
      { queryClient: client },
    );
    const data = {
      name: renamed.name,
      ingredients:
        action === 'remove line'
          ? []
          : [{ sourceType: 'INGREDIENT' as const, ingredientId: 1, quantity: 1, unitId: 1 }],
    };
    await act(async () => {
      if (action === 'create') await result.current.create.mutateAsync(data);
      else if (action === 'delete') await result.current.remove.mutateAsync(1);
      else await result.current.update.mutateAsync({ id: 1, data });
    });
    expect(unitReads.count() + ingredientReads.count()).toBe(0);
    expect(client.getQueryState(qk.ingredients)?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.availability)?.isInvalidated).toBe(true);
    renderWithFeedback(<UnitsPage />, { queryClient: client });
    await waitFor(() => expect(unitReads.count()).toBe(1));
    await waitFor(() =>
      expect(client.getQueryData(qk.units)).toEqual([{ ...unit, cocktails: after }]),
    );
    if (after.length) {
      await user.click(
        await screen.findByRole('button', { name: 'Show the 1 recipe that uses Dash' }),
      );
      expect(await screen.findByRole('link', { name: renamed.name })).toBeVisible();
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    } else {
      await screen.findByText('Unused');
      const deletion = captureRequest('delete', '/api/units/1');
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      const dialog = within(await screen.findByRole('alertdialog'));
      await user.click(dialog.getByRole('button', { name: 'Delete' }));
      await screen.findByText('Unit deleted');
      expect(deletion.count()).toBe(1);
    }
    renderWithFeedback(<IngredientsPage />, { queryClient: client });
    await waitFor(() =>
      expect(client.getQueryData(qk.ingredients)).toEqual([{ ...ingredient, cocktails: after }]),
    );
    expect(
      await screen.findByText(after.length ? 'In 1 cocktail' : 'In no cocktail'),
    ).toBeVisible();
    expect(ingredientReads.count()).toBe(1);
    expect(client.getQueryState(qk.menus)?.isInvalidated).toBe(action !== 'create');
    for (const key of [qk.shortages, qk.cocktails, qk.availability]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    checkUnrelated(client);
  },
);

it('updates an open usage dialog when the read after navigation finishes', async () => {
  const user = userEvent.setup();
  const client = freshCache();
  client.setQueryData(qk.units, [{ ...unit, cocktails: [old] }]);
  await client.invalidateQueries({ queryKey: qk.units });
  const release = holdApiResponse('get', '/api/units', [{ ...unit, cocktails: [renamed] }]);
  const deletion = captureRequest('delete', '/api/units/1');
  renderWithFeedback(<UnitsPage />, { queryClient: client });
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  expect(screen.getByRole('link', { name: old.name })).toBeVisible();
  release();
  expect(await screen.findByRole('link', { name: renamed.name })).toBeVisible();
  mockApiResponse('get', '/api/units', [unit]);
  await act(() => client.invalidateQueries({ queryKey: qk.units }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByText('Unused')).toBeVisible();
  mockApiResponse('get', '/api/units', [{ ...unit, cocktails: [renamed] }]);
  await act(() => client.invalidateQueries({ queryKey: qk.units }));
  await screen.findByRole('button', { name: 'Show the 1 recipe that uses Dash' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(deletion.count()).toBe(0);
});

function recipe(field?: string) {
  const nameOf = (source: string) => (source === field ? renamed.name : old.name);
  const line = buildCocktailIngredient({
    unit: { ...unit, name: nameOf('unit') },
    ingredient: { ...ingredient, name: nameOf('ingredient') },
  });
  const category = buildCategoryListItem({ id: 1, name: nameOf('category') });
  return buildCocktailDetail({
    id: 1,
    ingredients: [
      line,
      buildCocktailIngredient({
        sourceType: 'CATEGORY',
        ingredient: null,
        category,
        categoryId: 1,
      }),
    ],
  });
}

function withoutFields<T extends object, K extends keyof T>(source: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...source };
  for (const key of keys) delete copy[key];
  return copy;
}

// Menu details embed recipe lines, but only the recipe endpoints include preferences.
function recipeMenu(id: number, detail: CocktailDetail) {
  const entry = buildMenuCocktail({ id: 1, menuId: id, cocktail: detail });
  const cocktail = {
    ...withoutFields(detail, 'instructions', 'menus'),
    ingredients: detail.ingredients.map((line) => ({
      ...withoutFields(line, 'preferredBottles'),
      bottle: line.bottle && withoutFields(line.bottle, 'category'),
    })),
  };
  return buildMenu({ id, cocktails: [{ ...entry, cocktail }] });
}

function bottleRecipe(name: string) {
  const bottle = buildBottle({ id: 1, name, isApero: true });
  const cocktail = buildCocktailDetail({
    id: 1,
    name: 'Sour',
    notes: 'Private note',
    ingredients: [
      buildCocktailIngredient({
        id: 1,
        sourceType: 'BOTTLE',
        ingredient: null,
        bottleId: bottle.id,
        bottle,
      }),
      buildCocktailIngredient({
        id: 2,
        sourceType: 'CATEGORY',
        ingredient: null,
        category: bottle.category,
        categoryId: bottle.categoryId,
        preferredBottles: [{ id: 1, cocktailIngredientId: 2, bottleId: bottle.id, bottle }],
      }),
    ],
  });
  return { bottle, cocktail, menu: recipeMenu(1, cocktail) };
}

async function startBottleRename(
  user: ReturnType<typeof userEvent.setup>,
  queryClient: ReturnType<typeof createQueryClient>,
) {
  const before = bottleRecipe('Diplomatico');
  const after = bottleRecipe('Havana');
  mockApiResponse('get', '/api/bottles', [before.bottle]);
  mockApiResponse('get', '/api/categories', [buildCategoryListItem({ id: 1 })]);
  const release = holdApiResponse('put', '/api/bottles/1', after.bottle);
  const put = captureRequest('put', '/api/bottles/1');
  const page = renderWithFeedback(<BottlesPage />, { queryClient });
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  const dialog = within(screen.getByRole('dialog'));
  const name = dialog.getByDisplayValue(before.bottle.name);
  await user.clear(name);
  await user.type(name, after.bottle.name);
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await put.body).toMatchObject({ name: after.bottle.name });
  page.unmount();
  mockApiResponse('get', '/api/bottles', [after.bottle]);
  return { before, after, release, put };
}

it.each(['fresh', 'pending'])(
  'finds only the new bottle name after leaving a pending PUT with %s recipe reads',
  async (state) => {
    const user = userEvent.setup();
    const queryClient = freshCache();
    const { before, after, release, put } = await startBottleRename(user, queryClient);
    const guest = buildPublicCocktail({ id: 1, name: before.cocktail.name });
    queryClient.setQueryData(qk.publicCocktail(1, 'guest'), guest);
    queryClient.setQueryData(qk.cocktail(2), { ...before.cocktail, id: 2 });
    queryClient.setQueryData(qk.units, [unit]);
    const inactive = captureRequest('get', '/api/cocktails/2');

    const targets = [
      { key: qk.cocktails, path: '/api/cocktails', from: [before.cocktail], to: [after.cocktail] },
      { key: qk.cocktail(1), path: '/api/cocktails/1', from: before.cocktail, to: after.cocktail },
      { key: qk.menu(1), path: '/api/menus/1', from: before.menu, to: after.menu },
    ];
    const open = () => {
      renderWithFeedback(<CocktailsPage />, { queryClient });
      renderHook(() => [useCocktail(1), useMenu(1)], { queryClient });
    };
    const first: (() => void)[] = [];
    const signals: AbortSignal[] = [];
    if (state === 'pending') {
      for (const { path, from } of targets) {
        first.push(holdApiResponse('get', path, from));
        server.use(
          http.get(path, ({ request }) => {
            signals.push(request.signal);
          }),
        );
      }
      open();
      await waitFor(() => expect(signals).toHaveLength(targets.length));
    } else {
      for (const { key, from } of targets) queryClient.setQueryData(key, from);
    }
    const initial = targets.map(
      ({ key }) => queryClient.getQueryCache().find({ queryKey: key })?.promise,
    );
    // Count the next visit or replacement reads of these three endpoints, excluding held GETs.
    const reads = targets.map(({ path, to }) => {
      mockApiResponse('get', path, to);
      return captureRequest('get', path);
    });
    release();
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    if (state === 'fresh') {
      expect(reads.map((read) => read.count())).toEqual([0, 0, 0]);
      open();
    }
    first.forEach((finish) => finish());
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect.soft(reads.map((read) => read.count())).toEqual([1, 1, 1]);
    for (const { key, to } of targets) {
      expect.soft(queryClient.getQueryData(key)).toEqual(to);
      expect
        .soft(queryClient.getQueryState(key)?.dataUpdateCount)
        .toBe(state === 'pending' ? 1 : 2);
    }
    const menu = queryClient.getQueryData<MenuDetail>(qk.menu(1));
    expect(menu?.cocktails[0]?.cocktail.ingredients[0]?.bottle?.name).toBe(after.bottle.name);
    expect.soft(queryClient.getQueryState(qk.cocktail(2))?.isInvalidated).toBe(true);
    expect(inactive.count()).toBe(0);
    expect(queryClient.getQueryState(qk.units)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryData(qk.publicCocktail(1, 'guest'))).toEqual(guest);
    checkUnrelated(queryClient);
    const search = screen.getByPlaceholderText('Search...');
    const heading = () => screen.queryByRole('heading', { name: 'Sour' });
    await user.type(search, before.bottle.name);
    expect.soft(heading()).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, after.bottle.name);
    expect.soft(heading()).toBeVisible();
    expect(put.count()).toBe(1);
    if (state === 'pending') {
      for (const promise of initial) await expect(promise).rejects.toBeInstanceOf(CancelledError);
      expect(signals.map((signal) => signal.aborted)).toEqual([true, true, true]);
    }
  },
);

it('replaces the visible bottle name in the aperitif menu once the pending PUT succeeds', async () => {
  const queryClient = freshCache();
  const { before, after, release, put } = await startBottleRename(userEvent.setup(), queryClient);
  const menu = buildMenu({
    id: 5,
    type: 'APEROS',
    slug: 'aperitifs',
    bottles: [buildMenuBottle({ id: 1, menuId: 5, bottle: before.bottle })],
  });
  const path = '/api/menus/5';
  mockApiResponse('get', path, menu);
  const initial = captureRequest('get', path);
  renderWithFeedback(
    <Routes location="/admin/menus/5/bottles">
      <Route path="/admin/menus/:id/bottles" element={<MenuBottleEditPage />} />
    </Routes>,
    { queryClient },
  );
  const card = (await screen.findByRole('heading', { name: 'Bottles' })).closest('section')!;
  const row = () => within(within(card).getByRole('listitem'));
  expect(row().getByText(before.bottle.name)).toBeVisible();
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(initial.count()).toBe(1);

  const finish = holdApiResponse('get', path, {
    ...menu,
    bottles: [buildMenuBottle({ id: 1, menuId: 5, bottle: after.bottle })],
  });
  const detail = captureRequest('get', path);
  const exclusions = captureRequest('get', '/api/menu-bottles/menu/5/exclusions');
  const summary = captureRequest('get', '/api/menus');
  await act(async () => {
    release();
    await detail.body;
  });
  expect(row().getByText(before.bottle.name)).toBeVisible();
  finish();
  await waitFor(() => expect(row().getByText(after.bottle.name)).toBeVisible());
  await waitFor(() => expect(queryClient.isFetching() + queryClient.isMutating()).toBe(0));
  expect(row().queryByText(before.bottle.name)).not.toBeInTheDocument();
  expect([detail.count(), exclusions.count(), summary.count()]).toEqual([1, 1, 0]);
  expect(put.count()).toBe(1);
});

it.each([200, 429])(
  'keeps recipe edits and the changed preference after GET %i following a bottle rename',
  async (status) => {
    const user = userEvent.setup();
    const queryClient = freshCache();
    const { before, after, release, put } = await startBottleRename(user, queryClient);
    queryClient.setQueryData(qk.cocktail(1), before.cocktail);
    const path = '/api/cocktails/1';
    mockApiResponse('get', path, status === 200 ? after.cocktail : { error: 'Busy' }, status);
    const reads = captureRequest('get', path);
    const writes = captureRequest('put', path);
    renderWithFeedback(<CocktailForm id={1} />, { queryClient });
    const preference = await screen.findByRole('checkbox', { name: before.bottle.name });
    expect(preference).toBeChecked();
    await user.click(preference);
    await user.type(screen.getByDisplayValue('Sour'), ' draft');
    expect(reads.count()).toBe(0);
    release();
    await screen.findByRole('checkbox', { name: after.bottle.name });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(reads.count()).toBe(1);
    expect(queryClient.getQueryState(qk.cocktail(1))?.status).toBe(
      status === 200 ? 'success' : 'error',
    );
    expect(screen.getByRole('checkbox', { name: after.bottle.name })).not.toBeChecked();
    expect(screen.getByDisplayValue('Sour draft')).toBeVisible();
    expect(writes.count()).toBe(0);
    expect(put.count()).toBe(1);
  },
);

describe('ordinary deletion of a preferred bottle', () => {
  const removed = buildBottle({ id: 7, name: 'Beefeater' });
  const kept = buildBottle({ id: 8, name: 'Tanqueray' });
  const extra = buildBottle({ id: 9, name: 'Juniper' });
  const stockPath = '/api/bottles';
  const notice = 'The deleted bottle was removed from your draft’s preferences. You can save now.';
  const frenchNotice =
    'La bouteille supprimée a été retirée des préférences du brouillon. Vous pouvez enregistrer.';
  const path = '/api/cocktails/1';
  const detail = qk.cocktail(1);

  function recipeWith(...bottles: Bottle[]) {
    return buildCocktailDetail({
      ...old,
      ingredients: [
        buildCocktailIngredient({
          id: 1,
          position: 0,
          sourceType: 'CATEGORY',
          ingredient: null,
          categoryId: removed.categoryId,
          category: removed.category,
          preferredBottles: bottles.map((bottle) => ({
            // Link 8 points to bottle 7 and link 7 to bottle 8.
            id: bottle.id === removed.id ? kept.id : removed.id,
            cocktailIngredientId: 1,
            bottleId: bottle.id,
            bottle,
          })),
        }),
      ],
    });
  }

  async function askToDelete(stock = [removed, kept]) {
    const user = userEvent.setup();
    const queryClient = freshCache();
    queryClient.setQueryData(qk.units, [buildUnitListItem({ id: 1, cocktails: [old] })]);
    const units = captureRequest('get', '/api/units');
    const usages = renderHook(useUnits, { queryClient });
    mockApiResponse('get', stockPath, stock);
    mockApiResponse('get', '/api/categories', [
      buildCategoryListItem({ id: 1, _count: { bottles: stock.length } }),
    ]);
    const page = renderWithFeedback(<BottlesPage />, { queryClient });
    const row = (await screen.findByText(removed.name)).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveAccessibleDescription('Delete the bottle “Beefeater”?');
    const confirm = () => user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    return { user, queryClient, units, usages, page, confirm, dialog };
  }

  // The default DELETE returns success with empty impact, even for a preferred bottle.
  function afterDeletion() {
    const deleted = captureRequest('delete', '/api/bottles/:id');
    mockApiResponse('get', '/api/bottles', [kept]);
    mockApiResponse('get', '/api/categories', [
      buildCategoryListItem({ id: 1, _count: { bottles: 1 } }),
    ]);
    const stock = captureRequest('get', '/api/bottles');
    return async () => {
      expect(deleted.count()).toBe(1);
      expect(await deleted.url).toMatchObject({ pathname: '/api/bottles/7', search: '' });
      expect(stock.count()).toBe(1);
    };
  }

  function holdRead(url = path, data: CocktailDetail | Bottle[] = recipeWith(removed, kept)) {
    const release = holdApiResponse('get', url, data);
    const signals: AbortSignal[] = [];
    server.use(
      http.get(url, ({ request }) => {
        signals.push(request.signal);
      }),
    );
    return { release, signals };
  }

  async function openRefreshingEditor(queryClient: ReturnType<typeof createQueryClient>) {
    const { release, signals } = holdRead();
    const editor = render(<CocktailForm id={1} />, { queryClient });
    const refreshError = queryClient
      .refetchQueries({ queryKey: detail }, { throwOnError: true })
      .catch((error: unknown) => error);
    await waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]?.aborted).toBe(false);
    const original = queryClient.getQueryCache().find({ queryKey: detail })!.promise;
    expect(queryClient.getQueryState(detail)).toMatchObject({
      data: recipeWith(removed, kept),
      fetchStatus: 'fetching',
    });

    return {
      editor,
      async finish() {
        // The silent cancellation lets the refetch caller follow the replacement.
        // The original query promise and the HTTP signal record separate events.
        await expect(original).rejects.toBeInstanceOf(CancelledError);
        expect(signals[0]?.aborted).toBe(true);
        const error = queryClient.getQueryState(detail)?.error;
        expect(error).toMatchObject({ status: 429 });
        expect(await refreshError).toBe(error);
        expect(queryClient.getQueryData(detail)).toEqual(recipeWith(kept));
        release();
      },
    };
  }

  it.each([
    { scenario: 'the sole preference', remaining: [], status: 200 },
    { scenario: 'one of two preferences', remaining: [kept], status: 200 },
    { scenario: 'one of two preferences', remaining: [kept], status: 429 },
    {
      scenario: 'one of two preferences during a refresh',
      remaining: [kept],
      status: 429,
      refreshing: true,
    },
  ])(
    'renames a recipe immediately after deleting $scenario (detail GET $status)',
    async ({ remaining, status, refreshing }) => {
      const { user, queryClient, units, usages, page, confirm } = await askToDelete();
      const before = recipeWith(removed, ...remaining);
      const after = recipeWith(...remaining);
      queryClient.setQueryData(detail, before);
      queryClient.setQueryData(qk.cocktails, [withoutFields(before, 'menus')]);
      const active = refreshing ? await openRefreshingEditor(queryClient) : undefined;
      mockApiResponse('get', '/api/cocktails', [withoutFields(after, 'menus')]);
      mockApiResponse('get', path, status === 200 ? after : { error: 'Busy' }, status);
      const list = captureRequest('get', '/api/cocktails');
      const reads = captureRequest('get', path);
      const recipes = renderHook(useCocktails, { queryClient });
      const checkDeletion = afterDeletion();
      expect(list.count()).toBe(0);
      await confirm();
      await screen.findByText('Bottle deleted');
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(reads.count()).toBe(active ? 1 : 0);
      expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: [kept] });
      await active?.finish();
      page.unmount();

      const editor = active?.editor ?? renderWithFeedback(<CocktailForm id={1} />, { queryClient });
      const name = await screen.findByDisplayValue(old.name);
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(screen.queryByRole('checkbox', { name: removed.name })).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: kept.name })).toHaveProperty(
        'checked',
        remaining.length > 0,
      );
      expect.soft([list.count(), reads.count()]).toEqual([1, 1]);
      expect
        .soft(queryClient.getQueryState(detail)?.status)
        .toBe(status === 200 ? 'success' : 'error');
      expect.soft(queryClient.getQueryData(qk.cocktails)).toEqual([withoutFields(after, 'menus')]);
      expect.soft(queryClient.getQueryData(detail)).toEqual(after);
      await user.clear(name);
      await user.type(name, renamed.name);
      // A successful recipe PUT itself refreshes usages. Measure only the bottle deletion.
      const finish = holdApiResponse('put', path, { ...withoutFields(after, 'menus'), ...renamed });
      const put = captureRequest('put', path);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect.soft(await put.body).toMatchObject({
        name: renamed.name,
        ingredients: [
          {
            sourceType: 'CATEGORY',
            categoryId: 1,
            unitId: 1,
            quantity: 2,
            preferredBottleIds: remaining.map((bottle) => bottle.id),
          },
        ],
      });
      expect(put.count()).toBe(1);
      if (active) expect(queryClient.getQueryData(detail)).toEqual(after);
      expect(units.count()).toBe(0);
      expect(queryClient.getQueryState(qk.units)?.isInvalidated).toBe(false);
      checkUnrelated(queryClient);
      await checkDeletion();
      editor.unmount();
      recipes.unmount();
      usages.unmount();
      finish();
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      expect(put.count()).toBe(1);
    },
  );

  it('supersedes a first detail GET started before the deletion', async () => {
    const { queryClient, units, confirm } = await askToDelete();
    const { release, signals } = holdRead();
    const { result } = renderHook(() => useCocktail(1), { queryClient });
    await waitFor(() => expect(signals).toHaveLength(1));
    const first = queryClient.getQueryCache().find({ queryKey: detail })!.promise;
    const after = recipeWith(kept);
    mockApiResponse('get', path, after);
    const reads = captureRequest('get', path);
    const checkDeletion = afterDeletion();
    await confirm();
    await screen.findByText('Bottle deleted');
    release();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect.soft(result.current.data).toEqual(after);
    expect.soft(reads.count()).toBe(1);
    expect.soft(signals[0]?.aborted).toBe(true);
    expect(queryClient.getQueryState(detail)?.dataUpdateCount).toBe(1);
    expect(units.count()).toBe(0);
    await checkDeletion();
    await expect(first).rejects.toBeInstanceOf(CancelledError);
  });

  it('keeps draft edits and a changed preference across the detail refresh', async () => {
    const { user, queryClient, units, page, confirm } = await askToDelete();
    queryClient.setQueryData(detail, recipeWith(removed, kept));
    const unrelated = buildCocktailDetail({ id: 2 });
    queryClient.setQueryData(qk.cocktail(2), unrelated);
    const inactive = captureRequest('get', '/api/cocktails/2');
    const checkDeletion = afterDeletion();
    await confirm();
    await screen.findByText('Bottle deleted');
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    page.unmount();
    const after = {
      ...recipeWith(kept),
      notes: 'Updated notes',
      recipeVersion: 'changed-elsewhere',
    };
    const release = holdApiResponse('get', path, after);
    const reads = captureRequest('get', path);
    const writes = captureRequest('put', path);
    renderWithFeedback(<CocktailForm id={1} />, { queryClient });
    await user.type(await screen.findByDisplayValue(old.name), ' draft');
    const preference = screen.getByRole('checkbox', { name: kept.name });
    expect(preference).toBeChecked();
    await user.click(preference);
    release();
    await screen.findByText(after.notes);
    await resumeDraft(user);
    expect(screen.getByDisplayValue(after.notes)).toBeVisible();
    expect(reads.count()).toBe(1);
    expect(screen.getByDisplayValue('Original draft')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: kept.name })).not.toBeChecked();
    expect(queryClient.getQueryData(detail)).toEqual(after);
    expect(inactive.count()).toBe(0);
    expect(queryClient.getQueryState(qk.cocktail(2))?.dataUpdateCount).toBe(1);
    expect(writes.count()).toBe(0);
    expect(units.count()).toBe(0);
    await checkDeletion();
  });

  type Deletion = Awaited<ReturnType<typeof askToDelete>>;

  function categoryLine(preferredBottleIds: number[], quantity = 2) {
    return { sourceType: 'CATEGORY', categoryId: 1, unitId: 1, quantity, preferredBottleIds };
  }

  function watchEditor({ queryClient, user, units }: Deletion) {
    // Observe the form itself, including ids with no visible checkbox.
    const watch = vi.spyOn(forms, 'useWatch');
    onTestFinished(() => watch.mockRestore());
    const draft = () =>
      watch.mock.results
        .map(({ value }) => value)
        .reverse()
        .find(
          (value): value is CocktailFormValues =>
            !!value && typeof value === 'object' && 'ingredients' in value,
        )!;
    const finish = holdApiResponse('put', path, withoutFields(recipeWith(kept), 'menus'));
    const put = captureRequest('put', path);
    const editor = renderWithFeedback(<CocktailForm id={1} />, { queryClient });
    const box = (bottle: Bottle) => screen.queryByRole('checkbox', { name: bottle.name });
    return {
      box,
      draft,
      async rename() {
        const name = await screen.findByDisplayValue(old.name);
        await user.clear(name);
        await user.type(name, renamed.name);
      },
      async save(
        ingredients: ReturnType<typeof categoryLine>[],
        description = '',
        language = 'en',
      ) {
        expect.soft(draft()).toMatchObject({ name: renamed.name, description, ingredients });
        expect(put.count()).toBe(0);
        await user.click(
          screen.getByRole('button', { name: language === 'fr' ? 'Enregistrer' : 'Save' }),
        );
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        await waitFor(() => expect(put.count()).toBe(1));
        expect.soft(await put.body).toMatchObject({
          name: renamed.name,
          description: description || null,
          ingredients,
        });
        expect(units.count()).toBe(0);
        checkUnrelated(queryClient);
        editor.unmount();
        finish();
        await waitFor(() => expect(queryClient.isMutating()).toBe(0));
        expect(put.count()).toBe(1);
      },
    };
  }

  async function reopenWithOldStock(stock: string) {
    const deletion = await askToDelete();
    const { queryClient, confirm, page } = deletion;
    queryClient.setQueryData(detail, recipeWith(removed, kept));
    const before = queryClient.getQueryData(qk.bottles);
    const deleted = captureRequest('delete', '/api/bottles/:id');
    const pending = stock === '429' ? undefined : holdRead(stockPath, [kept]);
    if (!pending) mockApiError('get', stockPath, 429, 'Busy');
    const reads = captureRequest('get', stockPath);
    mockApiResponse('get', path, recipeWith(kept));
    const details = captureRequest('get', path);
    await confirm();
    await screen.findByText('Bottle deleted');
    expect(await deleted.url).toMatchObject({ pathname: '/api/bottles/7', search: '' });
    expect(deleted.count()).toBe(1);
    await waitFor(() => expect(reads.count()).toBe(1));
    if (!pending)
      await waitFor(() =>
        expect(queryClient.getQueryState(qk.bottles)?.error).toMatchObject({ status: 429 }),
      );
    const first = queryClient.getQueryCache().find({ queryKey: qk.bottles })!.promise;
    page.unmount();
    if (pending) {
      await expect(first).rejects.toBeInstanceOf(CancelledError);
      expect(pending.signals[0]?.aborted).toBe(true);
    }
    const editor = watchEditor(deletion);
    await screen.findByDisplayValue(old.name);
    await waitFor(() => expect(reads.count()).toBe(2));
    await waitFor(() => expect(queryClient.isFetching()).toBe(pending ? 1 : 0));
    if (!pending)
      expect(queryClient.getQueryState(qk.bottles)?.error).toMatchObject({ status: 429 });
    expect(queryClient.getQueryData(qk.bottles)).toBe(before);
    expect(details.count()).toBe(1);
    expect(queryClient.getQueryData(detail)).toEqual(recipeWith(kept));
    return { ...deletion, ...editor, pending };
  }

  it.each(
    ['pending', 'fresh before save', '429'].flatMap((stock) =>
      [false, true].map((attempt) => ({ stock, attempt })),
    ),
  )('protects preferences on old stock ($stock, attempt $attempt)', async ({ stock, attempt }) => {
    const { user, queryClient, pending, box, draft, rename, save } =
      await reopenWithOldStock(stock);
    const stale = box(removed);
    expect(box(kept)).toBeChecked();
    if (
      attempt &&
      stale instanceof HTMLInputElement &&
      !stale.checked &&
      !stale.disabled &&
      !stale.hidden
    ) {
      expect(stale).toBeVisible();
      await user.click(stale);
    }
    expect.soft(stale).toBeNull();
    expect.soft(draft().ingredients[0]?.preferredBottleIds).toEqual([8]);
    if (stock === 'fresh before save') {
      pending!.release();
      await waitFor(() =>
        expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: [kept] }),
      );
      await waitFor(() => expect(box(removed)).toBeNull());
    }
    await rename();
    expect(box(kept)).toBeChecked();
    expect(queryClient.getQueryData(detail)).toEqual(recipeWith(kept));
    expect(screen.queryByText(notice)).toBeNull();
    await save([categoryLine([8])]);
    pending?.release();
  });

  async function startDeletion(status: number) {
    const deletion = await askToDelete([removed, kept, extra]);
    const { queryClient, confirm, page } = deletion;
    const release = holdApiResponse(
      'delete',
      '/api/bottles/7',
      status === 200
        ? { deleted: true, message: 'Deleted', impact: { bottles: [], cocktails: [], menus: [] } }
        : { error: 'Conflict' },
      status,
    );
    const deleted = captureRequest('delete', '/api/bottles/:id');
    await confirm();
    expect(await deleted.url).toMatchObject({ pathname: '/api/bottles/7', search: '' });
    page.unmount();
    const before = recipeWith(removed, kept);
    mockApiResponse('get', path, before);
    const initial = captureRequest('get', path);
    const editor = watchEditor(deletion);
    await screen.findByDisplayValue(old.name);
    expect(initial.count()).toBe(1);
    expect(queryClient.getQueryData(detail)).toEqual(before);
    expect(editor.box(removed)).toBeChecked();
    expect(editor.box(kept)).toBeChecked();
    expect(editor.box(extra)).not.toBeChecked();
    return { ...deletion, ...editor, release, deleted };
  }

  it.each([
    { status: 200, add: false, ids: [8], language: 'en' },
    { status: 200, add: true, ids: [8, 9], language: 'fr' },
    { status: 409, add: false, ids: [7, 8], language: 'en' },
    { status: 409, add: true, ids: [7, 8, 9], language: 'en' },
  ])('keeps edits before DELETE $status (add $add)', async ({ status, add, ids, language }) => {
    const { user, queryClient, release, deleted, box, draft, rename, save } =
      await startDeletion(status);
    await rename();
    if (add) await user.click(box(extra)!);
    expect(draft().ingredients[0]?.preferredBottleIds).toEqual(add ? [7, 8, 9] : [7, 8]);
    expect(screen.queryByText(notice)).toBeNull();
    await act(() => i18n.changeLanguage(language));
    mockApiResponse('get', stockPath, [kept, extra]);
    mockApiResponse('get', path, recipeWith(kept));
    const stock = captureRequest('get', stockPath);
    const reads = captureRequest('get', path);
    release();
    const success = status === 200;
    if (success) await waitFor(() => expect(box(removed)).toBeNull());
    else {
      await screen.findByText('Conflict');
      expect(box(removed)).toBeChecked();
    }
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect([stock.count(), reads.count()]).toEqual(success ? [1, 1] : [0, 0]);
    expect(deleted.count()).toBe(1);
    expect(queryClient.getQueryData(detail)).toEqual(
      success ? recipeWith(kept) : recipeWith(removed, kept),
    );
    expect(box(kept)).toBeChecked();
    expect(box(extra)).toHaveProperty('checked', add);
    const message = screen.queryByText(language === 'fr' ? frenchNotice : notice);
    if (success) {
      expect.soft(message?.closest('[role="status"]') ?? null).toBeVisible();
      if (add) expect.soft(box(extra)).toHaveFocus();
    } else expect(message).toBeNull();
    await save([categoryLine(ids)], '', language);
  });

  it.each([true, false])(
    'checks the live field and stock on a late checkbox event (tick deleted: %s)',
    async (tickDeleted) => {
      const deletion = await askToDelete([removed, kept, extra]);
      const { queryClient, page, user } = deletion;
      page.unmount();
      queryClient.setQueryData(detail, recipeWith(removed, kept));
      const { rename, save, box } = watchEditor(deletion);
      await rename();
      if (tickDeleted) await user.click(box(removed)!);
      const target = box(tickDeleted ? removed : extra)!;
      // Click before React replaces the old controls and their event handlers.
      act(() => {
        bottleDeletions(queryClient).confirm(7);
        fireEvent.click(target);
      });
      expect(box(removed)).toBeNull();
      await save([categoryLine(tickDeleted ? [8] : [8, 9])]);
    },
  );

  it('moves focus to the unit when both choices disappear before the next render', async () => {
    const deletion = await askToDelete();
    const { queryClient, page } = deletion;
    page.unmount();
    queryClient.setQueryData(detail, recipeWith(removed, kept));
    const { rename, save, box } = watchEditor(deletion);
    await rename();
    box(removed)!.focus();
    const deletions = bottleDeletions(queryClient);
    act(() => {
      deletions.confirm(7);
      deletions.confirm(8);
    });
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveFocus();
    expect(screen.getAllByText(notice)).toHaveLength(1);
    await save([categoryLine([])]);
  });

  it('applies confirmations during validation without replaying the PUT', async () => {
    const { queryClient, page, user } = await askToDelete([removed, kept, extra]);
    page.unmount();
    queryClient.setQueryData(detail, recipeWith(removed, kept));
    const editor = render(<CocktailForm id={1} />, { queryClient });
    await user.click(await screen.findByRole('checkbox', { name: extra.name }));
    const finish = holdApiResponse('put', path, withoutFields(recipeWith(kept), 'menus'));
    const put = captureRequest('put', path);
    const deletions = bottleDeletions(queryClient);
    const save = screen.getByRole('button', { name: 'Save' });
    // Deliver the signal synchronously between validation and its async continuation.
    await act(async () => {
      fireEvent.submit(save.closest('form')!);
      deletions.confirm(7);
      await put.body;
    });
    expect(await put.body).toMatchObject({ ingredients: [categoryLine([8, 9])] });
    act(() => deletions.confirm(8));
    expect(screen.queryByRole('checkbox', { name: kept.name })).toBeNull();
    expect(screen.getByRole('checkbox', { name: extra.name })).toHaveFocus();
    editor.unmount();
    finish();
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(put.count()).toBe(1);
  });

  it('only announces an actual removal and allows a new choice after a fresh stock read', async () => {
    const { user, queryClient, release, box, rename, save } = await startDeletion(200);
    await rename();
    await user.click(box(removed)!);
    await user.click(box(extra)!);
    const description = screen.getByRole('textbox', { name: 'Description' });
    await user.type(description, 'Keep chilled');
    mockApiError('get', stockPath, 429, 'Busy');
    mockApiError('get', path, 429, 'Busy');
    release();
    await waitFor(() => expect(queryClient.getQueryState(detail)?.status).toBe('error'));
    await waitFor(() => expect(queryClient.getQueryState(qk.bottles)?.status).toBe('error'));
    expect(box(removed)).toBeNull();
    expect(description).toHaveFocus();
    expect(screen.queryByText(notice)).toBeNull();
    mockApiResponse('get', stockPath, [removed, kept, extra]);
    await act(async () => {
      await refreshBottleStock(queryClient);
    });
    expect(box(removed)).not.toBeChecked();
    await user.click(box(removed)!);
    await save([categoryLine([8, 9, 7])], 'Keep chilled');
  });

  it('removes only the confirmed id from each current line, including a legacy line', async () => {
    const deletion = await askToDelete([removed, kept, extra]);
    const { queryClient, user, page } = deletion;
    page.unmount();
    const original = recipeWith(removed, kept);
    const line = original.ingredients[0]!;
    const legacy = { ...line, id: 2, position: 1, quantity: 0 };
    const third = { ...line, id: 3, position: 2, preferredBottles: [], quantity: 5 };
    queryClient.setQueryData(detail, { ...original, ingredients: [line, legacy, third] });
    mockApiError('get', path, 429, 'Busy');
    const { result } = renderHook(useDeleteBottle, { queryClient });
    const { rename, save } = watchEditor(deletion);
    await rename();
    await user.type(screen.getByRole('textbox', { name: 'Description' }), 'With lime');
    const quantity = screen.getAllByRole('spinbutton', { name: 'Qty' })[0]!;
    await user.clear(quantity);
    await user.type(quantity, '3');
    await user.click(screen.getAllByRole('checkbox', { name: extra.name })[0]!);
    await user.click(screen.getAllByRole('checkbox', { name: removed.name })[2]!);
    await user.click(screen.getAllByRole('checkbox', { name: kept.name })[2]!);
    const first = screen.getAllByRole('checkbox', { name: removed.name })[0]!;
    first.focus();
    expect(screen.queryByText(notice)).toBeNull();
    await act(async () => {
      await result.current(7, {});
    });
    await waitFor(() => expect(queryClient.getQueryState(detail)?.status).toBe('error'));
    expect(screen.getAllByText(notice)).toHaveLength(1);
    expect(screen.getAllByRole('checkbox', { name: kept.name })[0]).toHaveFocus();
    expect(screen.queryByRole('checkbox', { name: removed.name })).toBeNull();
    await save([categoryLine([8, 9], 3), categoryLine([8], 0), categoryLine([8], 5)], 'With lime');
  });

  it.each(['incomplete', 'refused', 'moved and empty'])(
    'keeps preferences after cancellation and %s stock',
    async (state) => {
      const deletion = await askToDelete();
      const { user, queryClient, dialog, page } = deletion;
      const deleted = captureRequest('delete', '/api/bottles/7');
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      page.unmount();
      queryClient.setQueryData(detail, recipeWith(removed, kept));
      const { rename, save } = watchEditor(deletion);
      await rename();
      await user.type(screen.getByRole('textbox', { name: 'Description' }), 'Ice');
      expect(queryClient.getQueryState(qk.bottles)).toMatchObject({
        data: { bottles: [removed, kept] },
        error: null,
      });
      if (state === 'refused') mockApiError('get', stockPath, 429, 'Busy');
      else
        mockApiResponse(
          'get',
          stockPath,
          state === 'incomplete'
            ? [kept]
            : [
                {
                  ...removed,
                  categoryId: 2,
                  category: { ...removed.category, id: 2, name: 'Rum' },
                },
                { ...kept, remainingPercent: 0 },
              ],
        );
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: qk.bottles });
      });
      if (state === 'incomplete') {
        expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: [kept] });
      } else if (state === 'refused') {
        expect(queryClient.getQueryState(qk.bottles)?.error).toMatchObject({ status: 429 });
      } else {
        expect(
          await screen.findByRole('checkbox', { name: 'Beefeater (now in Rum)' }),
        ).toBeChecked();
        expect(screen.getByRole('checkbox', { name: kept.name })).toBeChecked();
      }
      expect(deleted.count()).toBe(0);
      expect(screen.queryByText(notice)).toBeNull();
      await save([categoryLine([7, 8])], 'Ice');
    },
  );

  it.each(['cancel', 'refusal'])('keeps the original preference on %s', async (action) => {
    const { user, queryClient, units, confirm, dialog } = await askToDelete();
    const before = recipeWith(removed);
    queryClient.setQueryData(detail, before);
    queryClient.setQueryData(qk.cocktails, [withoutFields(before, 'menus')]);
    mockApiError('delete', '/api/bottles/7', 409, 'Conflict');
    const deleted = captureRequest('delete', '/api/bottles/:id');
    if (action === 'cancel')
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    else {
      await confirm();
      await screen.findByText('Conflict');
      expect((await deleted.url).search).toBe('');
    }
    expect(deleted.count()).toBe(action === 'cancel' ? 0 : 1);
    expect(queryClient.getQueryData(detail)).toEqual(before);
    expect(queryClient.getQueryState(detail)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(qk.cocktails)?.isInvalidated).toBe(false);
    expect(units.count()).toBe(0);
    checkUnrelated(queryClient);
  });
});

const catalogs = [
  {
    path: '/api/categories',
    Page: CategoriesPage,
    item: buildCategoryListItem(old),
    add: 'Add Category',
    field: 'category',
  },
  {
    path: '/api/ingredients',
    Page: IngredientsPage,
    item: buildIngredientListItem(old),
    add: 'Add Ingredient',
    field: 'ingredient',
  },
  {
    path: '/api/units',
    Page: UnitsPage,
    item: buildUnitListItem(old),
    field: 'unit',
    add: 'Add Unit',
  },
] as const;

it.each(catalogs)(
  'does not reread recipes for a new or unused $field',
  async ({ path, Page, item, add, field }) => {
    const user = userEvent.setup();
    const client = freshCache();
    client.setQueryData(qk.cocktails, []);
    client.setQueryData(qk.menu(1), buildMenu({ id: 1 }));
    mockApiResponse('get', path, []);
    renderWithFeedback(<Page />, { queryClient: client });
    await screen.findByText('No results');
    await user.click(screen.getByRole('button', { name: add }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/^Name/), item.name);
    if (field === 'unit') await user.type(dialog.getByLabelText(/^Abbreviation/), 'pc');
    mockApiResponse('get', path, [item]);
    const created = captureRequest('get', path);
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await screen.findByText(item.name);
    expect(created.count()).toBe(1);
    mockApiResponse('get', path, []);
    const removed = captureRequest('get', path);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    await screen.findByText('No results');
    expect(removed.count()).toBe(1);
    expect(client.getQueryState(qk.cocktails)?.isInvalidated).toBe(false);
    expect(client.getQueryState(qk.menu(1))?.isInvalidated).toBe(false);
    checkUnrelated(client);
  },
);

it.each(catalogs)(
  'reads renamed $field in both recipe queries and menu details on the next visit',
  async ({ path, Page, item, field }) => {
    const user = userEvent.setup();
    const client = freshCache();
    const before = recipe();
    const updated = recipe(field);
    const menu = recipeMenu(2, before);
    client.setQueryData(qk.cocktails, [before]);
    client.setQueryData(qk.cocktail(1), before);
    client.setQueryData(qk.menu(2), menu);
    client.setQueryData(qk.menus, []);
    client.setQueryData(qk.menuExclusions(3), []);
    client.setQueryData(qk.availability, {});
    mockApiResponse('get', path, [item]);
    mockApiResponse('get', '/api/cocktails', [updated]);
    mockApiResponse('get', '/api/cocktails/1', updated);
    mockApiResponse('get', '/api/menus/2', recipeMenu(2, updated));
    const reads = [
      '/api/cocktails',
      '/api/cocktails/1',
      '/api/menus/2',
      '/api/availability/cocktails',
    ].map((url) => captureRequest('get', url));
    const page = renderWithFeedback(<Page />, { queryClient: client });
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog'));
    const name = dialog.getByDisplayValue(old.name);
    await user.clear(name);
    await user.type(name, renamed.name);
    const put = captureRequest('put', path + '/1');
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await put.body).toMatchObject({ name: renamed.name });
    page.unmount();
    const { result } = renderHook(
      () => ({
        list: useCocktails().data,
        detail: useCocktail(1).data,
        menu: useMenu(2).data,
        availability: useCocktailsAvailability(),
      }),
      { queryClient: client },
    );
    await waitFor(() => expect(reads.map((read) => read.count())).toEqual([1, 1, 1, 1]));
    await waitFor(() => {
      const { list, detail, menu } = result.current;
      for (const recipe of [list?.[0], detail, menu?.cocktails[0]?.cocktail]) {
        expect(recipe?.ingredients[field === 'category' ? 1 : 0]?.[field]?.name).toBe(renamed.name);
      }
    });
    expect(put.count()).toBe(1);
    expect(client.getQueryState(qk.menus)?.isInvalidated).toBe(false);
    expect(client.getQueryState(qk.menuExclusions(3))?.isInvalidated).toBe(field === 'category');
    checkUnrelated(client);
  },
);

it.each([100, null, undefined])(
  'reads shortages only when a unit conversion changes (submitted factor: %s)',
  async (factor) => {
    const changed = factor !== undefined;
    const queryClient = freshCache();
    const user = userEvent.setup();
    queryClient.setQueryData(qk.units, [{ ...unit, conversionFactorToMl: 1 }]);
    const shortage = buildShortage({ cocktails: [{ ...old, isAvailable: true }] });
    queryClient.setQueryData(qk.shortages, [shortage]);
    mockApiResponse('get', '/api/shortages', [
      { ...shortage, cocktails: [{ ...old, isAvailable: false }] },
    ]);
    const paths = [
      '/api/shortages',
      '/api/units',
      '/api/availability/cocktails',
      '/api/cocktails',
      '/api/menus',
    ];
    const reads = paths.map((path) => captureRequest('get', path));
    const write = captureRequest('put', '/api/units/1');
    const { result } = renderHook(() => useShortages().data?.[0]?.cocktails[0]?.isAvailable, {
      queryClient,
    });
    renderWithFeedback(<UnitsPage />, { queryClient });
    expect(result.current).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const field = changed
      ? screen.getByLabelText('Conversion factor (ml)')
      : screen.getByDisplayValue(unit.name);
    await user.clear(field);
    if (factor !== null) await user.type(field, changed ? String(factor) : 'Drop');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    if (changed) expect(await write.body).toMatchObject({ conversionFactorToMl: factor });
    else expect(await write.body).not.toHaveProperty('conversionFactorToMl');
    await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
    expect(reads.map((read) => read.count())).toEqual([Number(changed), 1, 0, 0, 0]);
    expect(result.current).toBe(!changed);
    expect(write.count()).toBe(1);
    checkUnrelated(queryClient);
  },
);

it.each([200, 429])(
  'does not undo a saved conversion when reopening a stale unit after GET %i',
  async (status) => {
    const queryClient = freshCache();
    const user = userEvent.setup();
    let stored = { ...unit, conversionFactorToMl: 1 };
    const writes: unknown[] = [];
    queryClient.setQueryData(qk.units, [stored]);
    const shortage = () =>
      buildShortage({ cocktails: [{ ...old, isAvailable: stored.conversionFactorToMl === 1 }] });
    queryClient.setQueryData(qk.shortages, [shortage()]);
    server.use(
      http.put('/api/units/1', async ({ request }) => {
        const body = (await request.json()) as Partial<typeof stored>;
        writes.push(body);
        stored = { ...stored, ...body };
        return HttpResponse.json(stored);
      }),
      http.get('/api/shortages', () => HttpResponse.json([shortage()])),
    );
    const reads = captureRequest('get', '/api/shortages');
    const finish = holdApiResponse(
      'get',
      '/api/units',
      status === 200 ? [{ ...stored, conversionFactorToMl: 100 }] : { error: 'Busy' },
      status,
    );
    const { result } = renderHook(() => useShortages().data?.[0]?.cocktails[0]?.isAvailable, {
      queryClient,
    });
    renderWithFeedback(<UnitsPage />, { queryClient });
    const edit = () => user.click(screen.getByRole('button', { name: 'Edit' }));
    const save = () => user.click(screen.getByRole('button', { name: 'Save' }));
    await edit();
    const factor = screen.getByLabelText('Conversion factor (ml)');
    await user.clear(factor);
    await user.type(factor, '100');
    await save();
    await waitFor(() => expect(result.current).toBe(false));
    if (status === 429) {
      finish();
      await screen.findByRole('button', { name: 'Retry' });
    }
    await edit();
    finish();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    mockApiResponse('get', '/api/units', [{ ...stored, name: 'Drop' }]);
    const name = screen.getByDisplayValue(unit.name);
    await user.clear(name);
    await user.type(name, 'Drop');
    await save();
    await screen.findByText('Drop');
    expect.soft(result.current).toBe(shortage().cocktails[0]?.isAvailable);
    expect.soft(stored.conversionFactorToMl).toBe(100);
    expect(writes).toHaveLength(2);
    expect(writes[1]).not.toHaveProperty('conversionFactorToMl');
    expect(reads.count()).toBe(1);
  },
);

it.each(['unit', 'bottle'])(
  'leaves the read of a menu being edited to the queue and refreshes the other menu after a %s rename',
  async (source) => {
    const client = freshCache();
    const bottle =
      source === 'bottle' ? await startBottleRename(userEvent.setup(), client) : undefined;
    const before = bottle?.before.cocktail ?? recipe();
    const after = bottle?.after.cocktail ?? recipe('unit');
    const menu = recipeMenu(2, before);
    client.setQueryData(qk.menu(2), menu);
    client.setQueryData(qk.menu(3), recipeMenu(3, before));
    const saved = { ...menu, description: 'Summer list' };
    const release = holdApiResponse('put', '/api/menus/2', saved);
    const write = captureRequest('put', '/api/menus/2');
    const updated = { ...recipeMenu(2, after), description: saved.description };
    mockApiResponse('get', '/api/menus/2', updated);
    const read = captureRequest('get', '/api/menus/2');
    const updatedOther = recipeMenu(3, after);
    mockApiResponse('get', '/api/menus/3', updatedOther);
    const other = captureRequest('get', '/api/menus/3');
    const { result } = renderHook(
      () => ({
        editing: useMenu(2),
        other: useMenu(3),
        edit: useMenuMutation<void>({
          menuId: 2,
          mutationFn: () => menus.update(2, { description: saved.description }),
          applyOptimistic: (state) => updateMenu(state, () => saved),
        }),
        rename: useCatalogUpdate(units.update, qk.units),
      }),
      { queryClient: client },
    );
    act(() => result.current.edit.mutate());
    await write.body;
    if (bottle) bottle.release();
    else
      await act(async () => {
        await result.current.rename(1, { name: renamed.name });
      });
    await waitFor(() => expect(result.current.other.data).toEqual(updatedOther));
    expect(read.count()).toBe(0);
    expect(result.current.editing.data).toEqual(saved);
    release();
    await waitFor(() => expect(result.current.editing.data).toEqual(updated));
    if (bottle) expect(bottle.put.count()).toBe(1);
    expect(write.count()).toBe(1);
    expect(read.count()).toBe(1);
    expect(other.count()).toBe(1);
  },
);

it.each(catalogs.filter(({ field }) => field !== 'unit'))(
  'refreshes unit usage only after confirming forced deletion from $path',
  async ({ path, Page, item }) => {
    const user = userEvent.setup();
    const client = freshCache();
    client.setQueryData(qk.units, [{ ...unit, cocktails: [old] }]);
    mockApiResponse('get', path, [item]);
    const requests = mockItemInUse(path + '/1', {
      cocktails: [{ ...old, removedLines: 1 }],
      menus: [],
      bottles: [],
    });
    renderWithFeedback(<Page />, { queryClient: client });
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    const forced = within(
      await screen.findByRole('alertdialog', { name: 'Delete “Original” anyway?' }),
    );
    expect(client.getQueryState(qk.units)?.isInvalidated).toBe(false);
    await user.click(forced.getByRole('checkbox'));
    await user.click(forced.getByRole('button', { name: 'Delete anyway' }));
    await waitFor(() => expect(client.getQueryState(qk.units)?.isInvalidated).toBe(true));
    expect(requests.map((url) => url.search)).toEqual(['', '?force=true']);
    checkUnrelated(client);
  },
);
