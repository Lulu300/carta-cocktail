import { useTranslation } from 'react-i18next';
import type { BottleGroupEntry } from './useMenuFilter';

const MAX_VISIBLE_LOCATIONS = 3;

interface BottleGroupRowProps {
  group: BottleGroupEntry;
  /** Bottle count and capacity are inventory details, shown to the admin only. */
  showInventory: boolean;
  onShowLocations: (group: BottleGroupEntry) => void;
}

export default function BottleGroupRow({
  group,
  showInventory,
  onShowLocations,
}: BottleGroupRowProps) {
  const { t } = useTranslation();
  const hasStrength = group.alcoholPercentage !== null;
  const hiddenLocationCount = group.locations.length - MAX_VISIBLE_LOCATIONS;
  const moreLabel = hiddenLocationCount > 0 ? `+${hiddenLocationCount}` : null;

  return (
    <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <h3 className="text-lg font-medium">{group.name}</h3>
          {showInventory && group.count > 1 && (
            <span className="bg-surface-2 text-fg-muted text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full">
              ×{group.count}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-1 text-sm text-fg-muted">
          {hasStrength && <span>{t('units.abv', { value: group.alcoholPercentage })}</span>}
          {hasStrength && showInventory && <span aria-hidden="true">•</span>}
          {showInventory && <span>{t('units.ml', { value: group.capacityMl })}</span>}
        </div>
      </div>
      {group.locations.length > 0 && (
        <div className="flex items-center gap-1 flex-wrap justify-end max-w-xs">
          {group.locations.slice(0, MAX_VISIBLE_LOCATIONS).map((location) => (
            <span
              key={location.name}
              className="bg-surface-2 text-fg-muted text-xs px-2 py-0.5 rounded-full"
            >
              {location.name}
              {group.count > 1 && ` (${location.count})`}
            </span>
          ))}
          {moreLabel && (
            <button
              type="button"
              onClick={() => onShowLocations(group)}
              aria-label={t('public.showAllLocations', {
                label: moreLabel,
                count: group.locations.length,
              })}
              className="text-fg-muted hover:text-fg underline underline-offset-2 text-xs px-1"
            >
              {moreLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
