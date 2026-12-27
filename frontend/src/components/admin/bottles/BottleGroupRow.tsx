import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { BottleGroup } from '../../../utils/bottleGrouping';
import { cx } from '../../ui/classNames';
import {
  NUMERIC_CELL_CLASSES,
  SECONDARY_COLUMN_CLASSES,
  TABLE_CELL_CLASSES,
} from '../../ui/tableClasses';
import BottleRow, { BottleUsage, RemainingBar, type BottleActions } from './BottleRow';

interface BottleGroupRowProps extends BottleActions {
  group: BottleGroup;
  /** Kept by the page, so a group stays open across pagination and filters. */
  expanded: boolean;
  onToggle: (groupKey: string) => void;
}

function averageRemaining(group: BottleGroup): number {
  const total = group.bottles.reduce((sum, bottle) => sum + bottle.remainingPercent, 0);
  return Math.round(total / group.bottles.length);
}

/** Where the bottles of a group are, each place once: "Bar · Cellar". */
function groupLocations(group: BottleGroup): string {
  const locations = new Set(group.bottles.map((bottle) => bottle.location).filter(Boolean));
  return [...locations].join(' · ') || '-';
}

/** Row of identical bottles with their count; a click lists each bottle below it. */
export default function BottleGroupRow({
  group,
  expanded,
  onToggle,
  onEdit,
  onDelete,
}: BottleGroupRowProps) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const average = averageRemaining(group);

  return (
    <>
      {/*
        The whole row toggles on click. The button gives it a keyboard target and a
        state for screen readers; its clicks (Enter, Space included) bubble up to the row.
      */}
      <tr className="hover:bg-surface-2 cursor-pointer" onClick={() => onToggle(group.key)}>
        <td className={cx(TABLE_CELL_CLASSES, 'font-medium')}>
          {/*
            Cap to 16rem (18rem with px-4) so an unbreakable name fits inside the 325 px
            table frame on a 375 px phone without inflating the column; keep chevron and
            count badge from shrinking when the name wraps.
          */}
          <button
            type="button"
            aria-expanded={expanded}
            className="flex items-center gap-2 max-w-64 rounded-control text-left"
          >
            <svg
              aria-hidden="true"
              className={cx(
                'w-4 h-4 shrink-0 text-fg-muted transition-transform motion-reduce:transition-none',
                expanded && 'rotate-90',
              )}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
            <span className="min-w-0 wrap-break-word">
              {group.name}
              {/* Only the menu types every bottle of the group is offered on */}
              <BottleUsage
                isApero={group.bottles.every((bottle) => bottle.isApero)}
                isDigestif={group.bottles.every((bottle) => bottle.isDigestif)}
              />
            </span>
            <span className="shrink-0 bg-surface-2 text-fg-muted text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full">
              ×{group.bottles.length}
            </span>
          </button>
        </td>
        <td className={cx(TABLE_CELL_CLASSES, 'text-fg-muted')}>
          {group.category ? localize(group.category) : ''}
        </td>
        <td className={cx(TABLE_CELL_CLASSES, 'text-fg-muted')}>{groupLocations(group)}</td>
        <td className={cx(TABLE_CELL_CLASSES, NUMERIC_CELL_CLASSES)}>
          {t('units.ml', { value: group.capacityMl })}
        </td>
        <td className={cx(TABLE_CELL_CLASSES, 'text-fg-muted')}>
          <RemainingBar percent={average} label={`~${average}%`} />
        </td>
        <td className={cx(TABLE_CELL_CLASSES, NUMERIC_CELL_CLASSES, 'text-fg-muted')}>
          {group.alcoholPercentage !== null
            ? t('units.abv', { value: group.alcoholPercentage })
            : '-'}
        </td>
        <td className={cx(TABLE_CELL_CLASSES, SECONDARY_COLUMN_CLASSES, 'text-fg-muted')}>-</td>
        <td className={cx(TABLE_CELL_CLASSES, SECONDARY_COLUMN_CLASSES, 'text-fg-muted')}>-</td>
        <td className={TABLE_CELL_CLASSES}></td>
      </tr>
      {expanded &&
        group.bottles.map((bottle) => (
          <BottleRow key={bottle.id} bottle={bottle} indented onEdit={onEdit} onDelete={onDelete} />
        ))}
    </>
  );
}
