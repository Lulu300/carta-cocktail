import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import { useTextCompare } from '../../hooks/useSort';
import type { Category } from '../../types';
import { foldSearchText } from '../../utils/cocktailSearch';
import ClearButton from './ClearButton';
import ComboboxListbox from './ComboboxListbox';
import Input from './Input';
import { cx } from './classNames';
import { useComboboxKeyboard } from './useComboboxKeyboard';

interface CategoryFilterInputProps {
  categories: Category[];
  value: string;
  selectedId: number | null;
  onChange: (text: string, selectedId: number | null) => void;
  /** Accessible name of the field, which has no visible label. */
  label: string;
  placeholder: string;
  className?: string;
}

export default function CategoryFilterInput({
  categories,
  value,
  selectedId,
  onChange,
  label,
  placeholder,
  className = '',
}: CategoryFilterInputProps) {
  const { t, i18n } = useTranslation();
  const localize = useLocalizedName();
  const compareText = useTextCompare();
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const matchingCategories = useMemo(() => {
    const query = foldSearchText(value.trim());
    if (!query || selectedId !== null) return [];
    return categories
      .filter((c) => foldSearchText(localize(c)).includes(query))
      .sort((a, b) => compareText(localize(a), localize(b)));
  }, [categories, value, selectedId, localize, compareText]);
  const isListShown = focused && matchingCategories.length > 0;

  const handleTextChange = (text: string) => {
    onChange(text, null);
    setFocused(true);
  };

  const handleSelect = (cat: Category) => {
    onChange(localize(cat), cat.id);
    setFocused(false);
  };

  const combobox = useComboboxKeyboard({
    options: matchingCategories,
    // A language change can put another category at the highlighted index.
    query: `${i18n.language}:${value}`,
    isOpen: isListShown,
    onOpen: () => setFocused(true),
    onClose: () => setFocused(false),
    onSelect: handleSelect,
  });

  return (
    <div className={`relative ${className}`}>
      <Input
        {...combobox.inputProps}
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => handleTextChange(e.target.value)}
        onFocus={() => setFocused(true)}
        aria-label={label}
        placeholder={placeholder}
        // The important flag (!) beats the field's default border colour.
        className={cx('text-sm pr-10', selectedId !== null && 'border-accent!')}
      />
      {value && (
        <ClearButton
          label={t('common.clear')}
          onClick={() => onChange('', null)}
          fieldRef={inputRef}
          className="right-1"
        />
      )}
      {isListShown && (
        <ComboboxListbox
          combobox={combobox}
          options={matchingCategories}
          getKey={(cat) => cat.id}
          getLabel={localize}
          onSelect={handleSelect}
          className="max-h-60"
        />
      )}
    </div>
  );
}
