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
  const { alcoholPercentage, count: bottleCount, locations } = group;
  const hasStrength = alcoholPercentage !== null;
  const locationCount = locations.length;
  const moreLabel =
    locationCount > MAX_VISIBLE_LOCATIONS && `+${locationCount - MAX_VISIBLE_LOCATIONS}`;

  return (
    <div className="px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
      {/* Keep locations beside short names. Move them below before breaking a long word. */}
      <div className="grow basis-[min-content] min-w-0">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 text-lg font-medium wrap-break-word">{group.name}</h3>
          {showInventory && bottleCount > 1 && (
            <span className="bg-surface-2 text-fg-muted text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full">
              ×{bottleCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-1 text-sm text-fg-muted">
          {hasStrength && <span>{t('units.abv', { value: alcoholPercentage })}</span>}
          {hasStrength && showInventory && <span aria-hidden="true">•</span>}
          {showInventory && <span>{t('units.ml', { value: group.capacityMl })}</span>}
        </div>
      </div>
      {locationCount > 0 && (
        <div className="flex items-center gap-1 flex-wrap justify-end max-w-xs">
          {locations.slice(0, MAX_VISIBLE_LOCATIONS).map(({ name, count }) => (
            <span
              key={name}
              className="bg-surface-2 text-fg-muted text-xs px-2 py-0.5 rounded-full"
            >
              {name}
              {bottleCount > 1 && ` (${count})`}
            </span>
          ))}
          {moreLabel && (
            <button
              type="button"
              onClick={() => onShowLocations(group)}
              aria-label={t('public.showAllLocations', {
                label: moreLabel,
                count: locationCount,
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
