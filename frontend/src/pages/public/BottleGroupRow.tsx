import { useTranslation } from 'react-i18next';
import type { BottleGroupEntry } from './useMenuFilter';

const MAX_VISIBLE_LOCATIONS = 3;

// The count can sit above a shorter strip of locations when the inventory wraps.
// Measure only boxes whose sizes are independent of the count's line break.
function fitCount(locations: HTMLDivElement | null) {
  if (!locations || !window.ResizeObserver) return;
  const info = locations.previousElementSibling as HTMLDivElement;
  const [title, details] = info.children;
  const [name, count] = title?.children ?? [];
  if (!name || !count || !details) return;
  const observer = new ResizeObserver(() => {
    count.classList.toggle(
      'above-locations',
      locations.offsetLeft > info.offsetLeft &&
        details.clientHeight > Math.max(locations.clientHeight, name.clientHeight),
    );
  });
  observer.observe(name);
  observer.observe(details);
  observer.observe(locations);
  return () => {
    observer.disconnect();
    count.classList.remove('above-locations');
  };
}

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
  const showCount = showInventory && bottleCount > 1;
  const moreLabel =
    locationCount > MAX_VISIBLE_LOCATIONS && `+${locationCount - MAX_VISIBLE_LOCATIONS}`;

  return (
    <div className="bottle-row">
      <div>
        <div>
          <h3 className="min-w-0 text-lg font-medium wrap-break-word">{group.name}</h3>
          {showCount && <span>×{bottleCount}</span>}
        </div>
        <div>
          {hasStrength && <span>{t('units.abv', { value: alcoholPercentage })}</span>}
          {hasStrength && showInventory && <span aria-hidden="true">•</span>}
          {showInventory && <span>{t('units.ml', { value: group.capacityMl })}</span>}
        </div>
      </div>
      {locationCount > 0 && (
        <div ref={showCount ? fitCount : undefined}>
          {locations.slice(0, MAX_VISIBLE_LOCATIONS).map(({ name, count }) => (
            <span key={name}>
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
            >
              {moreLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
