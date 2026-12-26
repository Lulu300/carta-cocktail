import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { AppProviders } from '../../test/appProviders';
import { buildPublicMenu, buildPublicMenuCocktail } from '../../test/factories';
import { mockApiResponse } from '../../test/msw/utils';
import { createTestQueryClient, render as renderWithRouter } from '../../test/test-utils';
import CocktailPublicPage from './CocktailPublicPage';
import MenuPublicPage from './MenuPublicPage';
import { prepareHistoryEntry } from './useScrollRestoration';

const dessert = buildPublicMenuCocktail({ id: 1, cocktail: { name: 'Crème Brûlée Martini' } });
const classic = buildPublicMenuCocktail({ id: 2, cocktail: { name: 'Mojito' } });
const menu = buildPublicMenu({ name: 'Summer', slug: 'summer', cocktails: [dessert, classic] });

function visitMenu() {
  const client = createTestQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/menu/:slug', element: <MenuPublicPage /> },
      { path: '/menu/:slug/cocktail/:id', element: <CocktailPublicPage /> },
    ],
    { initialEntries: ['/', '/menu/summer'] },
  );
  render(
    <QueryClientProvider client={client}>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </QueryClientProvider>,
  );
  return { client, router, user: userEvent.setup() };
}

describe('public menu history', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal('scrollTo', vi.fn());
    mockApiResponse('get', '/api/public/menus/summer', menu);
    mockApiResponse('get', '/api/public/cocktails/1', dessert.cocktail);
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['cached', 'refetched', 'storage blocked', 'available only'])(
    'renders the matching recipe and count before restoring the position (%s)',
    async (scenario) => {
      if (scenario === 'storage blocked') {
        const blocked = () => {
          throw new Error('Storage blocked');
        };
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
        // localStorage is a separate double, unlike jsdom's sessionStorage.
        vi.mocked(window.localStorage.getItem).mockImplementation(blocked);
        vi.mocked(window.localStorage.setItem).mockImplementation(blocked);
      }
      // The filter alone narrows the menu there: restored too late, it would leave both recipes
      const availableOnly = scenario === 'available only';
      if (availableOnly) {
        const soldOut = { ...classic, cocktail: { ...classic.cocktail, available: false } };
        mockApiResponse('get', '/api/public/menus/summer', {
          ...menu,
          cocktails: [dessert, soldOut],
        });
      }
      const { client, user } = visitMenu();
      const search = await screen.findByRole('searchbox');
      if (availableOnly) await user.click(screen.getByRole('switch', { name: 'Available' }));
      else await user.type(search, 'creme brulee');
      await screen.findByText('1 result');
      vi.stubGlobal('scrollY', 480);
      await user.click(screen.getByRole('link', { name: dessert.cocktail.name }));
      const back = await screen.findByRole('link', { name: 'Back to menu, Summer' });
      if (scenario === 'refetched') client.removeQueries({ type: 'inactive' });

      vi.stubGlobal('scrollY', 0);
      const scroll = vi.fn(() => ({
        query: screen.queryByRole<HTMLInputElement>('searchbox')?.value,
        filter: screen.queryByRole('switch')?.getAttribute('aria-checked'),
        count: screen.queryByText('1 result')?.textContent,
        results: screen.queryAllByRole('heading', { level: 2 }).map((node) => node.textContent),
      }));
      vi.stubGlobal('scrollTo', scroll);
      await user.click(back);
      await screen.findByRole('searchbox');

      expect(scroll).toHaveBeenCalledExactlyOnceWith(0, 480);
      expect(scroll).toHaveReturnedWith({
        query: availableOnly ? '' : 'creme brulee',
        filter: String(availableOnly),
        count: '1 result',
        results: [dessert.cocktail.name],
      });
    },
  );

  it('returns to the available cocktails, and shows another menu whole', async () => {
    const soldOut = buildPublicMenuCocktail({
      id: 3,
      cocktail: { name: 'Negroni', available: false },
    });
    mockApiResponse('get', '/api/public/menus/summer', {
      ...menu,
      cocktails: [...menu.cocktails, soldOut],
    });
    mockApiResponse(
      'get',
      '/api/public/menus/winter',
      buildPublicMenu({ id: menu.id + 1, name: 'Winter', slug: 'winter', cocktails: [soldOut] }),
    );
    const { user, router } = visitMenu();
    const filter = () => screen.findByRole('switch', { name: 'Available' });
    await user.click(await filter());
    await user.type(screen.getByRole('searchbox'), 'martini');
    await screen.findByText('1 result');

    await user.click(screen.getByRole('link', { name: dessert.cocktail.name }));
    await user.click(await screen.findByRole('link', { name: 'Back to menu, Summer' }));
    expect(await filter()).toBeChecked();
    expect(screen.getByRole('searchbox')).toHaveValue('martini');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await screen.findByText('2 results');

    await act(() => router.navigate('/menu/winter'));
    await screen.findByRole('heading', { name: 'Winter' });
    expect(await filter()).not.toBeChecked();
    expect(screen.getByRole('link', { name: /Negroni/ })).toBeVisible();

    await act(() => router.navigate(-1));
    expect(await filter()).toBeChecked();
    expect(screen.queryByRole('link', { name: /Negroni/ })).not.toBeInTheDocument();
  });

  it.each(['/Menu/summer', '/%6Denu/summer'])(
    'separates direct visits to the same menu at %s',
    async (pathname) => {
      const openDirectly = () => {
        window.history.replaceState(null, '', pathname);
        prepareHistoryEntry();
        return renderWithRouter(
          <AppProviders>
            <Routes>
              <Route path="/menu/:slug" element={<MenuPublicPage />} />
            </Routes>
          </AppProviders>,
        );
      };

      const user = userEvent.setup();
      const first = openDirectly();
      const firstKey = window.history.state.key;
      await user.type(await screen.findByRole('searchbox'), 'mojito');
      await screen.findByText('1 result');
      first.unmount();

      openDirectly();
      expect(await screen.findByRole('searchbox')).toHaveValue('');
      expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2);
      expect(window.history.state.key).not.toBe(firstKey);
    },
  );

  it('starts fresh when a different menu replaces the original at the same address', async () => {
    const { client, user } = visitMenu();
    await user.type(await screen.findByRole('searchbox'), 'creme');
    await screen.findByText('1 result');
    mockApiResponse('get', '/api/public/menus/summer', { ...menu, id: menu.id + 1, name: 'New' });

    await act(() => client.refetchQueries());

    await screen.findByRole('heading', { name: 'New' });
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('link', { name: 'Mojito' })).toBeVisible();
  });

  it('keeps separate searches in two entries for the same menu and respects a clear', async () => {
    const { user, router } = visitMenu();
    await user.type(await screen.findByRole('searchbox'), 'mojito');
    await act(() => router.navigate('/menu/summer?lang=en'));
    expect(screen.getByRole('searchbox')).toHaveValue('');

    await user.type(screen.getByRole('searchbox'), 'creme');
    await act(() => router.navigate(-1));
    expect(screen.getByRole('searchbox')).toHaveValue('mojito');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await act(() => router.navigate(1));
    expect(screen.getByRole('searchbox')).toHaveValue('creme');
    await act(() => router.navigate(-1));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.queryByText('1 result')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2);
  });
});
