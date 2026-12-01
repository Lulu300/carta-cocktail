import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { UseQueryResult } from '@tanstack/react-query';
import Spinner from '../../components/ui/Spinner';
import EmptyBottleCount from '../../components/admin/bottles/EmptyBottleCount';
import { useBottles } from '../../queries/bottles';
import { useCategories } from '../../queries/categories';
import { useCocktails } from '../../queries/cocktails';
import { useCocktailsAvailability } from '../../queries/availability';
import { useMenus } from '../../queries/menus';
import { useShortages } from '../../queries/shortages';
import {
  cocktailsWithAvailabilityPath,
  matchesAvailabilityFilter,
} from '../../components/admin/cocktails/availabilityStatus';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';

const VALUE_CLASSES = 'text-3xl font-bold';

/**
 * Value of a stat card: never a misleading 0 while loading or after a failed request.
 * `children` renders once every query it reads has its data.
 */
function StatValue({
  queries,
  children,
}: {
  queries: UseQueryResult<unknown, Error>[];
  children: () => ReactNode;
}) {
  const { t } = useTranslation();

  if (queries.some((query) => query.isError)) {
    return (
      <>
        <div aria-hidden="true" className={`${VALUE_CLASSES} text-fg-muted`}>
          –
        </div>
        <div className="text-xs text-danger">{t('common.error')}</div>
      </>
    );
  }
  if (queries.some((query) => query.isPending)) {
    return (
      <div className={`${VALUE_CLASSES} text-fg-muted`}>
        <Spinner />
      </div>
    );
  }
  return <div className={`${VALUE_CLASSES} text-fg`}>{children()}</div>;
}

/** "4/9", read "4 of 9". */
function Ratio({ count, total }: { count: number; total: number }) {
  const { t } = useTranslation();
  return (
    <>
      <span aria-hidden="true">
        {count}
        <span className="text-lg font-semibold text-fg-muted">/{total}</span>
      </span>
      <span className="sr-only">{t('dashboard.stats.ratio', { count, total })}</span>
    </>
  );
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const categoriesQuery = useCategories();
  const bottlesQuery = useBottles();
  const cocktailsQuery = useCocktails();
  const availabilityQuery = useCocktailsAvailability();
  const menusQuery = useMenus();
  const { data: shortageList } = useShortages();
  const shortageCount = shortageList?.length ?? 0;

  // Each value is read only once StatValue has checked that its queries have data.
  const statCards = [
    {
      label: t('dashboard.stats.categories'),
      icon: '🏷️',
      path: '/admin/categories',
      queries: [categoriesQuery],
      value: () => categoriesQuery.data?.length,
    },
    {
      // An empty bottle stays listed until deleted, but it is no stock.
      label: t('dashboard.stats.bottles'),
      icon: '🍾',
      path: '/admin/bottles',
      queries: [bottlesQuery],
      value: () => {
        const bottles = bottlesQuery.data ?? [];
        const emptyCount = bottles.filter((bottle) => bottle.remainingPercent === 0).length;
        return (
          <>
            {bottles.length - emptyCount}{' '}
            <EmptyBottleCount count={emptyCount} className="text-lg" />
          </>
        );
      },
    },
    {
      label: t('dashboard.stats.availableCocktails'),
      icon: '🍸',
      // The "Can be made" filter of the cocktail list, and its rule.
      path: cocktailsWithAvailabilityPath('available'),
      queries: [cocktailsQuery, availabilityQuery],
      value: () => {
        const cocktails = cocktailsQuery.data ?? [];
        const availability = availabilityQuery.data ?? {};
        const count = cocktails.filter((cocktail) =>
          matchesAvailabilityFilter(availability[cocktail.id], 'available'),
        ).length;
        return <Ratio count={count} total={cocktails.length} />;
      },
    },
    {
      label: t('dashboard.stats.publishedMenus'),
      icon: '📋',
      path: '/admin/menus',
      queries: [menusQuery],
      value: () => {
        const menus = menusQuery.data ?? [];
        const count = menus.filter((menu) => menu.isPublic).length;
        return <Ratio count={count} total={menus.length} />;
      },
    },
  ];

  return (
    <PageContainer width="list">
      <PageTitle className="mb-6">{t('dashboard.title')}</PageTitle>

      {shortageCount > 0 && (
        <Link
          to="/admin/shortages"
          className="block mb-6 bg-danger/10 border border-danger/30 text-danger px-6 py-4 rounded-card hover:bg-danger/20 transition-colors"
        >
          <span aria-hidden="true">⚠️</span>{' '}
          {t('dashboard.shortageAlert', { count: shortageCount })}
        </Link>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card) => (
          <Link
            key={card.path}
            to={card.path}
            className="bg-surface border border-line rounded-card p-6 hover:border-line-strong transition-colors"
          >
            <div aria-hidden="true" className="text-3xl mb-2">
              {card.icon}
            </div>
            <StatValue queries={card.queries}>{card.value}</StatValue>
            <div className="text-sm text-fg-muted mt-1">{card.label}</div>
          </Link>
        ))}
      </div>
    </PageContainer>
  );
}
