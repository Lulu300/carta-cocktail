import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePagination } from '../../hooks/usePagination';
import type { Cocktail } from '../../types';
import ImportCocktailWizard from '../../components/import/ImportCocktailWizard';
import { useExportFailure } from '../../hooks/useExportFailure';
import { exportCocktailsAsZip } from '../../services/exportZip';
import { cocktails as cocktailsApi } from '../../services/api';
import Button from '../../components/ui/Button';
import { buttonClasses } from '../../components/ui/buttonClasses';
import FilterChips from '../../components/ui/FilterChips';
import Icon from '../../components/ui/Icon';
import LiveResultCount from '../../components/ui/LiveResultCount';
import MultiSelectDropdown from '../../components/ui/MultiSelectDropdown';
import Pagination from '../../components/ui/Pagination';
import SearchInput from '../../components/ui/SearchInput';
import Select from '../../components/ui/Select';
import { QueryError } from '../../components/admin/LoadError';
import { useConfirmDelete } from '../../components/admin/useConfirmDelete';
import CocktailCard from '../../components/admin/cocktails/CocktailCard';
import CocktailListItem from '../../components/admin/cocktails/CocktailListItem';
import EveningPlanner from '../../components/admin/cocktails/EveningPlanner';
import { eveningNames } from '../../components/admin/cocktails/eveningNames';
import ViewModeToggle, { type ViewMode } from '../../components/admin/cocktails/ViewModeToggle';
import {
  useCocktailFilters,
  type CocktailSort,
} from '../../components/admin/cocktails/useCocktailFilters';
import { AVAILABILITY_FILTERS } from '../../components/admin/cocktails/availabilityStatus';
import { useSelection } from '../../components/admin/cocktails/useSelection';
import { useCocktails, useDeleteCocktail } from '../../queries/cocktails';
import { useCocktailsAvailability } from '../../queries/availability';
import { useInvalidateQueries } from '../../queries/invalidate';
import { qk } from '../../queries/keys';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';

// An import may create units, categories, bottles and ingredients, which the other
// admin pages and the sidebar shortage badge read from the query cache.
const IMPORT_KEYS = [
  qk.cocktails,
  qk.availability,
  qk.units,
  qk.categories,
  qk.categoryTypes,
  qk.bottles,
  qk.ingredients,
  qk.shortages,
];

function toCocktailSort(value: string): CocktailSort {
  return value === 'servings' ? 'servings' : 'name';
}

