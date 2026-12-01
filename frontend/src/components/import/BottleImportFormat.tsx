import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BOTTLE_IMPORT_COLUMNS,
  downloadBottleImportTemplate,
} from '../../utils/bottleImportTemplate';
import { datePattern, isoDatePattern } from '../../utils/dates';
import Button from '../ui/Button';

/** What the bottle import reads, before the admin picks a file, with a template to start from. */
export default function BottleImportFormat() {
  const { t, i18n } = useTranslation();
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className="bg-surface-2 border border-line rounded-control p-3 space-y-2 text-sm"
    >
      <h3 id={headingId} className="font-medium text-fg">
        {t('bottles.importWizard.format.title')}
      </h3>
      <p className="text-fg-muted">{t('bottles.importWizard.format.intro')}</p>
      <ul className="flex flex-wrap gap-1.5">
        {BOTTLE_IMPORT_COLUMNS.map(({ name, required }) => (
          <li key={name}>
            <code className="rounded bg-line px-1.5 py-0.5 text-xs text-fg">{name}</code>
            {required && (
              <span className="ml-1 text-xs text-fg-muted">
                ({t('bottles.importWizard.format.required')})
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="text-fg-muted">
        {t('bottles.importWizard.format.notes', {
          pattern: datePattern(i18n.language, t),
          isoPattern: isoDatePattern(t),
        })}
      </p>
      <Button variant="secondary" size="sm" onClick={downloadBottleImportTemplate}>
        {t('bottles.importWizard.format.template')}
      </Button>
    </section>
  );
}
