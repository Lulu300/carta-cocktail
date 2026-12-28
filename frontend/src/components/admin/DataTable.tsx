import { Fragment, type Key, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../ui/classNames';
import LiveResultCount from '../ui/LiveResultCount';
import Pagination from '../ui/Pagination';
import ScrollableTable from '../ui/ScrollableTable';
import Skeleton from '../ui/Skeleton';
import SortableHeader from '../ui/SortableHeader';
import {
  SECONDARY_COLUMN_CLASSES,
  TABLE_CELL_CLASSES,
  TABLE_HEADER_CLASSES,
} from '../ui/tableClasses';
import LoadError from './LoadError';

export interface Column<T> {
  key: string;
  header: string;
  /** Sorts on `key`, which may be a nested path such as `_count.bottles`. */
  sortable?: boolean;
  align?: 'left' | 'right';
  /** Extra classes of the cells, e.g. to mute a secondary column. */
  className?: string;
  /** Hidden on narrower screens (SECONDARY_COLUMN_CLASSES); a `renderRow` hides its own cells. */
  secondary?: boolean;
  /** Content of the cell; unused when the table renders its rows with `renderRow`. */
  render?: (row: T) => ReactNode;
}

/** The part of `useSort` the table needs. */
interface SortState {
  sortKey: string | null;
  sortDirection: 'asc' | 'desc';
  toggleSort: (key: string) => void;
}

/** The part of `usePagination` the table needs. */
interface PaginationState {
  page: number;
  pageSize: number;
  totalPages: number;
  totalItems: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  /** The rows of the current page. */
  rows: T[];
  getRowKey: (row: T) => Key;
  sort: SortState;
  pagination: PaginationState;
  /**
   * Renders the `<tr>` elements of a row, for rows that are not one line per
   * item (e.g. a group that expands into sub-rows). Each column's `render` is
   * used otherwise.
   */
  renderRow?: (row: T) => ReactNode;
  isLoading: boolean;
  /** A failed load shows an error with a retry button instead of the empty label. */
  isError: boolean;
  errorLabel?: string;
  onRetry: () => void;
  emptyLabel: string;
  /** True while a search or filter narrows the rows: their number is then announced to screen readers. */
  isFiltered: boolean;
}

const SKELETON_ROWS = 3;

function alignClass(align: Column<unknown>['align']) {
  return align === 'right' ? 'text-right' : 'text-left';
}

function visibilityClass({ secondary }: { secondary?: boolean }) {
  return secondary ? SECONDARY_COLUMN_CLASSES : undefined;
}

/** Sortable, paginated admin table that never shows its empty label before the data is there. */
export default function DataTable<T>({
  columns,
  rows,
  getRowKey,
  sort,
  pagination,
  renderRow,
  isLoading,
  isError,
  errorLabel,
  onRetry,
  emptyLabel,
  isFiltered,
}: DataTableProps<T>) {
  const { t } = useTranslation();
  const isEmpty = !isLoading && !isError && rows.length === 0;
  const announcedCount = isFiltered && !isLoading && !isError ? pagination.totalItems : null;

  const renderCells = (row: T) => (
    <tr className="hover:bg-surface-2">
      {columns.map((column) => (
        <td
          key={column.key}
          className={cx(
            TABLE_CELL_CLASSES,
            alignClass(column.align),
            visibilityClass(column),
            column.className,
          )}
        >
          {column.render?.(row)}
        </td>
      ))}
    </tr>
  );

  return (
    <div className="bg-surface border border-line rounded-card overflow-hidden">
      <ScrollableTable>
        <table className="w-full">
          <thead className="bg-surface-2">
            <tr>
              {columns.map((column) =>
                column.sortable ? (
                  <SortableHeader
                    key={column.key}
                    label={column.header}
                    sortKey={column.key}
                    currentSortKey={sort.sortKey}
                    sortDirection={sort.sortDirection}
                    onSort={sort.toggleSort}
                    className={visibilityClass(column)}
                  />
                ) : (
                  <th
                    key={column.key}
                    className={cx(
                      TABLE_HEADER_CLASSES,
                      alignClass(column.align),
                      visibilityClass(column),
                    )}
                  >
                    {column.header}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {isLoading
              ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
                  <tr key={index}>
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cx(TABLE_CELL_CLASSES, visibilityClass(column))}
                      >
                        <Skeleton className="h-4" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => (
                  <Fragment key={getRowKey(row)}>{(renderRow ?? renderCells)(row)}</Fragment>
                ))}
          </tbody>
        </table>
      </ScrollableTable>
      {isLoading && (
        <p role="status" className="sr-only">
          {t('common.loading')}
        </p>
      )}
      {isError && <LoadError onRetry={onRetry} label={errorLabel} />}
      {isEmpty && <div className="text-center py-8 text-fg-muted">{emptyLabel}</div>}
      <LiveResultCount count={announcedCount} />
      <Pagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        pageSize={pagination.pageSize}
        totalItems={pagination.totalItems}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
      />
    </div>
  );
}
