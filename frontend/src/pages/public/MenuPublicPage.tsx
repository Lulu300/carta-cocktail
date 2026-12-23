import { Suspense, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useAuth } from '../../contexts/AuthContext';
import { usePublicMenu } from '../../queries/public';
import { useCocktailsAvailability } from '../../queries/availability';
import type { PublicMenu } from '../../types';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import Modal from '../../components/ui/Modal';
import ToggleSwitch from '../../components/ui/ToggleSwitch';
import Icon, { type IconName } from '../../components/ui/Icon';
import { cx, focusRingClasses } from '../../components/ui/classNames';
import BottleGroupRow from './BottleGroupRow';
import MenuSearchBar from './MenuSearchBar';
import MenuSkeleton from './MenuSkeleton';
import PublicCocktailItem from './PublicCocktailItem';
import NotFoundState from './NotFoundState';
import PublicErrorState from './PublicErrorState';
import SectionBlock from './SectionBlock';
import SectionNav, { type SectionNavItem } from './SectionNav';
import { isBottleMenu } from '../../utils/menuType';
import { initialViewMode, storeViewModeChoice, type MenuViewMode } from '../../utils/menuViewMode';
import { CARD_GRID, PAGE_CONTAINER, ROW_GRID } from './publicLayout';
import { useMenuFilter, type BottleGroupEntry, type MenuBlock } from './useMenuFilter';
import { useMenuSearch, useScrollRestoration, WHOLE_MENU } from './useScrollRestoration';
import { lazyWithAdminMessages } from '../../i18n/lazyWithAdminMessages';

// The admin's preview of an unpublished menu: never in the guests' first load.
const MenuPreviewBanner = lazyWithAdminMessages(
  () => import('../../components/admin/menus/MenuPreviewBanner'),
);

export default function MenuPublicPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const { key } = useLocation();
  const { data: menu, error, refetch, isFetching } = usePublicMenu(slug);
  const notFoundTitle = t('public.menuNotFound');
  usePageTitle(menu === null ? notFoundTitle : menu?.name);
  useScrollRestoration(Boolean(menu));

  if (menu === null) {
    return <NotFoundState title={notFoundTitle} linkTo="/" linkLabel={t('public.backHome')} />;
  }
  if (menu) return <MenuContent key={`${key}:${slug}:${menu.id}`} menu={menu} slug={slug} />;
  if (error) {
    return (
      <PublicErrorState
        loadErrorTitle={t('public.menuLoadError')}
        onRetry={() => refetch()}
        isRetrying={isFetching}
      />
    );
  }
  return <MenuSkeleton />;
}

