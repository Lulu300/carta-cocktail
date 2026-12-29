import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import { useCategoryTypeName } from '../../hooks/useCategoryTypeName';
import { useSort } from '../../hooks/useSort';
import { usePagination } from '../../hooks/usePagination';
import { categories as categoriesApi } from '../../services/api';
import type { CategoryListItem } from '../../types';
import { qk } from '../../queries/keys';
import { useCatalogUpdate, useDeleteRecipeSource } from '../../queries/invalidate';
import { useCategories } from '../../queries/categories';
import { useCategoryTypes } from '../../queries/categoryTypes';
import { useShortages } from '../../queries/shortages';
import { useForcedDeleteCrudMutations } from '../../components/admin/useForcedDelete';
import { getBadgeClasses } from '../../utils/colors';
import { foldSearchText } from '../../utils/foldSearchText';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import SearchInput from '../../components/ui/SearchInput';
import { cx } from '../../components/ui/classNames';
import DataTable, { type Column } from '../../components/admin/DataTable';
import { QueryError } from '../../components/admin/LoadError';
import { useConfirmDelete } from '../../components/admin/useConfirmDelete';
import { useEntityForm } from '../../components/admin/useEntityForm';
import CategoryFormModal from '../../components/admin/categories/CategoryFormModal';
import CategoryTypesManager from '../../components/admin/categories/CategoryTypesManager';
import EmptyBottleCount from '../../components/admin/bottles/EmptyBottleCount';
import { bottlesInCategoryPath } from '../../components/admin/bottles/bottleLinks';
import { toCategoryForm, type CategoryInput } from '../../components/admin/categories/categoryForm';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';

