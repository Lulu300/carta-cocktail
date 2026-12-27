import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { Bottle } from '../../../types';
import { formatDate } from '../../../utils/dates';
import { formatOptionalPrice } from '../../../utils/formatPrice';
import Badge from '../../ui/Badge';
import IconButton from '../../ui/IconButton';
import { cx } from '../../ui/classNames';
import {
  NUMERIC_CELL_CLASSES,
  SECONDARY_COLUMN_CLASSES,
  TABLE_CELL_CLASSES,
} from '../../ui/tableClasses';

export interface BottleActions {
  onEdit: (bottle: Bottle) => void;
  onDelete: (bottle: Bottle) => void;
}

function remainingColor(percent: number): string {
  if (percent > 50) return 'bg-accent';
  if (percent > 20) return 'bg-warning';
  return 'bg-danger';
}

/** Fill level of a bottle (or the average of a group), colored by how full it is. */
export function RemainingBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <div className="w-24 h-2 shrink-0 bg-line-strong rounded-full overflow-hidden">
        <div
          className={cx('h-full rounded-full', remainingColor(percent))}
          style={{ width: `${percent}%` }}
        />
      </div>
      <span className="text-sm tabular-nums">{label}</span>
    </div>
  );
}

/** The menu types a bottle is offered on, under its name: "Aperitif · Digestif". */
export function BottleUsage({ isApero, isDigestif }: Pick<Bottle, 'isApero' | 'isDigestif'>) {
  const { t } = useTranslation();
  const labels = [
    isApero && t('bottles.usageApero'),
    isDigestif && t('bottles.usageDigestif'),
  ].filter(Boolean);
  if (labels.length === 0) return null;
  return <span className="block text-meta font-normal text-fg-muted">{labels.join(' · ')}</span>;
}

export function BottleRowActions({ bottle, onEdit, onDelete }: BottleActions & { bottle: Bottle }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-end gap-1">
      <IconButton icon="edit" label={t('common.edit')} onClick={() => onEdit(bottle)} />
      <IconButton
        icon="delete"
        label={t('common.delete')}
        variant="danger"
        onClick={() => onDelete(bottle)}
      />
    </div>
  );
}

interface BottleRowProps extends BottleActions {
  bottle: Bottle;
  /** A bottle listed under its expanded group. */
  indented?: boolean;
}

/** Row of an available bottle. */
export default function BottleRow({ bottle, indented = false, onEdit, onDelete }: BottleRowProps) {
  const { t, i18n } = useTranslation();
  const localize = useLocalizedName();

  return (
    <tr className={cx('hover:bg-surface-2', indented && 'bg-canvas/30')}>
      <td className={cx('py-3 font-medium', indented ? 'pl-10 pr-4' : 'px-4')}>
        {/* Match the 18rem total cell cap of BottleGroupRow (14.5rem + 3.5rem vs 16rem + 2rem) so opening a group does not shift columns. */}
        <div className={cx('wrap-break-word', indented ? 'max-w-58' : 'max-w-64')}>
          {indented && (
            <span aria-hidden="true" className="text-fg-muted mr-2">
              └
            </span>
          )}
          {bottle.name}
          <BottleUsage isApero={bottle.isApero} isDigestif={bottle.isDigestif} />
        </div>
      </td>
      <td className={cx(TABLE_CELL_CLASSES, 'text-fg-muted')}>
        {bottle.category ? localize(bottle.category) : ''}
      </td>
      <td className={cx(TABLE_CELL_CLASSES, 'text-fg-muted')}>{bottle.location || '-'}</td>
      <td className={cx(TABLE_CELL_CLASSES, NUMERIC_CELL_CLASSES)}>
        {t('units.ml', { value: bottle.capacityMl })}
      </td>
      <td className={TABLE_CELL_CLASSES}>
        <RemainingBar percent={bottle.remainingPercent} label={`${bottle.remainingPercent}%`} />
      </td>
      <td className={cx(TABLE_CELL_CLASSES, NUMERIC_CELL_CLASSES, 'text-fg-muted')}>
        {bottle.alcoholPercentage !== null
          ? t('units.abv', { value: bottle.alcoholPercentage })
          : '-'}
      </td>
      <td className={cx(TABLE_CELL_CLASSES, SECONDARY_COLUMN_CLASSES, 'whitespace-nowrap')}>
        <Badge tone={bottle.openedAt ? 'warning' : 'neutral'}>
          {bottle.openedAt
            ? t('bottles.openedOn', { date: formatDate(bottle.openedAt, i18n.language) })
            : t('bottles.unopened')}
        </Badge>
      </td>
      <td
        className={cx(
          TABLE_CELL_CLASSES,
          NUMERIC_CELL_CLASSES,
          SECONDARY_COLUMN_CLASSES,
          'text-fg-muted',
        )}
      >
        {formatOptionalPrice(bottle.purchasePrice, i18n.language)}
      </td>
      <td className={cx(TABLE_CELL_CLASSES, 'text-right')}>
        <BottleRowActions bottle={bottle} onEdit={onEdit} onDelete={onDelete} />
      </td>
    </tr>
  );
}
