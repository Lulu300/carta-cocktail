import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Input from '../../components/ui/Input';

const MAX_GLASSES = 999;

function isValidCount(text: string): boolean {
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= MAX_GLASSES;
}

interface GlassCountFieldProps {
  glasses: number;
  /** Only called with a whole number from 1 to the maximum. */
  onChange: (glasses: number) => void;
}

/**
 * How many glasses the guest prepares. The recipe follows each valid number. While the field is
 * empty or invalid it keeps the last one, which comes back when the guest leaves the field.
 */
export default function GlassCountField({ glasses, onChange }: GlassCountFieldProps) {
  const { t } = useTranslation();
  const errorId = useId();
  // As typed, so that the field can be emptied before the next number
  const [draft, setDraft] = useState<string | null>(null);
  const isInvalid = draft !== null && !isValidCount(draft);

  const handleChange = (text: string) => {
    setDraft(text);
    if (isValidCount(text)) onChange(Number(text));
  };

  return (
    // The error stands beside the field: below, its removal on blur would move the Print button
    // away from the pointer before the click ends.
    <div className="flex flex-wrap items-center gap-x-3 text-sm text-fg-muted">
      <label className="flex items-center gap-3">
        {t('public.glassCount')}
        <span className="w-20 print:hidden">
          <Input
            type="number"
            inputMode="numeric"
            min="1"
            max={MAX_GLASSES}
            step="1"
            aria-describedby={isInvalid ? errorId : undefined}
            aria-invalid={isInvalid || undefined}
            value={draft ?? glasses}
            onChange={(event) => handleChange(event.target.value)}
            // Typing 4 over the initial 1 gives 4, not 14, on a phone too
            onFocus={(event) => event.target.select()}
            onBlur={() => setDraft(null)}
            className="min-h-11 tabular-nums"
          />
        </span>
      </label>
      {/* On paper, the number the quantities are for, whatever the field holds */}
      <span className="hidden font-semibold print:inline">{glasses}</span>
      {isInvalid && (
        <p id={errorId} className="text-xs text-danger print:hidden">
          {t('public.invalidGlassCount', { max: MAX_GLASSES })}
        </p>
      )}
    </div>
  );
}