function MenuContent({ menu, slug }: { menu: PublicMenu; slug: string }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [search, setSearch] = useMenuSearch(menu.id);
  const filterRef = useRef<HTMLButtonElement>(null);
  const [viewMode, setViewMode] = useState(initialViewMode);
  const [locationsGroup, setLocationsGroup] = useState<BottleGroupEntry | null>(null);
  const bottleMenu = isBottleMenu(menu);
  const { cocktailBlocks, bottleBlocks, resultCount, hasItems } = useMenuFilter(
    menu,
    search.query,
    search.availableOnly,
  );
  // Stock levels are private: only a signed-in admin sees them on the public page.
  const { data: availabilities } = useCocktailsAvailability({
    enabled: Boolean(user) && !bottleMenu,
  });
  const query = search.query.trim();
  const isNarrowed = query !== '' || search.availableOnly;

  const pickViewMode = (mode: MenuViewMode) => {
    setViewMode(mode);
    storeViewModeChoice(mode);
  };

  const navItems = useMemo<SectionNavItem[]>(() => {
    const blocks: MenuBlock<unknown>[] = bottleMenu ? bottleBlocks : cocktailBlocks;
    return blocks
      .filter((block) => block.title)
      .map((block) => ({ anchorId: block.anchorId, label: block.title }));
  }, [bottleMenu, bottleBlocks, cocktailBlocks]);

  const showWholeMenu = () => {
    setSearch(WHOLE_MENU);
    // The button leaves with the empty state. The switch, unlike the search field, takes the
    // focus without opening the keyboard of a phone.
    filterRef.current?.focus();
  };

  const renderNoResults = () => {
    if (!hasItems) return <EmptyState icon="🍸" title={t('public.emptyMenu')} />;
    return (
      <EmptyState
        icon="🔍"
        title={
          search.availableOnly && !query
            ? t('public.noneAvailable')
            : t('public.noResults', { query })
        }
        description={query && search.availableOnly ? t('public.availableOnlyHint') : undefined}
        action={
          <Button variant="secondary" onClick={showWholeMenu}>
            {t(search.availableOnly ? 'public.showWholeMenu' : 'common.clearSearch')}
          </Button>
        }
      />
    );
  };

  return (
    <div className={cx(PAGE_CONTAINER, 'py-8')}>
      {user && !menu.isPublic && (
        <Suspense fallback={null}>
          <MenuPreviewBanner />
        </Suspense>
      )}
      <div className="flex flex-col items-center gap-2.5 text-center mb-6">
        <p className="eyebrow max-sm:hidden">{t('public.menuEyebrow')}</p>
        <h1 className="font-serif text-display font-semibold wrap-anywhere">{menu.name}</h1>
        {menu.description && (
          <p className="max-w-[38rem] text-sm sm:text-lead text-fg-soft">{menu.description}</p>
        )}
      </div>

      <div className="sticky top-[var(--header-h)] z-[5] -mx-(--page-gutter) px-(--page-gutter) py-3 mb-6 bg-canvas/95 backdrop-blur-sm print:hidden">
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex-1 min-w-0">
            <MenuSearchBar
              value={search.query}
              onChange={(value) => setSearch({ ...search, query: value })}
              placeholder={t(
                bottleMenu ? 'public.bottleSearchPlaceholder' : 'public.cocktailSearchPlaceholder',
              )}
              resultCount={isNarrowed ? t('common.resultCount', { count: resultCount }) : ''}
            />
          </div>
          {!bottleMenu && <ViewModeToggle value={viewMode} onChange={pickViewMode} />}
        </div>
        {navItems.length >= 2 && <SectionNav items={navItems} />}
      </div>

      {/*
        Under the sticky toolbar, not in it: a second row there would take too much of a phone.
        The count stays in view. The scroll margin brings the focused switch out from under the
        toolbar with its ring. It exceeds the toolbar by the height of the switch, because
        Firefox does not scroll to a control it sees in part.
      */}
      {!bottleMenu && hasItems && (
        <div className="-mt-3 mb-4 print:hidden">
          <ToggleSwitch
            ref={filterRef}
            checked={search.availableOnly}
            onChange={(availableOnly) => setSearch({ ...search, availableOnly })}
            label={t('public.availableOnly')}
            className="min-h-11 scroll-mt-60"
          />
        </div>
      )}

      {resultCount === 0 ? (
        renderNoResults()
      ) : (
        <div className={bottleMenu ? 'space-y-8' : 'space-y-12'}>
          {bottleBlocks.map((block) => (
            <SectionBlock
              key={block.anchorId}
              anchorId={block.anchorId}
              title={block.title}
              kind={block.kind}
              rowsInCard
            >
              {block.items.map((group) => (
                <BottleGroupRow
                  key={group.key}
                  group={group}
                  showInventory={Boolean(user)}
                  onShowLocations={setLocationsGroup}
                />
              ))}
            </SectionBlock>
          ))}
          {cocktailBlocks.map((block) => (
            <SectionBlock
              key={block.anchorId}
              anchorId={block.anchorId}
              title={block.title}
              kind={block.kind}
            >
              <div
                data-testid={`public-cocktails-${viewMode}-view`}
                className={viewMode === 'grid' ? CARD_GRID : ROW_GRID}
              >
                {block.items.map((menuCocktail) => (
                  <PublicCocktailItem
                    key={menuCocktail.id}
                    menuCocktail={menuCocktail}
                    menuSlug={slug}
                    viewMode={viewMode}
                    availability={availabilities?.[menuCocktail.cocktailId]}
                    showAvailability={Boolean(user)}
                  />
                ))}
              </div>
            </SectionBlock>
          ))}
        </div>
      )}

      <Modal
        open={locationsGroup !== null}
        onClose={() => setLocationsGroup(null)}
        title={locationsGroup?.name}
        size="sm"
      >
        <ul className="space-y-2">
          {locationsGroup?.locations.map((location) => (
            <li
              key={location.name}
              className="flex items-center justify-between px-3 py-2 bg-surface-2 rounded-control"
            >
              <span className="text-fg-soft">{location.name}</span>
              <span className="font-semibold tabular-nums">{location.count}</span>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}

const VIEW_MODES: { value: MenuViewMode; labelKey: string; icon: IconName }[] = [
  { value: 'grid', labelKey: 'cocktails.viewGrid', icon: 'view-grid' },
  { value: 'list', labelKey: 'cocktails.viewList', icon: 'view-list' },
];

/**
 * Two icon buttons next to the search: the labels name them for screen readers and on hover.
 * On a phone, only the button of the other view shows: one tap switches.
 */
function ViewModeToggle({
  value,
  onChange,
}: {
  value: MenuViewMode;
  onChange: (mode: MenuViewMode) => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      role="group"
      aria-label={t('public.viewMode')}
      className="inline-flex shrink-0 gap-1 rounded-control border border-line bg-surface-2 p-1"
    >
      {VIEW_MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          onClick={() => onChange(mode.value)}
          aria-pressed={value === mode.value}
          aria-label={t(mode.labelKey)}
          title={t(mode.labelKey)}
          className={cx(
            'inline-flex items-center justify-center size-10 rounded-md transition-colors aria-pressed:max-sm:hidden',
            focusRingClasses,
            value === mode.value ? 'bg-surface text-fg' : 'text-fg-muted hover:text-fg',
          )}
        >
          <Icon name={mode.icon} />
        </button>
      ))}
    </div>
  );
}
