import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import ClearButton from '../../components/ui/ClearButton';
import Icon from '../../components/ui/Icon';
import { cx } from '../../components/ui/classNames';
import { controlClasses } from '../../components/ui/fieldContext';

interface MenuSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** "4 results" while a search or a filter runs, empty otherwise: at the right end of the field. */
  resultCount: string;
}

/**
 * With large text, a phone leaves fewer rems to the search. Under 13rem the count goes below the
 * field, in the space the toolbar keeps there: a taller toolbar would hide the section titles.
 * Under 6rem the magnifier leaves. Each `clamp` picks one of its two ends: 100% is the width of
 * the field, which no media query knows when the size is set on the page (E-98).
 */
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
          controlClasses,
          // Taller than an admin field: the search leads the menu
          'h-12 pl-[clamp(0.75rem,(100%-6rem)*999,2.5rem)] text-ellipsis [&::-webkit-search-cancel-button]:hidden',
          // Room for a count of three digits, and for the clear button while a search runs
          value || resultCount ? 'pr-[clamp(2.75rem,(100%-13rem)*999,8.5rem)]' : 'pr-4',
        )}
      />
      <Icon
        name="search"
        className="absolute left-3 top-1/2 -translate-y-1/2 size-5 max-w-[clamp(0rem,(100%-6rem)*999,1.25rem)] text-fg-muted"
      />
      {/*
        Not LiveResultCount: this page is in the initial load, whose gzip budget (140 kB,
        ci.yml) the component and its delay would exceed. Same region, no delay. Always
        rendered, so that a screen reader announces its first change. Below the field, it ends a
        little past it: three digits in French are wider than the field of a 320 px phone.
      */}
      <p
        aria-live="polite"
        className="absolute right-0 top-1/2 mt-[clamp(-0.5rem,(13rem-100%)*999,1.5rem)] mr-[clamp(-0.125rem,(100%-13rem)*999,2.75rem)] text-sm/4 whitespace-nowrap text-fg-muted tabular-nums pointer-events-none"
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
