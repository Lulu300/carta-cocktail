import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import App from './App';
import { SiteSettingsProvider } from './contexts/SiteSettingsContext';
import { ApiError } from './services/api';
import { axe } from './test/axe';
import { createTestQueryClient } from './test/test-utils';
import appSource from './App.tsx?raw';
import adminLayoutSource from './components/layout/AdminLayout.tsx?raw';
import lazyWithAdminMessagesSource from './i18n/lazyWithAdminMessages.ts?raw';

const mockUseAuth = vi.fn();

// Order in which the admin messages load and the admin and login chunks render.
const loadEvents = vi.hoisted((): string[] => []);

vi.mock('./i18n/admin', () => {
  loadEvents.push('admin messages');
  return {};
});

vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

// Shows where ProtectedRoute asked to come back to, instead of the real form
vi.mock('./pages/auth/LoginPage', () => ({
  default: function LoginPageStub() {
    loadEvents.push('LoginPage');
    const location = useLocation();
    const from = (location.state as { from?: { pathname: string } } | null)?.from;
    return <div data-testid="login-page">{from?.pathname ?? 'no-from'}</div>;
  },
}));

// The real layout, which holds the admin pages: only its first render is recorded
vi.mock('./components/layout/AdminLayout', async (importOriginal) => {
  const { default: AdminLayout } =
    await importOriginal<typeof import('./components/layout/AdminLayout')>();
  return {
    default: function RecordedAdminLayout() {
      loadEvents.push('AdminLayout');
      return (
        <div data-testid="admin-layout">
          <AdminLayout />
        </div>
      );
    },
  };
});

/** Stands for an admin page: its name, the `:id` it reads, and a draft lost if it is remounted. */
const stubPage = vi.hoisted(() => (name: string) => ({
  default: function AdminPageStub() {
    const { id = 'none' } = useParams();
    const navigate = useNavigate();
    return (
      <div data-testid="admin-page">
        <p>{`${name}, id ${id}`}</p>
        <input aria-label="Draft" />
        <button type="button" onClick={() => void navigate('/admin/cocktails/42')}>
          Open cocktail 42
        </button>
      </div>
    );
  },
}));

// The shortages page takes until the test releases it to download
const shortagesChunk = vi.hoisted(() => {
  let resolve = () => {};
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
});

// These tests only cover routing: stub the other pages so they are not loaded.
vi.mock('./components/layout/PublicLayout', () => ({ default: () => <Outlet /> }));
vi.mock('./pages/admin/DashboardPage', () => ({
  default: function DashboardPageStub() {
    loadEvents.push('DashboardPage');
    return <h1>Dashboard</h1>;
  },
}));
vi.mock('./pages/admin/CategoriesPage', () => stubPage('CategoriesPage'));
vi.mock('./pages/admin/BottlesPage', () => stubPage('BottlesPage'));
vi.mock('./pages/admin/IngredientsPage', () => stubPage('IngredientsPage'));
// A chunk still missing after the automatic reload: its import rejects
vi.mock('./pages/admin/UnitsPage', () => {
  throw new Error('Failed to fetch dynamically imported module');
});
vi.mock('./pages/admin/CocktailsPage', () => stubPage('CocktailsPage'));
vi.mock('./pages/admin/CocktailFormPage', () => stubPage('CocktailFormPage'));
vi.mock('./pages/admin/MenusPage', () => stubPage('MenusPage'));
vi.mock('./pages/admin/MenuEditPage', () => stubPage('MenuEditPage'));
vi.mock('./pages/admin/MenuBottleEditPage', () => stubPage('MenuBottleEditPage'));
vi.mock('./pages/admin/ShortagesPage', async () => {
  await shortagesChunk.promise;
  return stubPage('ShortagesPage');
});
vi.mock('./pages/admin/SettingsPage', () => stubPage('SettingsPage'));
vi.mock('./pages/admin/ApiDocsPage', () => ({
  default: () => <div data-testid="api-docs-page" />,
}));
vi.mock('./pages/public/HomePage', () => ({ default: () => <div data-testid="home-page" /> }));
vi.mock('./pages/public/MenuPublicPage', () => ({
  default: function MenuPublicPageStub() {
    throw new Error('render failed');
  },
}));
vi.mock('./pages/public/CocktailPublicPage', () => ({ default: () => null }));

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <SiteSettingsProvider>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </SiteSettingsProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('guest routes', () => {
  it('never trigger the dynamic admin or login chunks on initial guest navigation', () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false });

    renderAt('/');
    expect(screen.getByTestId('home-page')).toBeInTheDocument();

    renderAt('/menu/summer/cocktail/42');
    renderAt('/unknown-guest-route');

    expect(loadEvents).toEqual([]);
  });
});

