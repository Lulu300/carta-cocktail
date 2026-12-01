import { cx } from './classNames';

export interface FilterChipOption<T extends string> {
  value: T;
  label: string;
  /** Items in this filter, shown after the label. */
  count?: number;
}

interface FilterChipsProps<T extends string> {
  /** Names the group for screen readers. */
  label: string;
  options: FilterChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

/** A row of mutually exclusive filters, each a toggle button with its count. */
export default function FilterChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: FilterChipsProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={cx(
            'px-3 py-1.5 rounded-control text-sm transition-colors motion-reduce:transition-none border',
            value === option.value
              ? 'bg-surface-2 text-fg border-accent'
              : 'text-fg-muted border-line-strong hover:border-fg-muted',
          )}
        >
          {option.label}
          {/* The space keeps the count apart in the accessible name: "Low stock (2)". */}
          {option.count !== undefined && (
            <>
              {' '}
              <span className="text-xs tabular-nums">({option.count})</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
