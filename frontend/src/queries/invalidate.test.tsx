import { afterEach, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../test/msw/server';
import userEvent from '@testing-library/user-event';
import { updateMenu, useMenuMutation } from '../components/admin/menus/useMenuMutation';
import { menus, units } from '../services/api';
import CategoriesPage from '../pages/admin/CategoriesPage';
import IngredientsPage from '../pages/admin/IngredientsPage';
import UnitsPage from '../pages/admin/UnitsPage';
import {
  buildCategoryListItem,
  buildCocktailDetail,
  buildCocktailIngredient,
  buildIngredientListItem,
  buildMenu,
  buildMenuCocktail,
  buildShortage,
  buildUnitListItem,
} from '../test/factories';
import { clearToasts, renderWithFeedback } from '../test/feedback';
import { captureRequest, holdApiResponse, mockApiResponse, mockItemInUse } from '../test/msw/utils';
import { act, renderHook, screen, waitFor, within } from '../test/test-utils';
import {
  useCocktail,
  useCocktails,
  useCreateCocktail,
  useDeleteCocktail,
  useUpdateCocktail,
} from './cocktails';
import { useCocktailsAvailability } from './availability';
import { useCatalogUpdate } from './invalidate';
import { qk } from './keys';
import { useMenu } from './menus';
import { useShortages } from './shortages';
import { createQueryClient } from './queryClient';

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
    const menu = buildMenu({ id: 2, cocktails: [buildMenuCocktail({ cocktail: before })] });
    client.setQueryData(qk.cocktails, [before]);
    client.setQueryData(qk.cocktail(1), before);
    client.setQueryData(qk.menu(2), menu);
    client.setQueryData(qk.menus, []);
    client.setQueryData(qk.menuExclusions(3), []);
    client.setQueryData(qk.availability, {});
    mockApiResponse('get', path, [item]);
    mockApiResponse('get', '/api/cocktails', [updated]);
    mockApiResponse('get', '/api/cocktails/1', updated);
    mockApiResponse('get', '/api/menus/2', {
      ...menu,
      cocktails: [buildMenuCocktail({ cocktail: updated })],
    });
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

it('leaves the read of a menu being edited to the queue and refreshes the other menu', async () => {
  const client = freshCache();
  const menu = buildMenu({ id: 2, cocktails: [buildMenuCocktail({ cocktail: recipe() })] });
  client.setQueryData(qk.menu(2), menu);
  client.setQueryData(qk.menu(3), buildMenu({ id: 3 }));
  const saved = { ...menu, description: 'Summer list' };
  const release = holdApiResponse('put', '/api/menus/2', saved);
  const write = captureRequest('put', '/api/menus/2');
  mockApiResponse('get', '/api/menus/2', {
    ...saved,
    cocktails: [buildMenuCocktail({ cocktail: recipe('unit') })],
  });
  const read = captureRequest('get', '/api/menus/2');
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
  await act(async () => {
    await result.current.rename(1, { name: renamed.name });
  });
  await waitFor(() => expect(other.count()).toBe(1));
  expect(read.count()).toBe(0);
  expect(result.current.editing.data?.description).toBe(saved.description);
  const unitName = () =>
    result.current.editing.data?.cocktails[0]?.cocktail.ingredients[0]?.unit.name;
  expect(unitName()).toBe(old.name);
  release();
  await waitFor(() => expect(unitName()).toBe(renamed.name));
  expect(result.current.editing.data?.description).toBe(saved.description);
  expect(write.count()).toBe(1);
  expect(read.count()).toBe(1);
  expect(other.count()).toBe(1);
});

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