describe('ProtectedRoute', () => {
  it('redirects to /login and remembers the requested page when signed out', async () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false });

    renderAt('/admin/bottles');

    expect(await screen.findByTestId('login-page')).toHaveTextContent('/admin/bottles');
    expect(screen.queryByTestId('admin-layout')).not.toBeInTheDocument();
  });

  it('renders the admin layout when signed in', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' }, isLoading: false });

    renderAt('/admin/bottles');

    expect(await screen.findByTestId('admin-layout')).toBeInTheDocument();
  });

  it('shows the loading screen while the session check runs', async () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: true });

    renderAt('/admin/bottles');

    expect(await screen.findByRole('status')).toHaveTextContent('Loading...');
    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('admin-layout')).not.toBeInTheDocument();
  });

  describe('when the session could not be checked', () => {
    const retrySession = vi.fn();
    const logout = vi.fn();
    const rateLimited = () => new ApiError(429, 'Too many requests: try again in a few minutes');

    function failSessionCheck(sessionError: Error) {
      mockUseAuth.mockReturnValue({
        user: null,
        isLoading: false,
        sessionError,
        retrySession,
        logout,
      });
    }

    it('shows the backend message of a rate limit with Retry, without sending the admin to /login', async () => {
      failSessionCheck(new ApiError(429, 'Too many requests: try again in a few minutes'));

      const { container } = renderAt('/admin/bottles');

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Your session could not be checked');
      expect(alert).not.toHaveTextContent('Retry');
      expect(screen.getByText('Too many requests: try again in a few minutes')).toBeInTheDocument();
      expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
      expect(screen.queryByTestId('admin-layout')).not.toBeInTheDocument();
      expect(await axe(container)).toHaveNoViolations();

      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(retrySession).toHaveBeenCalledTimes(1);
      expect(logout).not.toHaveBeenCalled();
    });

    it('ends the session with "Sign in again", then opens the sign-in page for the requested page', async () => {
      // logout() of the real AuthProvider clears the token and the error: this fake does the same
      mockUseAuth.mockImplementation(function useFailedSessionCheck() {
        const [signedOut, setSignedOut] = useState(false);
        return {
          user: null,
          isLoading: false,
          sessionError: signedOut ? null : rateLimited(),
          retrySession,
          logout: () => {
            logout();
            setSignedOut(true);
          },
        };
      });
      renderAt('/admin/bottles');

      await userEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));

      expect(logout).toHaveBeenCalledTimes(1);
      expect(retrySession).not.toHaveBeenCalled();
      expect(await screen.findByTestId('login-page')).toHaveTextContent('/admin/bottles');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('leaves for the public home page with "Back to home", still signed in', async () => {
      failSessionCheck(rateLimited());
      renderAt('/admin/bottles');

      await userEvent.click(await screen.findByRole('link', { name: 'Back to home' }));

      expect(screen.getByTestId('home-page')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(logout).not.toHaveBeenCalled();
      expect(retrySession).not.toHaveBeenCalled();
    });

    it('asks to check the connection after a network error', async () => {
      failSessionCheck(new TypeError('Failed to fetch'));

      renderAt('/admin');

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Your session could not be checked');
      expect(screen.getByText('Check your connection and try again.')).toBeInTheDocument();
      expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
    });

    it('renders the admin layout when the admin signed in after a failed check', async () => {
      mockUseAuth.mockReturnValue({
        user: { id: 1, email: 'admin@test.local' },
        isLoading: false,
        sessionError: new ApiError(429, 'Too many requests: try again in a few minutes'),
        retrySession,
      });

      renderAt('/admin/bottles');

      expect(await screen.findByTestId('admin-layout')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

describe('route code splitting', () => {
  it('loads a lazy admin page through the Suspense boundary', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' }, isLoading: false });

    renderAt('/admin');

    // The fallback shows first, announced to screen readers, then the dashboard chunk resolves
    expect(screen.getByRole('status')).toHaveTextContent('Loading...');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
  });

  it('loads the API page on demand, at /admin/api', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' }, isLoading: false });

    renderAt('/admin/api');

    expect(screen.getByRole('status')).toHaveTextContent('Loading...');
    expect(await screen.findByTestId('api-docs-page')).toBeInTheDocument();
  });

  it('renders the public home page without waiting for any chunk', () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false });

    renderAt('/');

    // Synchronous query: the public pages are in the entry chunk, nothing suspends
    expect(screen.getByTestId('home-page')).toBeInTheDocument();
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
  });
});

describe('admin addresses', () => {
  const nav = () => within(screen.getByRole('navigation', { name: 'Administration' }));

  beforeEach(() => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' }, isLoading: false });
  });

  it.each([
    ['/admin/categories', 'CategoriesPage, id none'],
    ['/admin/bottles', 'BottlesPage, id none'],
    ['/admin/ingredients', 'IngredientsPage, id none'],
    ['/admin/cocktails', 'CocktailsPage, id none'],
    ['/admin/cocktails/new', 'CocktailFormPage, id none'],
    ['/admin/cocktails/42', 'CocktailFormPage, id 42'],
    ['/admin/menus', 'MenusPage, id none'],
    ['/admin/menus/42', 'MenuEditPage, id 42'],
    ['/admin/menus/42/bottles', 'MenuBottleEditPage, id 42'],
    ['/admin/menus/42/bottles/', 'MenuBottleEditPage, id 42'],
    ['/admin/settings', 'SettingsPage, id none'],
  ])('open %s in the layout, with its parameters', async (path, page) => {
    renderAt(path);

    expect(await screen.findByText(page)).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(screen.getByTestId('admin-page'));
  });

  it('keep the same form page from a new cocktail to its own address', async () => {
    renderAt('/admin/cocktails/new');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Draft' }), 'Negroni');

    await userEvent.click(screen.getByRole('button', { name: 'Open cocktail 42' }));

    expect(await screen.findByText('CocktailFormPage, id 42')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Negroni');
  });

  it('keep the current page on screen while the next one downloads', async () => {
    renderAt('/admin/menus');
    await screen.findByText('MenusPage, id none');

    await userEvent.click(nav().getByRole('link', { name: 'Shortages' }));

    expect(screen.getByText('MenusPage, id none')).toBeInTheDocument();
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
    shortagesChunk.resolve();
    expect(await screen.findByText('ShortagesPage, id none')).toBeInTheDocument();
    expect(screen.queryByText('MenusPage, id none')).not.toBeInTheDocument();
  });
});

describe('unknown addresses', () => {
  it.each(['/admin/nope', '/admin/menus/42/nope', '/admin/cocktails/42/bottles'])(
    'show the not-found page for %s to a signed-in admin too, without the layout',
    (path) => {
      mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' }, isLoading: false });

      renderAt(path);

      expect(screen.getByRole('alert')).toHaveTextContent('Page not found');
      expect(screen.queryByTestId('admin-layout')).not.toBeInTheDocument();
    },
  );

  it.each(['/nimporte-quoi', '/menu/summer/unknown/segments', '/admin/nope'])(
    'shows the not-found page for %s instead of redirecting home',
    (path) => {
      mockUseAuth.mockReturnValue({ user: null, isLoading: false });

      renderAt(path);

      expect(screen.getByRole('alert')).toHaveTextContent('Page not found');
      expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
      expect(screen.queryByTestId('home-page')).not.toBeInTheDocument();
    },
  );
});

describe('route error boundary', () => {
  beforeEach(() => {
    // React reports every error a boundary catches on the console
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' }, isLoading: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the error screen inside the layout when a page cannot be loaded, the way out kept', async () => {
    renderAt('/admin/units');

    const main = within(await screen.findByRole('main'));
    expect(await main.findByRole('alert')).toHaveTextContent('This page could not be displayed');
    expect(main.getByRole('button', { name: 'Reload' })).toBeInTheDocument();

    const nav = within(screen.getByRole('navigation', { name: 'Administration' }));
    await userEvent.click(nav.getByRole('link', { name: 'Bottles' }));

    expect(await main.findByText('BottlesPage, id none')).toBeInTheDocument();
    expect(main.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the error screen when a page throws while rendering', () => {
    renderAt('/menu/house');

    expect(screen.getByRole('alert')).toHaveTextContent('This page could not be displayed');
  });

  it('lets the visitor reach another page after an error', async () => {
    renderAt('/menu/house');

    await userEvent.click(screen.getByRole('link', { name: 'Back to home' }));

    expect(screen.getByTestId('home-page')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('admin messages', () => {
  // The load-order tests below only see the first lazy route of this file to render: the
  // mocked ./i18n/admin module runs once. This check covers every route, from the source.
  it('are awaited by every lazy chunk behind /login and /admin', () => {
    expect(lazyWithAdminMessagesSource).toContain(
      "return lazy(() => Promise.all([load(), import('./admin')])",
    );

    // App.tsx loads the layout and the sign-in page, AdminLayout.tsx the pages it shows
    expect(chunksAwaitingMessages(appSource)).toEqual([
      './components/layout/AdminLayout',
      './pages/auth/LoginPage',
    ]);
    const pages = chunksAwaitingMessages(adminLayoutSource);
    expect(pages).toHaveLength(13);
    expect(pages.filter((path) => !path.startsWith('../../pages/admin/'))).toEqual([]);
  });

  /** The chunks a source file loads on demand, all of them through lazyWithAdminMessages. */
  function chunksAwaitingMessages(source: string): string[] {
    // lazy() is only called by lazyWithAdminMessages, which waits for the messages
    expect(source).not.toMatch(/\blazy\(/);
    const chunks = [...source.matchAll(/import\('([^']+)'\)/g)].map((match) => match[1]!);
    const unwrapped = chunks.filter(
      (path) => !source.includes(`lazyWithAdminMessages(() => import('${path}'))`),
    );
    expect(unwrapped).toEqual([]);
    return chunks;
  }

  // The first render of a chunk must come after the admin messages are registered, or raw keys
  // would flash on screen. Events accumulate across tests: the first occurrence of each counts.
  function expectRegisteredBeforeFirstRender(component: string) {
    expect(loadEvents).toContain('admin messages');
    expect(loadEvents).toContain(component);
    expect(loadEvents.indexOf('admin messages')).toBeLessThan(loadEvents.indexOf(component));
  }

  it('are registered before the login page first renders', async () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false });

    renderAt('/login');

    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    expectRegisteredBeforeFirstRender('LoginPage');
  });

  it('are registered before the admin layout and its pages first render', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' }, isLoading: false });

    renderAt('/admin');

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expectRegisteredBeforeFirstRender('AdminLayout');
    expectRegisteredBeforeFirstRender('DashboardPage');
  });
});
