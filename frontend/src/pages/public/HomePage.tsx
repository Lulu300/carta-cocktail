import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SiteName from '../../components/layout/SiteName';
import { useSiteSettings } from '../../contexts/SiteSettingsContext';
import { usePublicMenus } from '../../queries/public';
import type { MenuSummary } from '../../types';
import EmptyState from '../../components/ui/EmptyState';
import Skeleton from '../../components/ui/Skeleton';
import { cx } from '../../components/ui/classNames';
import PublicErrorState from './PublicErrorState';
import PublicLoading from './PublicLoading';
import { isBottleMenu } from '../../utils/menuType';
import { useScrollRestoration } from './useScrollRestoration';
import { CARD_GRID, PAGE_CONTAINER } from './publicLayout';

const PLACEHOLDER_CARDS = [1, 2, 3, 4];

export default function HomePage() {
  const { t } = useTranslation();
  const { siteSettings } = useSiteSettings();
  const { data: menus, error, refetch, isFetching } = usePublicMenus();
  useScrollRestoration(Boolean(menus));

  const renderMenus = () => {
    if (menus) {
      if (menus.length === 0) return <EmptyState icon="🍸" title={t('home.noMenus')} />;
      return (
        <div className={cx(CARD_GRID, 'auto-rows-fr')}>
          {menus.map((menu) => (
            <MenuCard key={menu.id} menu={menu} />
          ))}
        </div>
      );
    }
    if (error) {
      return (
        <PublicErrorState
          error={error}
          loadErrorTitle={t('home.loadError')}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      );
    }
    return <HomeSkeleton />;
  };

  return (
    <div className={cx(PAGE_CONTAINER, 'py-12')}>
      <div className="flex flex-col items-center gap-3 text-center mb-12">
        <h1 className="font-serif text-display font-semibold">
          {siteSettings.siteIcon && <span className="mr-2">{siteSettings.siteIcon}</span>}
          <SiteName />
        </h1>
        <p className="rules-around text-fg-soft sm:text-[1.0625rem]">{t('home.subtitle')}</p>
      </div>
      {renderMenus()}
    </div>
  );
}

function MenuCard({ menu }: { menu: MenuSummary }) {
  const { t } = useTranslation();
  const countLabel = isBottleMenu(menu)
    ? t('menus.bottleCount', { count: menu._count?.bottles ?? 0 })
    : t('menus.cocktailCount', { count: menu._count?.cocktails ?? 0 });

  return (
    <Link
      to={`/menu/${menu.slug}`}
      // Same hover as a cocktail card: a stronger border and a lift of 2 px.
      className="group flex flex-col gap-2 bg-surface border border-line rounded-card shadow-card p-6 transition duration-200 motion-reduce:transition-none hover:border-line-strong motion-safe:hover:-translate-y-0.5"
    >
      <h2 className="font-serif text-card font-semibold">{menu.name}</h2>
      {menu.description && <p className="text-fg-muted text-sm line-clamp-2">{menu.description}</p>}
      <div className="mt-auto pt-2 flex items-center justify-between">
        <span className="eyebrow">{countLabel}</span>
        <span aria-hidden="true" className="text-accent">
          &rarr;
        </span>
      </div>
    </Link>
  );
}

function HomeSkeleton() {
  return (
    <PublicLoading className={CARD_GRID}>
      {PLACEHOLDER_CARDS.map((card) => (
        <div
          key={card}
          className="bg-surface border border-line rounded-card shadow-card p-6 space-y-3"
        >
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/4" />
        </div>
      ))}
    </PublicLoading>
  );
}
