import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import ClearButton from '../../components/ui/ClearButton';
import Icon from '../../components/ui/Icon';
import { cx, fieldFocusClasses } from '../../components/ui/classNames';

interface MenuSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** "4 results" while a search runs, empty otherwise: shown at the right end of the field. */
  resultCount: string;
}

export default function MenuSearchBar({
  value,
  onChange,
  placeholder,
  resultCount,
}: MenuSearchBarProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cx(
          'w-full h-12 bg-surface-2 border border-line-strong rounded-control pl-10 text-fg placeholder:text-fg-muted transition-colors [&::-webkit-search-cancel-button]:hidden',
          // Room for the count and the clear button while a search runs
          value ? 'pr-32' : 'pr-4',
          fieldFocusClasses,
        )}
      />
      <Icon
        name="search"
        className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-fg-muted"
      />
      {/*
        Not LiveResultCount: this page is in the initial load, whose gzip budget (140 kB,
        ci.yml) the component and its delay would exceed. Same region, no delay. Always
        rendered, so that a screen reader announces its first change.
      */}
      <p
        aria-live="polite"
        className="absolute right-11 top-1/2 -translate-y-1/2 text-sm text-fg-muted tabular-nums pointer-events-none"
      >
        {resultCount}
      </p>
      {value && (
        <ClearButton
          label={t('common.clearSearch')}
          onClick={() => onChange('')}
          fieldRef={inputRef}
          className="right-1.5"
        />
      )}
    </div>
  );
}
