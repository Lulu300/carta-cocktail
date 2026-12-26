import { useTranslation } from 'react-i18next';
import type { BottleRowPreview, BottleRowResolution } from '../../types';
import { cx } from '../ui/classNames';
import Select from '../ui/Select';
import type { RowCategories } from './bottleImportResolutions';

interface BottleImportRowsStepProps {
  rows: BottleRowPreview[];
  resolutions: Record<string, BottleRowResolution>;
  categories: RowCategories;
  onChange: (index: string, resolution: BottleRowResolution) => void;
}

/** Bottles of the file: pick each one's category, or skip it. */
export default function BottleImportRowsStep({
  rows,
  resolutions,
  categories,
  onChange,
}: BottleImportRowsStepProps) {
  const { t } = useTranslation();

  // The options go by their position: two existing categories can have the same name
  const pickCategory = (optionIndex: string): BottleRowResolution => {
    const option = optionIndex === '' ? undefined : categories.options[Number(optionIndex)];
    return { action: 'import', ...(option?.choice ?? { categoryName: '' }) };
  };

  return (
    <section>
      <h3 className="eyebrow mb-2">{t('bottles.importWizard.bottlesTitle')}</h3>
      <div className="space-y-2">
        {rows.map((entry, index) => {
          const key = String(index);
          const resolution = resolutions[key];
          const isSkipped = resolution?.action === 'skip';
          // The category the confirmation uses, which may differ from the name the row sends
          const shownCategory = categories.categoryOf(entry.ref.categoryName, resolution);
          const shownIndex = shownCategory ? categories.options.indexOf(shownCategory) : -1;
          const needsCategory = entry.needsCategory && !shownCategory;
          return (
            <div
              key={key}
              className={cx(
                'border rounded-control p-3 space-y-2',
                isSkipped && 'border-line opacity-50',
                !isSkipped && (needsCategory ? 'border-warning/40' : 'border-line'),
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="grow basis-[min-content] max-w-full wrap-break-word text-sm font-medium">
                  {entry.ref.name}
                </span>
                {/* The badges shrink before wrapping below: only a name too long for both takes its
                    own line. The high grow factor gives them their natural width up to max-w-fit
                    (not max-w-max: WebKit 27.2 then keeps the group at its min-content width)
                    before the name gets the rest. */}
                <div className="flex items-center gap-2 grow-9999 basis-[min-content] max-w-fit">
                  <span className="text-xs text-fg-muted">
                    {t('units.ml', { value: entry.ref.capacityMl })}
                  </span>
                  {entry.ref.quantity > 1 && (
                    <span className="bg-surface-2 text-fg-muted text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full">
                      ×{entry.ref.quantity}
                    </span>
                  )}
                  {entry.potentialDuplicates.length > 0 && !isSkipped && (
                    <span className="bg-warning/10 text-warning text-xs px-2 py-0.5 rounded-full">
                      {t('bottles.importWizard.duplicateFlag', {
                        count: entry.potentialDuplicates.length,
                      })}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Select
                  aria-label={t('bottles.category')}
                  value={shownIndex === -1 ? '' : String(shownIndex)}
                  onChange={(e) => onChange(key, pickCategory(e.target.value))}
                  disabled={isSkipped}
                  className="flex-1"
                >
                  <option value="">{t('bottles.importWizard.pickCategory')}</option>
                  {categories.options.map((option, optionIndex) => (
                    <option key={optionIndex} value={String(optionIndex)}>
                      {option.name}
                      {option.isNew ? ` (${t('bottles.importWizard.willCreate')})` : ''}
                    </option>
                  ))}
                </Select>
                <button
                  type="button"
                  aria-pressed={isSkipped}
                  aria-label={
                    isSkipped
                      ? t('bottles.importWizard.unskipRow', { name: entry.ref.name })
                      : t('bottles.importWizard.skipRow', { name: entry.ref.name })
                  }
                  onClick={() =>
                    onChange(
                      key,
                      isSkipped
                        ? { action: 'import', categoryName: entry.ref.categoryName }
                        : { action: 'skip' },
                    )
                  }
                  className={cx(
                    'text-xs px-3 py-1.5 rounded-control transition-colors border',
                    isSkipped
                      ? 'bg-surface-2 text-fg-soft border-line-strong'
                      : 'text-fg-muted border-line hover:border-line-strong',
                  )}
                >
                  {isSkipped ? t('bottles.importWizard.unskip') : t('bottles.importWizard.skip')}
                </button>
              </div>

              {needsCategory && !isSkipped && (
                <p className="text-xs text-warning">{t('bottles.importWizard.categoryRequired')}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
