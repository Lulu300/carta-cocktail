import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { ConfirmProvider } from '../../contexts/ConfirmContext';
import i18n from '../../i18n';
import CategoriesPage from '../../pages/admin/CategoriesPage';
import CocktailsPage from '../../pages/admin/CocktailsPage';
import IngredientsPage from '../../pages/admin/IngredientsPage';
import SettingsPage from '../../pages/admin/SettingsPage';
import UnitsPage from '../../pages/admin/UnitsPage';
import { qk } from '../../queries/keys';
import { currentTokenSession } from '../../queries/apiTokens';
import { createQueryClient } from '../../queries/queryClient';
import { AppProviders } from '../../test/appProviders';
import {
  buildApiToken,
  buildBottle,
  buildCategoryListItem,
  buildCocktail,
  buildIngredientListItem,
  buildMenu,
  buildUnitListItem,
} from '../../test/factories';
import { captureRequest, mockApiResponse, mockRateLimited } from '../../test/msw/utils';
import { act, render, screen, waitFor, within } from '../../test/test-utils';
import ApiTokenSettings from './ApiTokenSettings';
import AddCocktailModal from './menus/AddCocktailModal';
import BottlesToAdd from './menus/BottlesToAdd';
import ExcludedBottles from './menus/ExcludedBottles';

const name = 'Summer';
const menu = buildMenu({ id: 1, type: 'APEROS' });
const bottle = buildBottle({ name, isApero: true });
const cocktail = buildCocktail({ id: 1, name });
const choices = <AddCocktailModal open onClose={vi.fn()} excludedIds={[]} onAdd={vi.fn()} />;
const lists = [
  {
    path: '/api/categories',
    key: qk.categories,
    row: buildCategoryListItem({ name }),
    view: <CategoriesPage />,
  },
  {
    path: '/api/ingredients',
    key: qk.ingredients,
    row: buildIngredientListItem({ name }),
    view: <IngredientsPage />,
  },
  { path: '/api/units', key: qk.units, row: buildUnitListItem({ name }), view: <UnitsPage /> },
  { path: '/api/cocktails', key: qk.cocktails, row: cocktail, view: <CocktailsPage /> },
  { path: '/api/cocktails', key: qk.cocktails, row: cocktail, view: choices },
  {
    path: '/api/api-tokens',
    key: () => qk.apiTokens(currentTokenSession()),
    row: buildApiToken({ name }),
    view: <ApiTokenSettings />,
    empty: 'No API token yet.',
  },
  {
    path: '/api/bottles',
    key: qk.bottles,
    row: bottle,
    view: <BottlesToAdd menu={menu} hint="Choices" noChoice="None left" onAdd={vi.fn()} />,
    empty: 'None left',
  },
  {
    path: '/api/menu-bottles/menu/1/exclusions',
    key: qk.menuExclusions(1),
    row: { menuId: 1, bottleId: bottle.id, bottle, createdAt: bottle.createdAt },
    view: <ExcludedBottles menu={menu} uncheckedNote="Unchecked" onRestore={vi.fn()} />,
    empty: 'No bottle removed from this menu.',
  },
];

const stale = 'Could not refresh this list. Showing the last available data.';

it('identifies the token retry separately from site settings and only reloads that list', async () => {
  const user = userEvent.setup();
  localStorage.setItem('token', 'synthetic');
  mockRateLimited('get', '/api/settings', 5);
  mockRateLimited('get', '/api/api-tokens', 5);
  const site = captureRequest('get', '/api/settings');
  render(
    <AppProviders>
      <ConfirmProvider>
        <SettingsPage />
      </ConfirmProvider>
    </AppProviders>,
  );
  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
  const retry = screen.getByRole('button', { name: 'Retry', description: 'API tokens' });
  mockApiResponse('get', '/api/api-tokens', [buildApiToken({ name })]);
  await user.click(retry);
  expect(await screen.findByText(name)).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('An error occurred');
  expect(site.count()).toBe(1);
});

it.each([
  ['en', 'Removed bottles', 'Retry'],
  ['fr', 'Bouteilles retirées', 'Réessayer'],
] as const)('names the failed exclusions without a count in %s', async (language, label, retry) => {
  await i18n.changeLanguage(language);
  const path = '/api/menu-bottles/menu/1/exclusions';
  mockRateLimited('get', path, 5);
  const onRestore = vi.fn();
  render(<ExcludedBottles menu={menu} uncheckedNote="Unchecked" onRestore={onRestore} />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(label);
  expect(alert).not.toHaveTextContent('(0)');
  const button = within(alert).getByRole('button', { name: retry });
  expect(button).toHaveAccessibleDescription(label);
  mockApiResponse('get', path, []);
  await userEvent.setup().click(button);
  expect(await screen.findByText(label + ' (0)')).toBeVisible();
  expect(onRestore).not.toHaveBeenCalled();
});

it.each([
  {
    view: <CategoriesPage />,
    paths: ['/api/categories', '/api/category-types', '/api/shortages'],
    labels: ['Catégories', 'Types de catégories', 'Pénuries'],
  },
  {
    view: <CocktailsPage />,
    paths: ['/api/cocktails', '/api/availability/cocktails'],
    labels: ['Cocktails', 'Disponibilité'],
  },
  {
    view: choices,
    paths: ['/api/cocktails', '/api/availability/cocktails'],
    labels: ['Cocktails', 'Disponibilité'],
  },
])(
  'identifies simultaneous failures and retries only the chosen read %#',
  async ({ view, paths, labels }) => {
    const user = userEvent.setup();
    await i18n.changeLanguage('fr');
    for (const path of paths) mockRateLimited('get', path, 5);
    render(<ConfirmProvider>{view}</ConfirmProvider>);
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(paths.length));
    const reads = paths.map((path) => {
      mockApiResponse('get', path, path.includes('availability') ? {} : []);
      return captureRequest('get', path);
    });
    for (const [index, label] of labels.entries()) {
      const alert = screen.getByRole('alert', { name: label });
      const button = screen.getByRole('button', { name: 'Réessayer', description: label });
      expect(alert).toContainElement(button);
      await user.click(button);
      await waitFor(() =>
        expect(screen.queryByRole('alert', { name: label })).not.toBeInTheDocument(),
      );
      expect(reads.map((read) => read.count())).toEqual(paths.map((_, i) => Number(i <= index)));
    }
  },
);

