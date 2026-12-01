import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { render, screen, waitFor, within } from '../../test/test-utils';
import i18n from '../../i18n';
import { axe } from '../../test/axe';
import AdminLayout from '../../components/layout/AdminLayout';
import { AppProviders } from '../../test/appProviders';
import { createQueryClient } from '../../queries/queryClient';
import {
  buildAvailability,
  buildBottle,
  buildCategory,
  buildCocktail,
  buildMenu,
  buildMenuSummary,
  buildShortage,
} from '../../test/factories';
import {
  captureRequest,
  mockApiError,
  mockApiPending,
  mockApiResponse,
} from '../../test/msw/utils';
import DashboardPage from './DashboardPage';

afterEach(() => {
  vi.useRealTimers();
  document.title = '';
});

const getCard = (label: RegExp) => screen.getByRole('link', { name: label });

function mockCounts(counts: {
  categories: number;
  bottles: number;
  cocktails: number;
  menus: number;
}) {
  mockApiResponse(
    'get',
    '/api/categories',
    Array.from({ length: counts.categories }, () => buildCategory()),
  );
  mockApiResponse(
    'get',
    '/api/bottles',
    Array.from({ length: counts.bottles }, () => buildBottle()),
  );
  mockApiResponse(
    'get',
    '/api/cocktails',
    Array.from({ length: counts.cocktails }, () => buildCocktail()),
  );
  mockApiResponse(
    'get',
    '/api/menus',
    Array.from({ length: counts.menus }, () => buildMenu()),
  );
}

