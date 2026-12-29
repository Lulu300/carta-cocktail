import { useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSort } from '../../hooks/useSort';
import { usePagination } from '../../hooks/usePagination';
import { bottles as bottlesApi } from '../../services/api';
import type { Bottle } from '../../types';
import { qk } from '../../queries/keys';
import { useBottleStock } from '../../queries/bottles';
import { useCategories } from '../../queries/categories';
import { useForcedDeleteCrudMutations } from '../../components/admin/useForcedDelete';
import {
  useCatalogUpdate,
  useDeleteRecipeSource,
  useInvalidateQueries,
} from '../../queries/invalidate';
import { groupBottles, isGroup, type BottleGroup } from '../../utils/bottleGrouping';
import Button from '../../components/ui/Button';
import CategoryFilterInput from '../../components/ui/CategoryFilterInput';
import LocationAutocomplete from '../../components/ui/LocationAutocomplete';
import SearchInput from '../../components/ui/SearchInput';
import {
  hasBottleEdits,
  importBottlesReducer,
  selectedBottleFile,
} from '../../components/import/importBottlesReducer';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import ImportBottlesWizard from '../../components/import/ImportBottlesWizard';
import DataTable, { type Column } from '../../components/admin/DataTable';
import { useConfirmDelete } from '../../components/admin/useConfirmDelete';
import { useEntityForm } from '../../components/admin/useEntityForm';
import BottleFormModal from '../../components/admin/bottles/BottleFormModal';
import BottleGroupRow from '../../components/admin/bottles/BottleGroupRow';
import BottleHistoryTable from '../../components/admin/bottles/BottleHistoryTable';
import BottleRow from '../../components/admin/bottles/BottleRow';
import ExportMenu from '../../components/admin/bottles/ExportMenu';
import { toBottleForm, type BottleInput } from '../../components/admin/bottles/bottleForm';
import { useOpenBottleFromLink } from '../../components/admin/bottles/bottleLinks';
import {
  useBottleFilters,
  type ListedBottle,
} from '../../components/admin/bottles/useBottleFilters';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';

// Stock levels feed the shortages and the cocktail availability; the apéritif and
// digestif flags fill the system menus; categories count their bottles.
const BOTTLE_DEPENDENT_KEYS = [qk.shortages, qk.categories, qk.menus, qk.availability];
// An import may also create categories, and so change how many use each type.
const IMPORT_DEPENDENT_KEYS = [...BOTTLE_DEPENDENT_KEYS, qk.categoryTypes];

type BottleListItem = ListedBottle | BottleGroup<ListedBottle>;

// Keep one in-memory session for this page. Closing only the dialog must
// never free a pending confirmation or lose its eventual outcome.
function BottleImportButton({
  open,
  setOpen,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const session = useReducer(importBottlesReducer, { step: 'upload' });
  const file = selectedBottleFile(session[0]);
  const guard = useUnsavedChanges(!!file, file);
  const opener = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!open) opener.current?.focus();
  }, [open]);
  const client = useQueryClient();
  const invalidateQueries = useInvalidateQueries();
  const refreshAfterImport = async (keys: QueryKey[]) => {
    // Invalidation alone reuses a list's initial request, which can predate the import.
    await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
    invalidateQueries(keys);
  };

  const close = () => {
    session[1]({ type: 'dismiss' });
    setOpen(false);
  };
  return (
    <>
      <Button
        variant="secondary"
        onClick={(event) => {
          opener.current = event.currentTarget;
          setOpen(true);
        }}
      >
        {t('bottles.import')}
      </Button>
      {open && (
        <ImportBottlesWizard
          session={[
            session[0],
            (action) => {
              // Only manual changes to the same file supersede consent to leave.
              if (
                action.type === 'edit' &&
                session[0].step === 'resolve' &&
                hasBottleEdits(session[0].draft, action.resolutions)
              )
                guard?.edit();
              session[1](action);
            },
          ]}
          onClose={close}
          onImported={() => refreshAfterImport([qk.bottles, ...IMPORT_DEPENDENT_KEYS])}
          onStockUncertain={() => refreshAfterImport(IMPORT_DEPENDENT_KEYS)}
        />
      )}
    </>
  );
}

