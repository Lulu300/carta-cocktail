import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useAuth } from '../../contexts/AuthContext';
import { usePublicMenu } from '../../queries/public';
import { useCocktailsAvailability } from '../../queries/cocktails';
import type { PublicMenu } from '../../types';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import Modal from '../../components/ui/Modal';
import Icon, { type IconName } from '../../components/ui/Icon';
import { cx, focusRingClasses } from '../../components/ui/classNames';
import BottleGroupRow from './BottleGroupRow';
import MenuSearchBar from './MenuSearchBar';
import MenuSkeleton from './MenuSkeleton';
import PublicCocktailItem from './PublicCocktailItem';
import PublicErrorState from './PublicErrorState';
import SectionBlock from './SectionBlock';
import SectionNav, { type SectionNavItem } from './SectionNav';
import { isBottleMenu } from '../../utils/menuType';
import { initialViewMode, storeViewModeChoice, type MenuViewMode } from '../../utils/menuViewMode';
import { CARD_GRID, PAGE_CONTAINER, ROW_GRID } from './publicLayout';
import { useMenuFilter, type BottleGroupEntry, type MenuBlock } from './useMenuFilter';
import { useScrollRestoration } from './useScrollRestoration';

export default function MenuPublicPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const { data: menu, error, refetch, isFetching } = usePublicMenu(slug);
  usePageTitle(menu?.name);
  useScrollRestoration(Boolean(menu));

  if (menu) return <MenuContent key={slug} menu={menu} slug={slug} />;
  if (error) {
    return (
      <PublicErrorState
        error={error}
        loadErrorTitle={t('public.menuLoadError')}
        notFound={{ title: t('public.menuNotFound'), linkTo: '/', linkLabel: t('public.backHome') }}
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
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState(initialViewMode);
  const [locationsGroup, setLocationsGroup] = useState<BottleGroupEntry | null>(null);
  const bottleMenu = isBottleMenu(menu);
  const { cocktailBlocks, bottleBlocks, resultCount, hasItems } = useMenuFilter(menu, searchQuery);
  // Stock levels are private: only a signed-in admin sees them on the public page.
  const { data: availabilities } = useCocktailsAvailability({
    enabled: Boolean(user) && !bottleMenu,
  });
  const isSearching = searchQuery.trim() !== '';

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

  const renderNoResults = () => {
    if (!hasItems) return <EmptyState icon="🍸" title={t('public.emptyMenu')} />;
    return (
      <EmptyState
        icon="🔍"
        title={t('public.noResults', { query: searchQuery.trim() })}
        action={
          <Button variant="secondary" onClick={() => setSearchQuery('')}>
            {t('common.clearSearch')}
          </Button>
        }
      />
    );
  };

  return (
    <div className={cx(PAGE_CONTAINER, 'py-8')}>
      <div className="text-center mb-6">
        <h1 className="text-4xl font-bold font-serif text-accent mb-3">{menu.name}</h1>
        {menu.description && <p className="text-fg-muted text-lg">{menu.description}</p>}
      </div>

      <div className="sticky top-[var(--header-h)] z-[5] -mx-(--page-gutter) px-(--page-gutter) py-3 mb-6 bg-canvas/95 backdrop-blur-sm print:hidden">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <MenuSearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={t(
                bottleMenu ? 'public.bottleSearchPlaceholder' : 'public.cocktailSearchPlaceholder',
              )}
            />
          </div>
          {!bottleMenu && <ViewModeToggle value={viewMode} onChange={pickViewMode} />}
        </div>
        {navItems.length >= 2 && <SectionNav items={navItems} />}
      </div>

      {/*
        Not LiveResultCount: this page is in the initial load, whose gzip budget
        (140 kB, ci.yml) the component and its delay would exceed. Same region, no delay.
      */}
      <p className="sr-only" aria-live="polite">
        {isSearching ? t('common.resultCount', { count: resultCount }) : ''}
      </p>

      {resultCount === 0 ? (
        renderNoResults()
      ) : (
        <div className={bottleMenu ? 'space-y-8' : 'space-y-10'}>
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
              className="flex items-center justify-between px-3 py-2 bg-canvas rounded-lg"
            >
              <span className="text-fg-soft">{location.name}</span>
              <span className="text-accent font-medium">{location.count}</span>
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

/** Two icon buttons next to the search: the labels name them for screen readers and on hover. */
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
      className="inline-flex shrink-0 rounded-lg border border-line-strong bg-surface p-1"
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
            'inline-flex items-center justify-center size-10 rounded-md transition-colors',
            focusRingClasses,
            value === mode.value
              ? 'bg-accent text-on-accent'
              : 'text-fg-muted hover:text-fg-strong',
          )}
        >
          <Icon name={mode.icon} />
        </button>
      ))}
    </div>
  );
}