describe('DashboardPage', () => {
  it('shows the counts from the cache when coming back, and reloads them once stale', async () => {
    mockCounts({ categories: 3, bottles: 0, cocktails: 0, menus: 0 });
    const categoriesRequests = captureRequest('get', '/api/categories');
    // Production client: its stale time is what this test is about
    const queryClient = createQueryClient();
    const staleTime = Number(queryClient.getDefaultOptions().queries?.staleTime);
    const getCategoriesCard = () => getCard(/Categories/);

    const firstVisit = render(<DashboardPage />, { queryClient });
    await waitFor(() => expect(screen.queryAllByRole('status')).toHaveLength(0));
    firstVisit.unmount();

    // Back on /admin before the data is stale: counts at once, no spinner, no new request
    const secondVisit = render(<DashboardPage />, { queryClient });
    expect(screen.queryAllByRole('status')).toHaveLength(0);
    expect(within(getCategoriesCard()).getByText('3')).toBeInTheDocument();
    expect(categoriesRequests.count()).toBe(1);
    secondVisit.unmount();

    // Once stale, the cached counts still show while the list reloads in the background
    vi.setSystemTime(Date.now() + staleTime + 1_000);
    render(<DashboardPage />, { queryClient });
    expect(screen.queryAllByRole('status')).toHaveLength(0);
    expect(within(getCategoriesCard()).getByText('3')).toBeInTheDocument();
    await waitFor(() => expect(categoriesRequests.count()).toBe(2));

    queryClient.clear();
  });

  /**
   * 3 categories; 3 bottles, one of them empty; 2 of 5 cocktails that can be made, by the
   * rule of the "Can be made" filter of the cocktail list (not one out of stock, withdrawn
   * or low on stock); 1 of 2 menus published.
   */
  function mockStock() {
    mockCounts({ categories: 3, bottles: 0, cocktails: 0, menus: 0 });
    mockApiResponse('get', '/api/bottles', [
      buildBottle({ remainingPercent: 40 }),
      buildBottle({ remainingPercent: 0 }),
      buildBottle({ remainingPercent: 100 }),
    ]);
    mockApiResponse(
      'get',
      '/api/cocktails',
      [1, 2, 3, 4, 5].map((id) => buildCocktail({ id })),
    );
    mockApiResponse('get', '/api/availability/cocktails', {
      1: buildAvailability({ cocktailId: 1 }),
      2: buildAvailability({ cocktailId: 2, isAvailable: false, maxServings: 0 }),
      3: buildAvailability({ cocktailId: 3 }),
      4: buildAvailability({ cocktailId: 4, maxServings: 30, offered: false }),
      5: buildAvailability({ cocktailId: 5, maxServings: 2 }),
    });
    mockApiResponse('get', '/api/menus', [
      buildMenuSummary({ isPublic: true }),
      buildMenuSummary({ isPublic: false }),
    ]);
  }

  it('shows the count of each list on its card, linked to its admin page', async () => {
    mockStock();

    const { container } = render(<DashboardPage />);

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryAllByRole('status')).toHaveLength(0));
    const cards = [
      { name: '3 Categories', path: '/admin/categories' },
      // The empty bottle is no stock: counted apart
      { name: '2 (1 empty) Bottles', path: '/admin/bottles' },
      { name: '2 of 5 Cocktails you can make', path: '/admin/cocktails?availability=available' },
      { name: '1 of 2 Published menus', path: '/admin/menus' },
    ];
    for (const card of cards) {
      expect(screen.getByRole('link', { name: card.name })).toHaveAttribute('href', card.path);
    }
    expect(await axe(container)).toHaveNoViolations();
  });

  it('counts every bottle when none is empty', async () => {
    mockCounts({ categories: 0, bottles: 2, cocktails: 0, menus: 0 });

    render(<DashboardPage />);

    expect(await screen.findByRole('link', { name: '2 Bottles' })).toBeInTheDocument();
  });

  it('shows an error on the cocktails card when the availability fails', async () => {
    mockStock();
    mockApiError('get', '/api/availability/cocktails', 500, 'Database unavailable');

    render(<DashboardPage />);

    const cocktailsCard = getCard(/Cocktails you can make/);
    expect(await within(cocktailsCard).findByText('An error occurred')).toBeInTheDocument();
    expect(within(cocktailsCard).getByText('–')).toBeInTheDocument();
  });

  describe('in French', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('fr');
    });

    it('words the counts in French', async () => {
      mockStock();

      render(<DashboardPage />);

      await waitFor(() => expect(screen.queryAllByRole('status')).toHaveLength(0));
      expect(screen.getByRole('link', { name: '2 (1 vide) Bouteilles' })).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: '2 sur 5 Cocktails réalisables' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: '1 sur 2 Cartes publiées' })).toBeInTheDocument();
    });
  });

  it('links to the shortages page when some categories are short', async () => {
    mockApiResponse('get', '/api/shortages', [buildShortage(), buildShortage()]);

    render(<DashboardPage />);

    const alert = await screen.findByRole('link', { name: /2 shortages detected/ });
    expect(alert).toHaveAttribute('href', '/admin/shortages');
  });

  it('does not show the shortage alert when nothing is short', async () => {
    render(<DashboardPage />);

    await waitFor(() => expect(screen.queryAllByRole('status')).toHaveLength(0));
    expect(screen.queryByText(/2 shortages detected/)).not.toBeInTheDocument();
  });

  it('shows a spinner, not 0, on each card while its count loads', () => {
    for (const path of ['/api/categories', '/api/bottles', '/api/cocktails', '/api/menus']) {
      mockApiPending('get', path);
    }

    render(<DashboardPage />);

    expect(screen.getAllByRole('status')).toHaveLength(4);
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('shows a dash and an error on the card whose request failed, never 0', async () => {
    mockCounts({ categories: 3, bottles: 0, cocktails: 0, menus: 0 });
    mockApiError('get', '/api/bottles', 500, 'Database unavailable');

    render(<DashboardPage />);

    const bottlesCard = getCard(/Bottles/);
    expect(await within(bottlesCard).findByText('An error occurred')).toBeInTheDocument();
    expect(within(bottlesCard).getByText('–')).toBeInTheDocument();
    expect(within(bottlesCard).queryByText('0')).not.toBeInTheDocument();
    expect(within(getCard(/Categories/)).getByText('3')).toBeInTheDocument();
  });

  it('sends a single shortages request when rendered inside AdminLayout', async () => {
    mockApiResponse('get', '/api/shortages', [buildShortage()]);
    const shortagesRequests = captureRequest('get', '/api/shortages');

    // The providers of main.tsx: the layout reads the session and the site settings
    render(
      <AppProviders>
        <Routes>
          <Route element={<AdminLayout />}>
            <Route path="/" element={<DashboardPage />} />
          </Route>
        </Routes>
      </AppProviders>,
    );

    // Layout badge and dashboard alert both show the count from the same request
    await waitFor(() => {
      expect(screen.getAllByText(/1 shortage detected/)).toHaveLength(2);
    });
    expect(shortagesRequests.count()).toBe(1);
    await waitFor(() => expect(document.title).toBe('Carta'));
  });
});
