import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCancelConfirm } from '../../../contexts/ConfirmContext';
import type { MissingExportSources, SourceType } from '../../../types';
import { textLinkClasses } from '../../ui/classNames';

const LINE_KEYS: Record<SourceType, string> = {
  BOTTLE: 'cocktails.exportBlocked.line.BOTTLE',
  CATEGORY: 'cocktails.exportBlocked.line.CATEGORY',
  INGREDIENT: 'cocktails.exportBlocked.line.INGREDIENT',
};

function lineKey(sourceType: string): string {
  return LINE_KEYS[sourceType as SourceType] ?? 'cocktails.exportBlocked.line.unknown';
}

/**
 * The recipe lines that block an export, under the recipe to edit. A row is counted from the first
 * line, in the order of the recipe form, which shows no numbers.
 */
export default function MissingSourcesList({ cocktails }: MissingExportSources) {
  const { t } = useTranslation();
  const cancel = useCancelConfirm();

  return (
    <ul className="space-y-3">
      {cocktails.map(({ id, name, lines }) => (
        <li key={id}>
          <Link to={`/admin/cocktails/${id}`} onClick={cancel} className={textLinkClasses}>
            {name}
          </Link>
          <ul className="mt-1 list-disc pl-5">
            {lines.map(({ line, sourceType, quantity, unitAbbreviation }) => (
              <li key={line}>
                {/* Not named `unit`: i18next hands it to Intl.NumberFormat, which refuses "cl" */}
                {t(lineKey(sourceType), {
                  row: line + 1,
                  quantity,
                  abbreviation: unitAbbreviation,
                })}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
