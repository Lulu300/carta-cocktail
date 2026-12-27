import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { Bottle } from '../../../types';
import { formatOptionalPrice } from '../../../utils/formatPrice';
import { cx } from '../../ui/classNames';
import ScrollableTable from '../../ui/ScrollableTable';
import {
  NUMERIC_CELL_CLASSES,
  TABLE_CELL_CLASSES,
  TABLE_HEADER_CLASSES,
} from '../../ui/tableClasses';
import { BottleRowActions, type BottleActions } from './BottleRow';

interface BottleHistoryTableProps extends BottleActions {
  /** The empty bottles. */
  bottles: Bottle[];
}

/** Collapsed list of the empty bottles, kept for their history. */
export default function BottleHistoryTable({ bottles, onEdit, onDelete }: BottleHistoryTableProps) {
  const { t, i18n } = useTranslation();
  const localize = useLocalizedName();
  const [isOpen, setIsOpen] = useState(false);

  if (bottles.length === 0) return null;

  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="flex items-center gap-2 text-fg-muted hover:text-fg transition-colors mb-3"
      >
        <svg
          aria-hidden="true"
          className={cx(
            'w-4 h-4 transition-transform motion-reduce:transition-none',
            isOpen && 'rotate-90',
          )}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
        <span className="text-sm font-semibold uppercase tracking-wider">
          {t('bottles.historyTitle')} ({bottles.length})
        </span>
      </button>
      {isOpen && (
        <div className="bg-surface border border-line rounded-card overflow-hidden opacity-60">
          <ScrollableTable>
            <table className="w-full">
              <thead className="bg-surface-2">
                <tr>
                  <th className={cx(TABLE_HEADER_CLASSES, 'text-left')}>{t('bottles.name')}</th>
                  <th className={cx(TABLE_HEADER_CLASSES, 'text-left')}>{t('bottles.category')}</th>
                  <th className={cx(TABLE_HEADER_CLASSES, 'text-left')}>
                    {t('bottles.capacityMl')}
                  </th>
                  <th className={cx(TABLE_HEADER_CLASSES, 'text-left')}>
                    {t('bottles.purchasePrice')}
                  </th>
                  <th className={cx(TABLE_HEADER_CLASSES, 'text-right')}>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-fg-muted">
                {bottles.map((bottle) => (
                  <tr key={bottle.id} className="hover:bg-surface-2">
                    <td className={cx(TABLE_CELL_CLASSES, 'font-medium')}>
                      {/* Cap to 16rem on phones (18rem with px-4) and 28rem from sm up so a long unbroken name fits without forcing horizontal scroll at 1280 px. */}
                      <div className="max-w-64 sm:max-w-md wrap-break-word">{bottle.name}</div>
                    </td>
                    <td className={TABLE_CELL_CLASSES}>
                      {bottle.category ? localize(bottle.category) : ''}
                    </td>
                    <td className={cx(TABLE_CELL_CLASSES, NUMERIC_CELL_CLASSES)}>
                      {t('units.ml', { value: bottle.capacityMl })}
                    </td>
                    <td className={cx(TABLE_CELL_CLASSES, NUMERIC_CELL_CLASSES)}>
                      {formatOptionalPrice(bottle.purchasePrice, i18n.language)}
                    </td>
                    <td className={cx(TABLE_CELL_CLASSES, 'text-right')}>
                      <BottleRowActions bottle={bottle} onEdit={onEdit} onDelete={onDelete} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableTable>
        </div>
      )}
    </div>
  );
}