export default function CocktailsPage() {
  const { t } = useTranslation();
  const invalidateQueries = useInvalidateQueries();
  const confirmDelete = useConfirmDelete();
  const reportExportFailure = useExportFailure({ batch: true });
  const cocktailsQuery = useCocktails();
  const availabilityQuery = useCocktailsAvailability();
  const remove = useDeleteCocktail();
  const selection = useSelection<number>();
  const [showImport, setShowImport] = useState(false);
  const [selectionMode, setSelectionMode] = useState<'export' | 'evening' | null>(null);
  const [cancelledMode, setCancelledMode] = useState<typeof selectionMode>(null);
  const [isExporting, setIsExporting] = useState(false);
  const pendingExport = useRef<Promise<void> | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  const cocktails = useMemo(() => cocktailsQuery.data ?? [], [cocktailsQuery.data]);
  // Keep the same markers when search or pagination hides a namesake.
  const labels = useMemo(
    () =>
      selectionMode === 'evening'
        ? eveningNames(new Map(cocktails.map(({ id, name }) => [id, name])))
        : null,
    [cocktails, selectionMode],
  );
  const forSelection = (cocktail: Cocktail) => {
    const name = labels?.get(cocktail.id);
    return name && name !== cocktail.name ? { ...cocktail, name } : cocktail;
  };
  const filters = useCocktailFilters(cocktails, availabilityQuery.data);
  const { filteredCocktails } = filters;
  const needsAvailability = filters.partialResults && !availabilityQuery.data;
  const pagination = usePagination(filters.sortedCocktails);
  const availabilityOptions = AVAILABILITY_FILTERS.map((filter) => ({
    value: filter,
    label: t(`cocktails.availabilityFilter.${filter}`),
    count:
      filter === 'all' || !cocktailsQuery.data || filters.partialCounts
        ? undefined
        : filters.countFor(filter),
  }));

  const filteredIds = filteredCocktails.map((cocktail) => cocktail.id);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every(selection.isSelected);

  const handleDelete = async (cocktail: Cocktail) => {
    const loadImpact = () => cocktailsApi.deletionImpact(cocktail.id);
    if (await confirmDelete({ kind: 'cocktail', name: cocktail.name, loadImpact })) {
      remove.mutate(cocktail.id);
    }
  };

  // The wizard does not report whether a recipe was imported, so every close refreshes.
  const handleImportClose = () => {
    setShowImport(false);
    invalidateQueries(IMPORT_KEYS);
  };

  const exitSelectionMode = (cancelled: typeof selectionMode = null) => {
    // A ZIP may still finish downloading after the user starts a different selection.
    pendingExport.current = null;
    setIsExporting(false);
    // Only an explicit cancellation returns focus. A ZIP can finish while the user is elsewhere.
    setCancelledMode(cancelled);
    setSelectionMode(null);
    selection.clear();
  };

  const handleBatchExport = async () => {
    const job = exportCocktailsAsZip([...selection.selected]);
    pendingExport.current = job;
    setIsExporting(true);
    try {
      await job;
      if (pendingExport.current === job) exitSelectionMode();
    } catch (error) {
      if (pendingExport.current !== job) return;
      pendingExport.current = null;
      setIsExporting(false);
      void reportExportFailure(error);
    }
  };

  const renderCocktails = () => {
    if (cocktailsQuery.isLoadingError || (needsAvailability && availabilityQuery.isLoadingError))
      return null;
    if (cocktailsQuery.isPending || needsAvailability)
      return (
        <p role="status" className="text-center py-12 text-fg-muted">
          {t('common.loading')}
        </p>
      );
    if (filteredCocktails.length === 0)
      return filters.partialResults ? null : (
        <div className="text-center py-12 text-fg-muted">{t('common.noResults')}</div>
      );

    const Item = viewMode === 'grid' ? CocktailCard : CocktailListItem;
    return (
      <>
        <div
          data-testid={`cocktails-${viewMode}-view`}
          className={
            viewMode === 'grid'
              ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4'
              : 'bg-surface border border-line rounded-card overflow-hidden'
          }
        >
          {pagination.paginatedItems.map((cocktail) => (
            <Item
              key={cocktail.id}
              cocktail={forSelection(cocktail)}
              availability={availabilityQuery.data?.[cocktail.id]}
              availabilityLoading={availabilityQuery.isFetching}
              selectionMode={selectionMode !== null}
              isSelected={selection.isSelected(cocktail.id)}
              onToggle={selection.toggle}
              onDelete={handleDelete}
            />
          ))}
        </div>
        <div className="mt-4 bg-surface border border-line rounded-card overflow-hidden">
          <Pagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </div>
      </>
    );
  };

  return (
    <PageContainer width="list">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <PageTitle>{t('cocktails.title')}</PageTitle>
        <div className="flex flex-wrap gap-2 items-center">
          {selectionMode ? (
            <>
              <label className="flex items-center gap-2 text-sm text-fg-muted cursor-pointer">
                <input
                  type="checkbox"
                  autoFocus={selectionMode === 'evening'}
                  checked={allFilteredSelected}
                  onChange={(event) => selection.setAll(filteredIds, event.target.checked)}
                  className="size-4 rounded-sm bg-surface-2 border-line-strong accent-accent"
                />
                {t('cocktails.selectAll')}
              </label>
              {selectionMode === 'evening' ? (
                <EveningPlanner
                  cocktails={cocktails
                    .filter(({ id }) => selection.isSelected(id))
                    .map(forSelection)}
                />
              ) : (
                <Button
                  onClick={handleBatchExport}
                  disabled={selection.selected.size === 0}
                  loading={isExporting}
                >
                  {t('cocktails.exportZip', { count: selection.selected.size })}
                </Button>
              )}
              <Button variant="ghost" onClick={() => exitSelectionMode(selectionMode)}>
                {t('common.cancel')}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                autoFocus={cancelledMode === 'evening'}
                onClick={() => setSelectionMode('evening')}
              >
                {t('cocktails.evening.title')}
              </Button>
              {/* Mount a fresh trigger instead of reusing the ZIP button at this position. */}
              <Button
                key="batch-export"
                variant="ghost"
                autoFocus={cancelledMode === 'export'}
                onClick={() => setSelectionMode('export')}
              >
                <Icon name="download" />
                {t('cocktails.batchExport')}
              </Button>
              <Button variant="secondary" onClick={() => setShowImport(true)}>
                {t('cocktails.import')}
              </Button>
              <Link to="/admin/cocktails/new" className={buttonClasses({})}>
                {t('cocktails.add')}
              </Link>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 mb-4 lg:items-center">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <SearchInput
            value={filters.search}
            onChange={filters.setSearch}
            label={t('cocktails.search')}
            className="sm:w-64"
          />
          <MultiSelectDropdown
            options={filters.tagOptions}
            selected={filters.selectedTags}
            onChange={filters.setSelectedTags}
            placeholder={t('cocktails.filterByTags')}
            className="sm:w-64"
          />
          <Select
            aria-label={t('cocktails.sort.label')}
            value={filters.sort}
            onChange={(event) => filters.setSort(toCocktailSort(event.target.value))}
            className="sm:w-56"
          >
            <option value="name">{t('cocktails.sort.name')}</option>
            <option value="servings">{t('cocktails.sort.servings')}</option>
          </Select>
        </div>
        <ViewModeToggle value={viewMode} onChange={setViewMode} />
      </div>
      <div className="mb-4">
        <FilterChips
          label={t('cocktails.availabilityFilter.label')}
          options={availabilityOptions}
          value={filters.availabilityFilter}
          onChange={filters.setAvailabilityFilter}
        />
      </div>

      <QueryError query={availabilityQuery} label={t('cocktails.availabilityFilter.label')} />
      <QueryError query={cocktailsQuery} label={t('cocktails.title')} />
      {filters.partialResults && availabilityQuery.data && (
        <p role="status">{t('cocktails.availabilityFilter.partial')}</p>
      )}
      <LiveResultCount
        count={
          cocktailsQuery.data && !filters.partialResults && filters.isFiltered
            ? filteredCocktails.length
            : null
        }
      />
      {renderCocktails()}

      {showImport && <ImportCocktailWizard onClose={handleImportClose} />}
    </PageContainer>
  );
}
