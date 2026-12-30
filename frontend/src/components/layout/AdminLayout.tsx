import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  UNSAFE_NavigationContext as NavigationContext,
  Link,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import { useSiteSettings } from '../../contexts/SiteSettingsContext';
import { lazyWithAdminMessages } from '../../i18n/lazyWithAdminMessages';
import { useShortages } from '../../queries/shortages';
import { UnsavedChangesContext, useAdminNavigation } from '../../hooks/useUnsavedChanges';
import ConfirmDialog from '../ui/ConfirmDialog';
import AdminFeedback from '../admin/AdminFeedback';
import UpdateAvailableBanner from '../admin/UpdateAvailableBanner';
import UpgradeNoticeBanner from '../admin/UpgradeNoticeBanner';
import { useClearBottleFilter } from '../admin/bottles/bottleLinks';
import { cx } from '../ui/classNames';
import Icon from '../ui/Icon';
import LanguageSelector from '../ui/LanguageSelector';
import { useDisclosure } from '../ui/useDisclosure';
import AppVersion from './AppVersion';
import BackHomeLink from './BackHomeLink';
import RouteErrorBoundary from './RouteErrorBoundary';
import SiteName from './SiteName';
import SkipLink, { MAIN_CONTENT_ID } from './SkipLink';

// Declared here rather than in App.tsx: the names of their chunks and of the files to preload with
// each one would weigh on the first load of every guest. App.tsx gives them their addresses.
const adminPages = {
  dashboard: lazyWithAdminMessages(() => import('../../pages/admin/DashboardPage')),
  categories: lazyWithAdminMessages(() => import('../../pages/admin/CategoriesPage')),
  bottles: lazyWithAdminMessages(() => import('../../pages/admin/BottlesPage')),
  ingredients: lazyWithAdminMessages(() => import('../../pages/admin/IngredientsPage')),
  units: lazyWithAdminMessages(() => import('../../pages/admin/UnitsPage')),
  cocktails: lazyWithAdminMessages(() => import('../../pages/admin/CocktailsPage')),
  cocktailForm: lazyWithAdminMessages(() => import('../../pages/admin/CocktailFormPage')),
  menus: lazyWithAdminMessages(() => import('../../pages/admin/MenusPage')),
  menuEdit: lazyWithAdminMessages(() => import('../../pages/admin/MenuEditPage')),
  menuBottleEdit: lazyWithAdminMessages(() => import('../../pages/admin/MenuBottleEditPage')),
  shortages: lazyWithAdminMessages(() => import('../../pages/admin/ShortagesPage')),
  settings: lazyWithAdminMessages(() => import('../../pages/admin/SettingsPage')),
  api: lazyWithAdminMessages(() => import('../../pages/admin/ApiDocsPage')),
};
export type AdminPages = typeof adminPages;
export type AdminPageName = keyof AdminPages;

const navItems = [
  { path: '/admin', key: 'dashboard', icon: '📊' },
  { path: '/admin/categories', key: 'categories', icon: '🏷️' },
  { path: '/admin/bottles', key: 'bottles', icon: '🍾' },
  { path: '/admin/ingredients', key: 'ingredients', icon: '🍋' },
  { path: '/admin/units', key: 'units', icon: '📏' },
  { path: '/admin/cocktails', key: 'cocktails', icon: '🍸' },
  { path: '/admin/menus', key: 'menus', icon: '📋' },
  { path: '/admin/shortages', key: 'shortages', icon: '⚠️' },
  { path: '/admin/settings', key: 'settings', icon: '⚙️' },
  { path: '/admin/api', key: 'api', icon: '📖' },
];

export default function AdminLayout() {
  const { t } = useTranslation();
  const { guard, navigation, question } = useAdminNavigation();
  const { logout } = useAuth();
  const navigate = useNavigate();
  // A password change can rotate this tab's session while the dialog is open.
  const currentLogout = useRef(logout);
  useLayoutEffect(() => {
    currentLogout.current = logout;
  }, [logout]);
  const handleLogout = () =>
    guard.request(() => {
      currentLogout.current();
      void navigate('/login');
    });
  return (
    <NavigationContext.Provider value={navigation}>
      <UnsavedChangesContext.Provider value={guard}>
        <AdminShell onLogout={handleLogout} onReload={guard.reload} />
        <ConfirmDialog
          key={question.id}
          open={question.open}
          title={t(question.local ? 'unsaved.discardTitle' : 'unsaved.title')}
          message={t('unsaved.message')}
          cancelLabel={t('unsaved.stay')}
          confirmLabel={t(question.local ? 'unsaved.discard' : 'unsaved.leave')}
          tone="danger"
          onCancel={() => guard.answer(false)}
          onConfirm={() => guard.answer(true)}
        />
      </UnsavedChangesContext.Provider>
    </NavigationContext.Provider>
  );
}

