import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/classNames';

export type ViewMode = 'grid' | 'list';

const VIEW_MODES: { mode: ViewMode; labelKey: string }[] = [
  { mode: 'grid', labelKey: 'cocktails.viewGrid' },
  { mode: 'list', labelKey: 'cocktails.viewList' },
];

interface ViewModeToggleProps {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
}

export default function ViewModeToggle({ value, onChange }: ViewModeToggleProps) {
  const { t } = useTranslation();

  return (
    <div className="inline-flex gap-1 rounded-control border border-line bg-surface-2 p-1 self-start">
      {VIEW_MODES.map(({ mode, labelKey }) => (
        <button
          key={mode}
          type="button"
          onClick={() => onChange(mode)}
          aria-pressed={value === mode}
          className={cx(
            'rounded-md px-3 py-1.5 text-sm transition-colors',
            // The brass stays for the primary action: the active view is a raised surface.
            value === mode ? 'bg-surface text-fg font-semibold' : 'text-fg-muted hover:text-fg',
          )}
        >
          {t(labelKey)}
        </button>
      ))}
    </div>
  );
}
