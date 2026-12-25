import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, useLocation } from 'react-router-dom';
import App from './App';
import { ApiError } from './services/api';
import { axe } from './test/axe';
import appSource from './App.tsx?raw';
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

vi.mock('./components/layout/AdminLayout', () => ({
  default: function AdminLayoutStub() {
    loadEvents.push('AdminLayout');
    return (
      <div data-testid="admin-layout">
        <Outlet />
      </div>
    );
  },
}));

// These tests only cover routing: stub the other pages so they are not loaded.
vi.mock('./components/layout/PublicLayout', () => ({ default: () => <Outlet /> }));
vi.mock('./pages/admin/DashboardPage', () => ({
  default: function DashboardPageStub() {
    loadEvents.push('DashboardPage');
    return <h1>Dashboard</h1>;
  },
}));
vi.mock('./pages/admin/CategoriesPage', () => ({ default: () => null }));
vi.mock('./pages/admin/BottlesPage', () => ({ default: () => null }));
vi.mock('./pages/admin/IngredientsPage', () => ({ default: () => null }));
// A chunk still missing after the automatic reload: its import rejects
vi.mock('./pages/admin/UnitsPage', () => {
  throw new Error('Failed to fetch dynamically imported module');
});
vi.mock('./pages/admin/CocktailsPage', () => ({ default: () => null }));
vi.mock('./pages/admin/CocktailFormPage', () => ({ default: () => null }));
vi.mock('./pages/admin/MenusPage', () => ({ default: () => null }));
vi.mock('./pages/admin/MenuEditPage', () => ({ default: () => null }));
vi.mock('./pages/admin/MenuBottleEditPage', () => ({ default: () => null }));
vi.mock('./pages/admin/ShortagesPage', () => ({ default: () => null }));
vi.mock('./pages/admin/SettingsPage', () => ({ default: () => null }));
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
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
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
    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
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

describe('unknown addresses', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false });
  });

  it.each(['/nimporte-quoi', '/menu/summer/unknown/segments', '/admin/nope'])(
    'shows the not-found page for %s instead of redirecting home',
    (path) => {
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

  it('shows the error screen instead of a blank page when a chunk cannot be loaded', async () => {
    renderAt('/admin/units');

    expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be displayed');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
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
    // App.tsx calls lazy() only through lazyWithAdminMessages, which waits for the messages
    expect(appSource).not.toMatch(/\blazy\(/);
    expect(lazyWithAdminMessagesSource).toContain(
      "return lazy(() => Promise.all([load(), import('./admin')])",
    );

    const adminChunks = [...appSource.matchAll(/import\('([^']+)'\)/g)]
      .map((match) => match[1])
      .filter((path) => /^\.\/pages\/(admin|auth)\/|\/AdminLayout$/.test(path!));
    expect(adminChunks).toEqual(
      expect.arrayContaining(['./components/layout/AdminLayout', './pages/auth/LoginPage']),
    );
    expect(adminChunks.length).toBeGreaterThanOrEqual(14);
    const unwrapped = adminChunks.filter(
      (path) => !appSource.includes(`lazyWithAdminMessages(() => import('${path}'))`),
    );
    expect(unwrapped).toEqual([]);
  });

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

    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expectRegisteredBeforeFirstRender('AdminLayout');
    expectRegisteredBeforeFirstRender('DashboardPage');
  });
});
