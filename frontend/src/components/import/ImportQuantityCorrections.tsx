import { useTranslation } from 'react-i18next';
import type { ImportPreviewResponse } from '../../types';
import Alert from '../ui/Alert';
import Field from '../ui/Field';
import Input from '../ui/Input';
import { isValidCorrection, type QuantityCorrections } from './quantityCorrections';

interface ImportQuantityCorrectionsProps {
  lines: ImportPreviewResponse['negativeQuantities'];
  corrections: QuantityCorrections;
  onCorrect: (line: number, value: string) => void;
}

/** One input per line of the file whose quantity is negative. */
export default function ImportQuantityCorrections({
  lines,
  corrections,
  onCorrect,
}: ImportQuantityCorrectionsProps) {
  const { t } = useTranslation();
  if (lines.length === 0) return null;
  return (
    <section className="space-y-2">
      <Alert tone="warning">{t('cocktails.importWizard.negativeQuantities')}</Alert>
      {lines.map(({ line, sourceName, quantity, unitAbbreviation }) => {
        // Never `unit`: i18next hands every variable to Intl.NumberFormat as an option.
        const values = {
          row: line + 1,
          name: sourceName,
          abbreviation: unitAbbreviation,
          quantity,
        };
        const fileValue = t('cocktails.importWizard.fileQuantity', values);
        const valid = isValidCorrection(corrections[line]);
        return (
          <Field
            key={line}
            label={t(
              unitAbbreviation
                ? 'cocktails.importWizard.correctedQuantityWithUnit'
                : 'cocktails.importWizard.correctedQuantity',
              values,
            )}
            hint={valid ? fileValue : undefined}
            error={
              valid ? undefined : `${fileValue} ${t('cocktails.importWizard.enterZeroOrMore')}`
            }
          >
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={corrections[line] ?? ''}
              onChange={(event) => onCorrect(line, event.target.value)}
            />
          </Field>
        );
      })}
    </section>
  );
}
