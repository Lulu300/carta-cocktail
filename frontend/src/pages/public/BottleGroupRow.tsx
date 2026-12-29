import { useTranslation } from 'react-i18next';
import type { BottleGroupEntry } from './useMenuFilter';

const MAX_VISIBLE_LOCATIONS = 3;

// Try natural word breaks before stacking. The count can sit above a location
// and several locations can leave gaps, so compare the individual boxes.
function fitLocations(row: HTMLDivElement | null) {
  if (!row || !window.ResizeObserver) return;
  const [info, locations] = row.children;
  if (!info || !locations) return;
  const labels = info.querySelectorAll('h3, span');
  const fit = () => {
    row.classList.add('compact');
    const end = locations.getBoundingClientRect().right;
    for (const label of labels) {
      const box = label.getBoundingClientRect();
      for (const badge of locations.children) {
        const { left, top, bottom } = badge.getBoundingClientRect();
        if (box.right > end || (box.right > left && box.top < bottom && box.bottom > top)) {
          row.classList.remove('compact');
          return;
        }
      }
    }
  };
  const observe = () => {
    for (const item of [row, locations, ...labels]) observer.observe(item);
  };
  let frame = 0;
  const observer = new ResizeObserver(() => {
    const previous = row.className;
    fit();
    // A layout switch resizes the observed boxes. Resume after this delivery
    // so the browser never has to notify the same row twice in one frame.
    if (row.className !== previous) {
      observer.disconnect();
      frame = requestAnimationFrame(observe);
    }
  });
  fit();
  observe();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    row.classList.remove('compact');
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
    // Reconnect on render as the inventory labels can change with the session.
    <div className="bottle-row" ref={(row) => fitLocations(row)}>
      <div>
        <div>
          <h3>{group.name}</h3>
          {showCount && <span>×{bottleCount}</span>}
        </div>
        <div>
          {hasStrength && <span>{t('units.abv', { value: alcoholPercentage })}</span>}
          {hasStrength && showInventory && <span aria-hidden="true">•</span>}
          {showInventory && <span>{t('units.ml', { value: group.capacityMl })}</span>}
        </div>
      </div>
      {locationCount > 0 && (
        <div>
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