export default function BottlesPage() {
  const { t } = useTranslation();
  const confirmDelete = useConfirmDelete();
  const stockQuery = useBottleStock();
  const bottles = stockQuery.data?.bottles;
  const categoriesQuery = useCategories();
  const categories = categoriesQuery.data ?? [];
  const addButton = useRef<HTMLButtonElement>(null);
  const bottleForm = useEntityForm(
    (bottle?: Bottle) => toBottleForm(categories, bottle),
    false,
    addButton,
  );
  const {
    create,
    update,
    remove: deleteBottle,
  } = useForcedDeleteCrudMutations<BottleInput>({
    formErrorFeedback: 'dialog',
    editingId: bottleForm.editing?.id,
    key: qk.bottles,
    api: {
      ...bottlesApi,
      update: useCatalogUpdate(bottlesApi.update, qk.bottles),
      delete: useDeleteRecipeSource(bottlesApi.delete),
    },
    invalidates: BOTTLE_DEPENDENT_KEYS,
    messages: {
      created: 'bottles.created',
      updated: 'bottles.updated',
      deleted: 'bottles.deleted',
    },
  });
  const [importOpen, setImportOpen] = useState(false);
  useOpenBottleFromLink({
    importOpen,
    bottles,
    categories: categoriesQuery.data,
    bottleForm,
  });
  const filters = useBottleFilters(bottles, categoriesQuery.data);
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(new Set());

  const sort = useSort<ListedBottle>(filters.activeBottles);
  const groupedBottles = useMemo(() => groupBottles(sort.sortedItems), [sort.sortedItems]);
  const pagination = usePagination(groupedBottles);
  // Every bottle the filters keep, in the order of the page: the groups of all the pages, then the
  // history. The export takes this very list, so that it cannot hold anything else.
  const listedBottleIds = useMemo(
    () =>
      [
        ...groupedBottles.flatMap((item) => (isGroup(item) ? item.bottles : [item])),
        ...filters.emptyBottles,
      ].map((bottle) => bottle.id),
    [groupedBottles, filters.emptyBottles],
  );

  const handleSubmit = (data: BottleInput, duplicate: boolean) => {
    if (bottleForm.editing) {
      update.mutate({ id: bottleForm.editing.id, data }, { onSuccess: bottleForm.close });
      return;
    }
    // "Save and duplicate" keeps the values for the next bottle, one at a time.
    const onSuccess = duplicate
      ? () => bottleForm.open(undefined, { ...bottleForm.form, quantity: 1 })
      : bottleForm.close;
    create.mutate(data, { onSuccess });
  };

  const handleDelete = async (bottle: Bottle) => {
    const loadImpact = () => bottlesApi.deletionImpact(bottle.id);
    if (await confirmDelete({ kind: 'bottle', name: bottle.name, loadImpact })) {
      await deleteBottle(bottle);
    }
  };

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const rowActions = { onEdit: bottleForm.open, onDelete: handleDelete };

  const renderRow = (item: BottleListItem) =>
    isGroup(item) ? (
      <BottleGroupRow
        group={item}
        expanded={expandedGroups.has(item.key)}
        onToggle={toggleGroup}
        {...rowActions}
      />
    ) : (
      <BottleRow bottle={item} {...rowActions} />
    );

  const columns: Column<BottleListItem>[] = [
    { key: 'name', header: t('bottles.name'), sortable: true },
    { key: 'categoryName', header: t('bottles.category'), sortable: true },
    { key: 'location', header: t('bottles.location'), sortable: true },
    { key: 'capacityMl', header: t('bottles.capacityMl'), sortable: true },
    { key: 'remainingPercent', header: t('bottles.remainingPercent'), sortable: true },
    { key: 'alcoholPercentage', header: t('bottles.alcoholPercentage'), sortable: true },
    { key: 'openedAt', header: t('bottles.openedAt'), sortable: true, secondary: true },
    {
      key: 'purchasePrice',
      header: t('bottles.purchasePrice'),
      sortable: true,
      secondary: true,
    },
    { key: 'actions', header: t('common.actions'), align: 'right' },
  ];

  return (
    <PageContainer width="list">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <PageTitle>{t('bottles.title')}</PageTitle>
        <div className="flex flex-wrap items-center gap-2">
          <BottleImportButton open={importOpen} setOpen={setImportOpen} />
          <ExportMenu
            bottleIds={listedBottleIds}
            stockVersion={stockQuery.data?.version ?? ''}
            refreshStock={async () => !(await stockQuery.refetch()).isError}
          />
          <Button
            ref={addButton}
            onClick={() => bottleForm.open()}
            disabled={categories.length === 0}
            title={categories.length === 0 ? t('bottles.noCategoryHint') : undefined}
          >
            {t('bottles.add')}
          </Button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 mb-4">
        <SearchInput
          value={filters.search}
          onChange={filters.setSearch}
          label={t('bottles.search')}
          className="lg:w-64"
        />
        <CategoryFilterInput
          categories={filters.categories ?? []}
          value={filters.categoryText}
          selectedId={filters.categoryId}
          onChange={filters.setCategory}
          label={t('bottles.filterByCategory')}
          placeholder={t('bottles.filterByCategory')}
          className="lg:w-64"
        />
        <LocationAutocomplete
          value={filters.location}
          onChange={filters.setLocation}
          locations={filters.locations}
          label={t('bottles.filterByLocation')}
          placeholder={t('bottles.filterByLocation')}
          className="lg:w-64"
        />
      </div>

      <h2 className="eyebrow mb-3">
        {t('bottles.activeTitle')} ({filters.activeBottles.length})
      </h2>
      <DataTable
        columns={columns}
        rows={pagination.paginatedItems}
        getRowKey={(item) => (isGroup(item) ? item.key : item.id)}
        renderRow={renderRow}
        sort={sort}
        pagination={pagination}
        isLoading={stockQuery.isPending}
        isError={stockQuery.isError}
        onRetry={() => stockQuery.refetch()}
        emptyLabel={t('common.noResults')}
        isFiltered={filters.isFiltered}
      />
      <BottleHistoryTable bottles={filters.emptyBottles} {...rowActions} />

      <BottleFormModal
        entityForm={bottleForm}
        categories={categories}
        mutation={bottleForm.editing ? update : create}
        onSubmit={handleSubmit}
      />
    </PageContainer>
  );
}