function AdminShell({ onLogout, onReload }: { onLogout: () => void; onReload: () => void }) {
  const { t } = useTranslation();
  const { siteSettings } = useSiteSettings();
  const location = useLocation();
  const clearBottleFilter = useClearBottleFilter();
  // On small screens the sidebar is a drawer opened by the menu button.
  const {
    isOpen: isSidebarOpen,
    close: closeSidebar,
    closeAndFocusTrigger: closeSidebarAndFocusButton,
    panelId: sidebarId,
    handleKeyDown,
    triggerProps: menuButtonProps,
  } = useDisclosure();
  const sidebarRef = useRef<HTMLElement>(null);
  const { data: shortageList } = useShortages();
  const shortageCount = shortageList?.length ?? 0;

  // The drawer comes before the menu button in the page: move the focus into it,
  // otherwise Tab would go on through the header.
  useEffect(() => {
    if (isSidebarOpen) sidebarRef.current?.querySelector('a')?.focus();
  }, [isSidebarOpen]);

  return (
    <AdminFeedback>
      <div className="min-h-screen bg-canvas text-fg flex" onKeyDown={handleKeyDown}>
        <SkipLink />
        <aside
          ref={sidebarRef}
          id={sidebarId}
          className={cx(
            'fixed inset-y-0 left-0 z-30 w-64 lg:shrink-0 flex flex-col bg-surface border-r border-line',
            'motion-reduce:transition-none lg:translate-x-0 lg:static',
            // A closed drawer is only moved off screen: invisible keeps its links out of the tab order.
            // Opening shows it at once, or focus() would land on a still hidden element;
            // closing hides it only once the slide is over.
            isSidebarOpen
              ? 'translate-x-0 [transition:translate_200ms,visibility_0s]'
              : '-translate-x-full max-lg:invisible [transition:translate_200ms,visibility_0s_200ms]',
          )}
        >
          <div className="px-6 py-5 border-b border-line">
            <Link
              to="/admin"
              // Two lines rather than a cut name: a long site name fits the 16 rem sidebar.
              className="line-clamp-2 break-words font-serif text-[1.375rem] leading-tight font-semibold text-fg"
            >
              {siteSettings.siteIcon && (
                <span aria-hidden="true" className="mr-1">
                  {siteSettings.siteIcon}
                </span>
              )}
              <SiteName />
            </Link>
          </div>
          <nav aria-label={t('nav.admin')} className="flex flex-col py-4">
            {navItems.map((item) => {
              const isActive =
                item.path === '/admin'
                  ? location.pathname === '/admin'
                  : location.pathname.startsWith(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={(event) => {
                    if (isSidebarOpen) closeSidebarAndFocusButton();
                    else closeSidebar();
                    if (item.key === 'bottles') clearBottleFilter?.(event);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  // The active page is marked by a 3 px brass bar, not by a tinted background.
                  className={cx(
                    'flex items-center gap-3 min-h-11 pl-[1.3125rem] pr-6 border-l-3 text-sm transition-colors',
                    isActive
                      ? 'border-accent text-fg font-semibold'
                      : 'border-transparent text-fg-muted font-medium hover:bg-surface-2 hover:text-fg',
                  )}
                >
                  <span aria-hidden="true" className="grayscale-[.3]">
                    {item.icon}
                  </span>
                  <span>{t(`nav.${item.key}`)}</span>
                  {item.key === 'shortages' && shortageCount > 0 && (
                    <span className="ml-auto bg-danger text-canvas text-xs font-bold px-2 py-0.5 rounded-full">
                      {shortageCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
          <AppVersion className="mt-auto px-6 py-4 border-t border-line" />
        </aside>

        {/* Overlay for mobile: a click outside the drawer closes it */}
        {isSidebarOpen && (
          <div
            aria-hidden="true"
            className="fixed inset-0 z-20 bg-black/50 lg:hidden"
            onClick={closeSidebarAndFocusButton}
          />
        )}

        {/* Main content */}
        {/* min-w-0: a flex item is as wide as its content by default, so a wide table would stretch the page */}
        <div className="flex-1 min-w-0 flex flex-col min-h-screen">
          {/* Top bar */}
          <header className="bg-surface border-b border-line px-4 sm:px-6 py-4 flex items-center justify-between">
            <button
              {...menuButtonProps}
              aria-label={t('nav.menu')}
              className="lg:hidden p-2 -m-2 rounded-control text-fg-muted hover:text-fg"
            >
              <svg
                aria-hidden="true"
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>

            <div className="flex items-center gap-2 sm:gap-4 ml-auto">
              {/* Under sm the header only has room for icons: the texts stay for screen readers. */}
              {shortageCount > 0 && (
                <Link
                  to="/admin/shortages"
                  className="flex items-center gap-2 min-h-11 bg-danger/10 text-danger px-3 py-1.5 rounded-control text-sm hover:bg-danger/20 transition-colors"
                >
                  <span aria-hidden="true">⚠️</span>
                  <span aria-hidden="true" className="sm:hidden tabular-nums">
                    {shortageCount}
                  </span>
                  <span className="max-sm:sr-only">
                    {t('dashboard.shortageAlert', { count: shortageCount })}
                  </span>
                </Link>
              )}
              <LanguageSelector />
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center justify-center min-w-11 min-h-11 text-sm text-fg-muted hover:text-fg px-3 py-1.5 rounded-control hover:bg-surface-2 transition-colors"
              >
                <Icon name="logout" className="sm:hidden" />
                <span className="max-sm:sr-only">{t('nav.logout')}</span>
              </button>
            </div>
          </header>

          <UpgradeNoticeBanner />
          <UpdateAvailableBanner onReload={onReload} className="mx-6 mt-4" />

          <main id={MAIN_CONTENT_ID} tabIndex={-1} className="flex-1 p-6">
            {/* The sidebar and header stay when a page fails: the way out is the dashboard */}
            <RouteErrorBoundary
              fullScreen={false}
              backLink={<BackHomeLink to="/admin" label={t('nav.dashboard')} />}
            >
              <Outlet context={adminPages} />
            </RouteErrorBoundary>
          </main>
        </div>
      </div>
    </AdminFeedback>
  );
}