export default function CategoriesPage() {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const { categoryTypeLabel } = useCategoryTypeName();
  const confirmDelete = useConfirmDelete();
  const categoriesQuery = useCategories();
  const typesQuery = useCategoryTypes();
  const categoryTypes = typesQuery.data ?? [];
  const shortagesQuery = useShortages();
  const shortages = shortagesQuery.data;
  const shortCategoryIds = useMemo(
    () => new Set((shortages ?? []).map((shortage) => shortage.category.id)),
    [shortages],
  );
  // Bottles, shortages and availability all depend on the category of a bottle.
  const refreshedKeys = [qk.categoryTypes, qk.bottles, qk.shortages, qk.availability];
  const categoryForm = useEntityForm((category?: CategoryListItem) =>
    toCategoryForm(categoryTypes, category),
  );
  const {
    create,
    update,
    remove: deleteCategory,
  } = useForcedDeleteCrudMutations<CategoryInput>({
    formErrorFeedback: 'dialog',
    editingId: categoryForm.editing?.id,
    key: qk.categories,
    api: {
      create: categoriesApi.create,
      update: useCatalogUpdate(categoriesApi.update, qk.categories),
      delete: useDeleteRecipeSource(categoriesApi.delete),
    },
    invalidates: refreshedKeys,
    messages: {
      created: 'categories.created',
      updated: 'categories.updated',
      deleted: 'categories.deleted',
    },
  });
  const [showTypesManager, setShowTypesManager] = useState(false);
  const [search, setSearch] = useState('');

  const filteredCategories = useMemo(() => {
    const query = foldSearchText(search.trim());
    const categories = categoriesQuery.data ?? [];
    if (!query) return categories;
    return categories.filter((category) => foldSearchText(localize(category)).includes(query));
  }, [categoriesQuery.data, search, localize]);

  const typeLabel = useCallback(
    (category: CategoryListItem) => categoryTypeLabel(category.type, category.categoryType),
    [categoryTypeLabel],
  );
  const sort = useSort<CategoryListItem>(filteredCategories, undefined, 'asc', {
    name: localize,
    type: typeLabel,
  });
  const pagination = usePagination(sort.sortedItems);

  const handleSubmit = (data: CategoryInput) => {
    const options = { onSuccess: categoryForm.close };
    if (categoryForm.editing) update.mutate({ id: categoryForm.editing.id, data }, options);
    else create.mutate(data, options);
  };

  const handleDelete = async (category: CategoryListItem) => {
    const name = localize(category);
    if (await confirmDelete({ kind: 'category', name })) {
      await deleteCategory({ id: category.id, name });
    }
  };

  const columns: Column<CategoryListItem>[] = [
    {
      key: 'name',
      header: t('categories.name'),
      sortable: true,
      render: (category) => (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={bottlesInCategoryPath(category.id)}
            className="font-medium text-fg underline-offset-4 hover:underline"
          >
            {localize(category)}
          </Link>
          {shortCategoryIds.has(category.id) && (
            <Link to="/admin/shortages" className="rounded-full">
              <Badge tone="danger">{t('categories.shortage')}</Badge>
            </Link>
          )}
        </div>
      ),
    },
    {
      key: 'type',
      header: t('categories.type'),
      sortable: true,
      render: (category) => (
        <span
          className={cx(
            'px-2 py-1 rounded-full text-xs font-medium',
            getBadgeClasses(category.categoryType?.color),
          )}
        >
          {typeLabel(category)}
        </span>
      ),
    },
    {
      key: 'desiredStock',
      header: t('categories.desiredStock'),
      sortable: true,
      render: (category) => category.desiredStock,
    },
    {
      key: 'minimumPercent',
      header: t('categories.minimumPercent'),
      sortable: true,
      render: (category) => `${category.minimumPercent}%`,
    },
    {
      // Empty bottles are no stock: counted apart, as on the shortages page.
      key: 'usableBottleCount',
      header: t('categories.bottleCount'),
      sortable: true,
      render: (category) => (
        <>
          {category.usableBottleCount}{' '}
          <EmptyBottleCount count={category._count.bottles - category.usableBottleCount} />
        </>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      render: (category) => (
        <div className="flex items-center justify-end gap-1">
          <IconButton
            icon="edit"
            label={t('common.edit')}
            disabled={!typesQuery.data}
            onClick={() => categoryForm.open(category)}
          />
          <IconButton
            icon="delete"
            label={t('common.delete')}
            variant="danger"
            onClick={() => handleDelete(category)}
          />
        </div>
      ),
    },
  ];

  return (
    <PageContainer width="list">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
        <div className="flex flex-wrap items-center gap-4">
          <PageTitle>{t('categories.title')}</PageTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowTypesManager(true)}
            disabled={!typesQuery.data}
            className="border border-line-strong"
          >
            {t('categoryTypes.manage')}
          </Button>
        </div>
        <Button disabled={!typesQuery.data} onClick={() => categoryForm.open()}>
          {t('categories.add')}
        </Button>
      </div>
      <SearchInput
        value={search}
        onChange={setSearch}
        label={t('categories.search')}
        className="max-w-sm mb-4"
      />
      <QueryError query={typesQuery} label={t('categoryTypes.title')} />
      <QueryError query={shortagesQuery} label={t('nav.shortages')} />
      {categoriesQuery.isRefetchError && (
        <QueryError query={categoriesQuery} label={t('categories.title')} />
      )}
      <div
        role={categoriesQuery.isLoadingError ? 'alert' : undefined}
        aria-label={categoriesQuery.isLoadingError ? t('categories.title') : undefined}
      >
        <DataTable
          columns={columns}
          rows={pagination.paginatedItems}
          getRowKey={(category) => category.id}
          sort={sort}
          pagination={pagination}
          isLoading={categoriesQuery.isPending}
          isError={categoriesQuery.isLoadingError}
          errorLabel={t('categories.title')}
          onRetry={() => categoriesQuery.refetch()}
          emptyLabel={t('common.noResults')}
          isFiltered={search.trim() !== ''}
        />
      </div>
      <CategoryFormModal
        entityForm={categoryForm}
        categoryTypes={categoryTypes}
        mutation={categoryForm.editing ? update : create}
        onSubmit={handleSubmit}
      />
      <CategoryTypesManager
        open={showTypesManager}
        onClose={() => setShowTypesManager(false)}
        categoryTypes={categoryTypes}
      />
    </PageContainer>
  );
}
