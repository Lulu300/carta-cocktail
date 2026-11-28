import { Outlet, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import { useSiteSettings } from '../../contexts/SiteSettingsContext';
import LanguageSelector from '../ui/LanguageSelector';
import ThemeToggle from '../ui/ThemeToggle';
import Icon from '../ui/Icon';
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
            // On a phone, the dashboard link of a signed-in admin takes room: a smaller name
            // stays on one line. Two lines rather than a cut name if it is still too long.
            className={cx(
              'min-w-0 line-clamp-2 break-words font-serif leading-tight sm:text-2xl font-semibold',
              user ? 'text-lg' : 'text-[1.375rem]',
            )}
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
                // Under sm, an icon: the site name keeps the room it needs on one line
                className={buttonClasses({
                  variant: 'secondary',
                  size: 'sm',
                  className: 'max-sm:min-w-11 max-sm:min-h-11 max-sm:px-0',
                })}
              >
                <Icon name="dashboard" className="sm:hidden" />
                <span className="max-sm:sr-only">{t('nav.dashboard')}</span>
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
