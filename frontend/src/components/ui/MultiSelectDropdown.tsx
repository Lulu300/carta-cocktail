import { useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useTextCompare } from '../../hooks/useSort';
import { foldSearchText } from '../../utils/cocktailSearch';
import { cx } from './classNames';
import { controlClasses } from './fieldContext';
import Icon from './Icon';
import { useDisclosure } from './useDisclosure';

interface Option {
  value: string;
  label: string;
}

interface MultiSelectDropdownProps {
  options: Option[];
  selected: string[];
  onChange: (selected: string[]) => void;
  placeholder: string;
  className?: string;
}

/**
 * Button that shows a panel with a search field and one checkbox per option.
 * A disclosure, not a listbox: the panel holds real form controls.
 */
export default function MultiSelectDropdown({
  options,
  selected,
  onChange,
  placeholder,
  className = '',
}: MultiSelectDropdownProps) {
  const { t } = useTranslation();
  const compareText = useTextCompare();
  const [filterText, setFilterText] = useState('');
  const { isOpen, panelId, containerRef, handleKeyDown, triggerProps } = useDisclosure(
    useCallback(() => setFilterText(''), []),
  );

  const toggle = (value: string) => {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };

  const visibleOptions = useMemo(() => {
    if (!isOpen) return [];
    const query = foldSearchText(filterText.trim());
    return options
      .filter((opt) => !query || foldSearchText(opt.label).includes(query))
      .sort((a, b) => compareText(a.label, b.label));
  }, [isOpen, filterText, options, compareText]);

  return (
    <div ref={containerRef} onKeyDown={handleKeyDown} className={`relative ${className}`}>
      <button
        {...triggerProps}
        className={cx(controlClasses, 'text-left flex items-center justify-between')}
      >
        {selected.length > 0 ? (
          <span className="text-fg">
            {/* The count alone would lose what the button filters on. */}
            <span className="sr-only">{placeholder}</span>{' '}
            {t('common.selected', { count: selected.length })}
          </span>
        ) : (
          <span className="text-fg-muted">{placeholder}</span>
        )}
        <Icon
          name="chevron-down"
          className={cx(
            'size-4 text-fg-muted transition-transform motion-reduce:transition-none',
            isOpen && 'rotate-180',
          )}
        />
      </button>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1.5">
          {selected.map((val) => {
            const label = options.find((o) => o.value === val)?.label ?? val;
            return (
              <span
                key={val}
                className="inline-flex items-center gap-1 bg-surface-2 text-fg-soft text-xs pl-2 rounded-full"
              >
                {label}
                <button
                  type="button"
                  onClick={() => toggle(val)}
                  aria-label={t('common.removeItem', { name: label })}
                  className="p-1.5 rounded-full hover:text-fg"
                >
                  <Icon name="close" className="size-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {isOpen && (
        <div
          id={panelId}
          role="group"
          aria-label={placeholder}
          className="absolute z-30 mt-1 w-full bg-surface border border-line-strong rounded-control shadow-lg max-h-72 overflow-hidden"
        >
          <div className="p-2 border-b border-line-strong">
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              aria-label={t('common.filterOptions')}
              placeholder={t('common.search')}
              className="w-full bg-surface-2 border border-line-strong rounded-control px-3 py-1.5 text-sm text-fg placeholder:text-fg-muted"
              autoFocus
            />
          </div>
          <div className="overflow-y-auto max-h-56 py-1">
            {visibleOptions.map((opt) => (
              <label
                key={opt.value}
                className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2 cursor-pointer text-sm"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(opt.value)}
                  onChange={() => toggle(opt.value)}
                  className="w-4 h-4 rounded accent-accent"
                />
                <span className="text-fg">{opt.label}</span>
              </label>
            ))}
            {visibleOptions.length === 0 && (
              <div className="px-3 py-2 text-sm text-fg-muted">{t('common.noResults')}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
