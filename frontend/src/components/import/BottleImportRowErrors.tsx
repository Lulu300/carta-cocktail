import { useTranslation } from 'react-i18next';
import type { BottleImportRowError, BottleImportRowWarning } from '../../types';
import { datePattern, isoDatePattern } from '../../utils/dates';
import Alert from '../ui/Alert';

// Codes and sources this version can name. A newer backend may send others:
// they get a generic reason, or the raw source, rather than an i18n key.
const KNOWN_ERROR_CODES: readonly string[] = [
  'required',
  'outOfRange',
  'invalidDate',
  'invalidNumber',
  'malformedQuotes',
];
const KNOWN_WARNING_CODES: readonly string[] = ['lineBreak'];
// The only warning about a value the import leaves out: the others are imported as they are
const UNREADABLE_TRANSLATIONS = 'unreadableTranslations';
const KNOWN_SOURCES: readonly string[] = ['bottles', 'categories'];
// Columns of the file with a label; any other column keeps the name the file gives it
const KNOWN_FIELDS: readonly string[] = [
  'name',
  'categoryName',
  'categoryType',
  'capacityMl',
  'quantity',
  'remainingPercent',
  'alcoholPercentage',
  'purchasePrice',
  'location',
  'openedAt',
  'isApero',
  'isDigestif',
  'type',
  'desiredStock',
  'minimumPercent',
  'nameTranslations',
];

/** A row error or warning: the code is any string, a newer backend may send codes this version cannot name. */
interface RowIssue {
  source: string;
  line: number;
  field: string;
  column?: number;
  code: string;
  // Not on every issue
  rowName?: string;
  languages?: string[];
  value?: string;
  min?: number;
  max?: number;
}

// A warning is not an alert: the rows are imported, nothing interrupts the admin
const TONES = { error: 'danger', warning: 'warning' } as const;

interface RowIssuesProps {
  issues: RowIssue[];
  tone: keyof typeof TONES;
  title: string;
  hint?: string;
  reason: (issue: RowIssue, field: string) => string;
}

/** Rows of the file located by source and line, each with its field and reason. */
function RowIssues({ issues, tone, title, hint, reason }: RowIssuesProps) {
  const { t } = useTranslation();
  if (issues.length === 0) return null;

  const fieldKey = (field: string) => `bottles.importWizard.rowErrors.field.${field}`;
  const sourceLabel = (source: string) =>
    KNOWN_SOURCES.includes(source) ? t(`bottles.importWizard.rowErrors.source.${source}`) : source;
  // A cell past the last named column has no name: its number stands for it
  const fieldLabel = ({ field, column }: RowIssue) => {
    if (KNOWN_FIELDS.includes(field)) return t(fieldKey(field));
    if (field || column === undefined) return field;
    return t('bottles.importWizard.rowErrors.column', { number: column });
  };
  const position = ({ source, line, rowName }: RowIssue) =>
    rowName
      ? t('bottles.importWizard.rowErrors.positionNamed', {
          source: sourceLabel(source),
          line,
          name: rowName,
        })
      : t('bottles.importWizard.rowErrors.position', { source: sourceLabel(source), line });

  return (
    <Alert tone={TONES[tone]} title={title}>
      {hint && <p className="text-xs">{hint}</p>}
      {/* A name or a language of the file may be a single long word */}
      <ul className="space-y-1 text-xs wrap-anywhere">
        {issues.map((issue, index) => (
          // By position: bottles.json and categories.csv of one archive both number categories, so
          // two issues can have the same source, line, field and code. The list never changes order.
          <li key={index}>
            <span className="font-medium">{position(issue)}</span>{' '}
            <span>{reason(issue, fieldLabel(issue))}</span>
          </li>
        ))}
      </ul>
    </Alert>
  );
}

/** A row with several invalid values has an error for each: the admin counts rows, not errors. */
function countRows(errors: BottleImportRowError[]): number {
  return new Set(errors.map(({ source, line }) => `${source}-${line}`)).size;
}

/** Rows of the file the backend left out, with the line and the reason. */
export default function BottleImportRowErrors({ errors }: { errors: BottleImportRowError[] }) {
  const { t, i18n } = useTranslation();

  // The formats the import reads, for an invalid date: the language's, or ISO 8601.
  const dateFormats = { pattern: datePattern(i18n.language, t), isoPattern: isoDatePattern(t) };
  const reasonKey = ({ code, min, max }: RowIssue) => {
    const prefix = 'bottles.importWizard.rowErrors.code';
    if (!KNOWN_ERROR_CODES.includes(code)) return `${prefix}.unknown`;
    // The backend names the bound the value went past: the admin knows what to type instead
    if (code === 'outOfRange' && min !== undefined) return `${prefix}.outOfRangeMin`;
    if (code === 'outOfRange' && max !== undefined) return `${prefix}.outOfRangeMax`;
    return `${prefix}.${code}`;
  };
  const reason = (error: RowIssue, field: string) => {
    const text = t(reasonKey(error), {
      field,
      min: error.min,
      max: error.max,
      ...dateFormats,
    });
    // A missing value has nothing to quote
    if (!error.value || error.code === 'malformedQuotes') return text;
    return `${text} ${t('bottles.importWizard.rowErrors.valueRead', { value: error.value })}`;
  };

  return (
    <RowIssues
      issues={errors}
      tone="error"
      title={t('bottles.importWizard.rowErrors.title', { count: countRows(errors) })}
      hint={t('bottles.importWizard.rowErrors.hint')}
      reason={reason}
    />
  );
}

/**
 * What the admin should check in the rows kept, none of it blocking. Translations the import cannot
 * read are left out: they come first, apart from the values imported as they are, such as a name on
 * several lines (a quote the file misplaces can merge the lines after it into one value).
 */
export function BottleImportRowWarnings({ warnings }: { warnings: BottleImportRowWarning[] }) {
  const { t } = useTranslation();
  const unreadable = warnings.filter(({ code }) => code === UNREADABLE_TRANSLATIONS);
  const keptAsIs = warnings.filter(({ code }) => code !== UNREADABLE_TRANSLATIONS);
  const reasonKey = (code: string) =>
    `bottles.importWizard.rowWarnings.code.${KNOWN_WARNING_CODES.includes(code) ? code : 'unknown'}`;

  return (
    <>
      <RowIssues
        issues={unreadable}
        tone="warning"
        title={t('bottles.importWizard.unreadableTranslations.title', { count: unreadable.length })}
        hint={t('bottles.importWizard.unreadableTranslations.hint')}
        reason={({ languages }) =>
          languages
            ? t('bottles.importWizard.unreadableTranslations.languages', {
                count: languages.length,
                languages: languages.join(', '),
              })
            : t('bottles.importWizard.unreadableTranslations.all')
        }
      />
      <RowIssues
        issues={keptAsIs}
        tone="warning"
        title={t('bottles.importWizard.rowWarnings.title', { count: keptAsIs.length })}
        hint={t('bottles.importWizard.rowWarnings.hint')}
        reason={(warning, field) => t(reasonKey(warning.code), { field })}
      />
    </>
  );
}
