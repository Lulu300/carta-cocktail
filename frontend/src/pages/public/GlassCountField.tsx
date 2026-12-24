import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Input from '../../components/ui/Input';
import { cx } from '../../components/ui/classNames';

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
    // Leaving the field clears the error, which must not move the button the guest is pressing: it
    // wraps in the row of the field, and its place stays taken under it when a larger text leaves
    // no room beside. Its negative margin, within the gaps, keeps the height of the row.
    // On paper, the label wraps rather than push the number out of the frame of the card.
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 text-sm text-fg-muted print:flex-nowrap print:gap-x-[9pt] print:pe-[4pt]">
      <label className="flex max-w-full shrink-0 flex-wrap items-center gap-3 print:shrink">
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
            // A string: React leaves "04" in the field when it compares it with the number 4
            value={draft ?? String(glasses)}
            onChange={(event) => handleChange(event.target.value)}
            // Selected, so that typing replaces the number, as browsers do on Tab. Not on focus:
            // WebKit then places its caret, which loses the selection.
            onClick={(event) => event.currentTarget.select()}
            onBlur={() => setDraft(null)}
            className="min-h-11 tabular-nums"
          />
        </span>
      </label>
      {/* On paper, the number the quantities are for, whatever the field holds */}
      <span className="hidden font-semibold print:inline">{glasses}</span>
      <p
        id={errorId}
        className={cx(
          '-my-2.5 min-w-min flex-1 text-xs text-danger print:hidden',
          !isInvalid && 'invisible',
        )}
      >
        {t('public.invalidGlassCount', { max: MAX_GLASSES })}
      </p>
    </div>
  );
}
