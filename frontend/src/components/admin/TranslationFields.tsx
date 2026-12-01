import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../ui/classNames';
import Field from '../ui/Field';
import Input from '../ui/Input';
import { CONTENT_LANGUAGE_NAMES } from '../../utils/localization';
import type { TranslationForm } from '../../utils/translations';

interface TranslationFieldsProps {
  value: TranslationForm;
  onChange: (value: TranslationForm) => void;
  /** Shown in empty fields, usually the base name the entity falls back to. */
  placeholder?: string;
  defaultOpen?: boolean;
  /** Names the fields when a form has several sets of them (a unit's name, plural, abbreviation). */
  label?: string;
}

/** Collapsible French and English names of an entity. */
export default function TranslationFields({
  value,
  onChange,
  placeholder,
  defaultOpen = false,
  label,
}: TranslationFieldsProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const panelId = useId();
  const toggleId = useId();
  const placeholderText = placeholder || '...';

  return (
    <div className="border border-line-strong rounded-control p-3 space-y-2">
      <button
        id={toggleId}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-controls={panelId}
        className="text-sm text-fg-muted flex items-center gap-2 w-full text-left"
      >
        <svg
          aria-hidden="true"
          className={cx(
            'w-3 h-3 transition-transform motion-reduce:transition-none',
            isOpen && 'rotate-90',
          )}
          fill="currentColor"
          viewBox="0 0 20 20"
        >
          <path d="M6 6L14 10L6 14V6Z" />
        </svg>
        {label ?? t('common.translations')}
      </button>
      {isOpen && (
        // Named after the button: a form with several sets of fields tells their "Français" apart
        <div id={panelId} role="group" aria-labelledby={toggleId} className="space-y-2 pt-1">
          <Field label={CONTENT_LANGUAGE_NAMES.fr}>
            <Input
              value={value.fr}
              onChange={(event) => onChange({ ...value, fr: event.target.value })}
              placeholder={placeholderText}
            />
          </Field>
          <Field label={CONTENT_LANGUAGE_NAMES.en}>
            <Input
              value={value.en}
              onChange={(event) => onChange({ ...value, en: event.target.value })}
              placeholder={placeholderText}
            />
          </Field>
        </div>
      )}
    </div>
  );
}