it('preserves the bottle search and choices during a failed refresh and retries in French', async () => {
  const user = userEvent.setup();
  await i18n.changeLanguage('fr');
  const queryClient = createQueryClient();
  const onAdd = vi.fn();
  mockApiResponse('get', '/api/bottles', [bottle]);
  render(<BottlesToAdd menu={menu} hint="Choices" noChoice="None left" onAdd={onAdd} />, {
    queryClient,
  });
  await screen.findByText(name);
  const search = screen.getByRole('searchbox');
  await user.type(search, 'Summ');
  mockRateLimited('get', '/api/bottles', 5);
  await act(() => queryClient.invalidateQueries({ queryKey: qk.bottles }));
  const retry = await screen.findByRole('button', { name: 'Réessayer' });
  expect(screen.getByRole('alert')).toHaveTextContent('Impossible d’actualiser cette liste');
  expect(screen.getByText(name)).toBeVisible();
  mockApiResponse('get', '/api/bottles', [{ ...bottle, name: 'Summer II' }]);
  await user.click(retry);
  expect(await screen.findByText('Summer II')).toBeVisible();
  expect(search).toHaveValue('Summ');
  expect(onAdd).not.toHaveBeenCalled();
});

describe.each(lists)('Admin list %# $path', ({ path, key, view, row, empty = 'No results' }) => {
  function open() {
    const queryClient = createQueryClient();
    render(<ConfirmProvider>{view}</ConfirmProvider>, { queryClient });
    return queryClient;
  }

  it('announces an initial error without an empty result or count and retries the read', async () => {
    const user = userEvent.setup();
    mockRateLimited('get', path, 5);
    open();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(retry).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('An error occurred');
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    expect(screen.queryByText('Removed bottles (0)')).not.toBeInTheDocument();
    mockApiResponse('get', path, [row]);
    await user.click(retry);
    expect(await screen.findByText(name)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([true, false])(
    'keeps cached results (populated: %s) until a successful retry',
    async (populated) => {
      const user = userEvent.setup();
      mockApiResponse('get', path, populated ? [row] : []);
      const client = open();
      const result = await screen.findByText(populated ? name : empty);
      mockRateLimited('get', path, 5);
      const failed = captureRequest('get', path);
      await act(() =>
        client.invalidateQueries({ queryKey: typeof key === 'function' ? key() : key }),
      );
      expect(failed.count()).toBe(1);
      await screen.findByText('Retry');
      expect(result).toBeInTheDocument();
      const alert = await screen.findByRole('alert');
      expect(alert).toBeVisible();
      expect(alert).toHaveTextContent(stale);
      mockApiResponse('get', path, populated ? [] : [row]);
      const retried = captureRequest('get', path);
      await user.click(within(alert).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(alert).not.toBeInTheDocument());
      expect(screen.getByText(populated ? empty : name)).toBeInTheDocument();
      expect(retried.count()).toBe(1);
    },
  );
});

it.each([
  {
    path: '/api/availability/cocktails',
    view: choices,
    key: qk.availability,
    list: '/api/cocktails',
    row: cocktail,
  },
  {
    path: '/api/availability/cocktails',
    view: <CocktailsPage />,
    key: qk.availability,
    list: '/api/cocktails',
    row: cocktail,
  },
  {
    path: '/api/shortages',
    view: <CategoriesPage />,
    key: qk.shortages,
    list: '/api/categories',
    row: buildCategoryListItem({ name }),
  },
  {
    path: '/api/category-types',
    view: <CategoriesPage />,
    key: qk.categoryTypes,
    list: '/api/categories',
    row: buildCategoryListItem({ name }),
  },
])('retries only the failed supporting read $path', async ({ path, view, key, list, row }) => {
  const user = userEvent.setup();
  const client = createQueryClient();
  mockApiResponse('get', list, [row]);
  const main = captureRequest('get', list);
  mockRateLimited('get', path, 5);
  render(<ConfirmProvider>{view}</ConfirmProvider>, { queryClient: client });
  const result = await screen.findByText(name);
  const retry = await screen.findByRole('button', { name: 'Retry' });
  mockApiResponse('get', path, key === qk.availability ? {} : []);
  await user.click(retry);
  await waitFor(() => expect(client.getQueryState(key)?.status).toBe('success'));
  mockRateLimited('get', path, 5);
  await act(() => client.invalidateQueries({ queryKey: key }));
  expect(await screen.findByRole('alert')).toHaveTextContent(stale);
  expect(result).toBeVisible();
  mockApiResponse('get', path, key === qk.availability ? {} : []);
  const recovered = captureRequest('get', path);
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(recovered.count()).toBe(1);
  expect(main.count()).toBe(1);
});
