import { Outlet, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import { useSiteSettings } from '../../contexts/SiteSettingsContext';
import LanguageSelector from '../ui/LanguageSelector';
import ThemeToggle from '../ui/ThemeToggle';
import SiteName from './SiteName';
import SkipLink, { MAIN_CONTENT_ID } from './SkipLink';
import { outsideFrameTarget } from '../../utils/frame';
import { buttonClasses } from '../ui/buttonClasses';
import { cx } from '../ui/classNames';
import { PAGE_GUTTER } from '../../pages/public/publicLayout';

/**
 * `--header-h` is the height of the sticky header: the menu toolbar sticks right
 * below it, and the section anchors leave room for both.
 */
export default function PublicLayout() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { siteSettings } = useSiteSettings();

  return (
    <div className="[--header-h:3.5rem] sm:[--header-h:4rem] min-h-screen flex flex-col bg-canvas text-fg">
      <SkipLink />
      <header
        className={cx(
          'h-[var(--header-h)] bg-surface border-b border-line sticky top-0 z-10',
          PAGE_GUTTER,
        )}
      >
        <nav aria-label={t('nav.main')} className="h-full flex items-center justify-between gap-3">
          <Link
            to="/"
            // Two lines on a phone rather than a cut name: the header has room for them.
            className="min-w-0 line-clamp-2 break-words font-serif text-[1.375rem] leading-tight sm:text-2xl font-semibold"
          >
            {siteSettings.siteIcon && (
              <span aria-hidden="true" className="mr-1">
                {siteSettings.siteIcon}
              </span>
            )}
            <SiteName />
          </Link>
          <div className="flex items-center gap-1 sm:gap-3 shrink-0">
            <ThemeToggle />
            <LanguageSelector compact />
            {user && (
              <Link
                to="/admin"
                target={outsideFrameTarget()}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                {t('nav.dashboard')}
              </Link>
            )}
          </div>
        </nav>
      </header>
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="flex-1">
        <Outlet />
      </main>
      {/* Guests come for the menu: the admin sign-in link stays discreet, down here. */}
      <footer
        className={cx(
          'border-t border-line py-6 flex items-center justify-between gap-3 text-sm text-fg-muted print:hidden',
          PAGE_GUTTER,
        )}
      >
        <span className="min-w-0 truncate">
          <SiteName />
        </span>
        {!user && (
          <Link
            to="/login"
            target={outsideFrameTarget()}
            className="shrink-0 hover:text-fg transition-colors"
          >
            {t('nav.login')}
          </Link>
        )}
      </footer>
    </div>
  );
}
