import { Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from './contexts/AuthContext';
import { ApiError } from './services/http';
import Button from './components/ui/Button';
import EmptyState from './components/ui/EmptyState';
import BackHomeLink from './components/layout/BackHomeLink';
import OutsideFrameOnly from './components/layout/OutsideFrameOnly';
import PublicLayout from './components/layout/PublicLayout';
import RouteErrorBoundary from './components/layout/RouteErrorBoundary';
import HomePage from './pages/public/HomePage';
import MenuPublicPage from './pages/public/MenuPublicPage';
import CocktailPublicPage from './pages/public/CocktailPublicPage';
import { lazyWithAdminMessages } from './i18n/lazyWithAdminMessages';
import NotFoundPage from './pages/public/NotFoundPage';

// Guests scanning a menu QR code only need the public pages: everything behind
// /login and /admin is split into on-demand chunks to keep the first load small,
// their messages too (lazyWithAdminMessages).

const AdminLayout = lazyWithAdminMessages(() => import('./components/layout/AdminLayout'));
const LoginPage = lazyWithAdminMessages(() => import('./pages/auth/LoginPage'));
const DashboardPage = lazyWithAdminMessages(() => import('./pages/admin/DashboardPage'));
const CocktailFormPage = lazyWithAdminMessages(() => import('./pages/admin/CocktailFormPage'));
const adminPages = {
  categories: lazyWithAdminMessages(() => import('./pages/admin/CategoriesPage')),
  bottles: lazyWithAdminMessages(() => import('./pages/admin/BottlesPage')),
  ingredients: lazyWithAdminMessages(() => import('./pages/admin/IngredientsPage')),
  units: lazyWithAdminMessages(() => import('./pages/admin/UnitsPage')),
  cocktails: lazyWithAdminMessages(() => import('./pages/admin/CocktailsPage')),
  'cocktails/new': CocktailFormPage,
  'cocktails/:id': CocktailFormPage,
  menus: lazyWithAdminMessages(() => import('./pages/admin/MenusPage')),
  'menus/:id': lazyWithAdminMessages(() => import('./pages/admin/MenuEditPage')),
  'menus/:id/bottles': lazyWithAdminMessages(() => import('./pages/admin/MenuBottleEditPage')),
  shortages: lazyWithAdminMessages(() => import('./pages/admin/ShortagesPage')),
  settings: lazyWithAdminMessages(() => import('./pages/admin/SettingsPage')),
  api: lazyWithAdminMessages(() => import('./pages/admin/ApiDocsPage')),
};

function RouteFallback() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="min-h-screen bg-canvas flex items-center justify-center text-fg-muted"
    >
      {t('common.loading')}
    </div>
  );
}

interface SessionCheckErrorProps {
  error: Error;
  onRetry: () => void;
  onSignInAgain: () => void;
}

/**
 * The stored token could not be checked, but it was not rejected either: the admin stays
 * signed in and retries. The backend's message (translated, e.g. the rate limit's "try again
 * in a few minutes") says why; a network failure has none. When the failure lasts (a broken
 * server), the admin can still leave for the public site or end the session and sign in again.
 */
function SessionCheckError({ error, onRetry, onSignInAgain }: SessionCheckErrorProps) {
  const { t } = useTranslation();
  return (
    <main className="min-h-screen bg-canvas flex items-center justify-center">
      <EmptyState
        icon="⚠️"
        title={t('auth.sessionCheckFailed')}
        description={error instanceof ApiError ? error.message : t('public.loadErrorHint')}
        titleProps={{ role: 'alert' }}
        action={
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Button variant="secondary" onClick={onRetry}>
              {t('common.retry')}
            </Button>
            <Button variant="ghost" onClick={onSignInAgain}>
              {t('auth.signInAgain')}
            </Button>
            <BackHomeLink />
          </div>
        }
      />
    </main>
  );
}

function ProtectedRoute() {
  const { user, isLoading, sessionError, retrySession, logout } = useAuth();
  const location = useLocation();
  if (isLoading) return <RouteFallback />;
  if (user) return <AdminLayout />;
  if (sessionError) {
    // logout() also clears the error: the next render redirects to /login below.
    return <SessionCheckError error={sessionError} onRetry={retrySession} onSignInAgain={logout} />;
  }
  // Remember the requested page so LoginPage can return to it after sign-in
  return <Navigate to="/login" replace state={{ from: location }} />;
}

export default function App() {
  // Router navigations run in a transition, so moving between admin pages keeps
  // the current page on screen while the next chunk loads: one boundary is enough.
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public routes */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/menu/:slug" element={<MenuPublicPage />} />
            <Route path="/menu/:slug/cocktail/:id" element={<CocktailPublicPage />} />
            {/* Unknown addresses, /admin/* ones included, keep their URL and show the 404 page */}
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          {/* Auth */}
          <Route
            path="/login"
            element={
              <OutsideFrameOnly>
                <LoginPage />
              </OutsideFrameOnly>
            }
          />

          {/* Admin routes */}
          <Route
            path="/admin"
            element={
              <OutsideFrameOnly>
                <ProtectedRoute />
              </OutsideFrameOnly>
            }
          >
            <Route index element={<DashboardPage />} />
            {Object.entries(adminPages).map(([path, Page]) => (
              <Route key={path} path={path} element={<Page />} />
            ))}
          </Route>
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
}
