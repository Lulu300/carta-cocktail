import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import Button from './Button';
import Input from './Input';
import { cx } from './classNames';

interface IconPickerProps {
  value: string;
  onChange: (icon: string) => void;
  onPending?: (text: string) => void;
  initialInput?: string;
}

const commonEmojis = [
  // Citrus
  '🍋',
  '🟡',
  '🍊',
  '🟠',
  // Berries
  '🍒',
  '🍓',
  '🫐',
  '🍇',
  // Tropical fruits
  '🍍',
  '🥭',
  '🥥',
  '🍌',
  '🍑',
  '🍉',
  '🍈',
  '🥝',
  // Pome fruits
  '🍎',
  '🍏',
  '🍐',
  '🍅',
  // Aromatic herbs
  '🌿',
  '🍃',
  '🌱',
  '🪴',
  // Vegetables
  '🥒',
  '🌶️',
  '🫑',
  '🥕',
  '🧅',
  '🧄',
  '🌽',
  // Spices
  '🫚',
  '⭐',
  // Sweeteners and syrups
  '🍯',
  '🧂',
  '🧊',
  '🍬',
  // Dairy
  '🥛',
  '🧈',
  '🥚',
  // Nuts and seeds
  '🥜',
  '🌰',
  // Olives
  '🫒',
  // Flowers and natural garnish
  '🌸',
  '🌺',
  '🌹',
  '🏵️',
  // Other
  '💧',
  '☕',
];

export default function IconPicker({
  value,
  onChange,
  onPending,
  initialInput = '',
}: IconPickerProps) {
  const { t } = useTranslation();
  const [customInput, setCustomInput] = useState(initialInput);
  const updateText = (text: string) => {
    setCustomInput(text);
    onPending?.(text);
  };

  const handleCustomSubmit = () => {
    if (customInput.trim()) {
      onChange(customInput.trim());
      updateText('');
    }
  };

  // The picker sits inside forms: Enter uses the custom emoji instead of submitting the form.
  const handleCustomKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    handleCustomSubmit();
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-fg-muted">{t('iconPicker.hint')}</p>

      <div
        role="group"
        aria-label={t('iconPicker.suggestions')}
        className="grid grid-cols-10 gap-2 max-h-64 overflow-y-auto p-2 bg-surface-2 rounded-control"
      >
        {commonEmojis.map((emoji) => {
          const isSelected = value === emoji;
          // Emojis have no reliable name across screen readers: a generic one says what the button does.
          const label = t('iconPicker.emoji', { emoji });
          return (
            <button
              key={emoji}
              type="button"
              onClick={() => onChange(emoji)}
              aria-pressed={isSelected}
              aria-label={label}
              title={label}
              className={cx(
                'text-2xl p-2 rounded-control border transition-colors',
                isSelected
                  ? 'border-accent bg-surface-2'
                  : 'border-line-strong bg-surface hover:border-fg-muted hover:bg-surface-2',
              )}
            >
              {emoji}
            </button>
          );
        })}
      </div>

      <div className="flex gap-2">
        <Input
          type="text"
          value={customInput}
          onChange={(e) => updateText(e.target.value)}
          onKeyDown={handleCustomKeyDown}
          aria-label={t('iconPicker.customLabel')}
          placeholder={t('iconPicker.customPlaceholder')}
          className="flex-1"
        />
        <Button variant="secondary" onClick={handleCustomSubmit} disabled={!customInput.trim()}>
          {t('iconPicker.useCustom')}
        </Button>
      </div>

      {value && (
        <div className="flex items-center justify-between p-3 bg-surface-2 border border-line rounded-control">
          <div className="flex items-center gap-3">
            <span className="text-3xl">{value}</span>
            <span className="text-sm text-fg-muted">{t('iconPicker.selected')}</span>
          </div>
          <Button variant="danger" size="sm" onClick={() => onChange('')}>
            {t('common.clear')}
          </Button>
        </div>
      )}
    </div>
  );
}
