import type { ReactNode } from 'react';
import type { BottleImportState } from './importBottlesReducer';
import WizardResult from './WizardResult';
import Button from '../ui/Button';
import { useTranslation } from 'react-i18next';
import type { BottleImportPreviewResponse, BottleImportResolutions, Category } from '../../types';
import {
  countBottlesToCreate,
  countCategoriesToCreate,
  countDuplicateRows,
  countRowsWithoutCategory,
} from './bottleImportResolutions';
import Alert from '../ui/Alert';

interface BottleImportConfirmStepProps {
  preview: BottleImportPreviewResponse;
  resolutions: BottleImportResolutions;
  existingCategories: Category[];
}

/** What the confirmation creates, with the duplicates and the rows it would leave out. */
export default function BottleImportConfirmStep({
  preview,
  resolutions,
  existingCategories,
}: BottleImportConfirmStepProps) {
  const { t } = useTranslation();
  const categoriesToCreate = countCategoriesToCreate(resolutions, existingCategories);
  const skippedRows = Object.values(resolutions.bottles).filter((r) => r.action === 'skip').length;
  const duplicateRows = countDuplicateRows(preview, resolutions);
  const rowsWithoutCategory = countRowsWithoutCategory(preview, resolutions);

  const counts = [
    {
      label: t('bottles.importWizard.categoriesToCreate'),
      value: categoriesToCreate,
      className: 'text-fg',
    },
    {
      label: t('bottles.importWizard.bottlesToImport'),
      value: countBottlesToCreate(preview, resolutions),
      className: 'text-fg',
    },
    {
      label: t('bottles.importWizard.bottlesToSkip'),
      value: skippedRows,
      className: 'text-fg-muted',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="bg-surface-2 border border-line rounded-control p-4 space-y-3">
        <h3 className="eyebrow">{t('bottles.importWizard.confirmTitle')}</h3>
        <ul className="text-sm space-y-1.5">
          {counts.map((count) => (
            <li key={count.label} className="flex justify-between">
              <span className="text-fg-muted">{count.label}</span>
              <span className={`font-mono ${count.className}`}>{count.value}</span>
            </li>
          ))}
        </ul>
      </div>

      {duplicateRows > 0 && (
        <Alert tone="warning" size="xs" title={t('bottles.importWizard.duplicatesWarningTitle')}>
          <p>{t('bottles.importWizard.duplicatesWarningBody', { count: duplicateRows })}</p>
        </Alert>
      )}

      {rowsWithoutCategory > 0 && (
        <Alert tone="danger" size="xs">
          {t('bottles.importWizard.unresolvedWarning', { count: rowsWithoutCategory })}
        </Alert>
      )}
    </div>
  );
}

export function BottleImportResult({
  state,
  closeButton,
  back,
}: {
  state: Extract<BottleImportState, { step: 'success' | 'refused' }>;
  closeButton: ReactNode;
  back: () => void;
}) {
  const { t } = useTranslation();
  if (state.step === 'refused')
    return (
      <WizardResult
        variant="error"
        title={t('bottles.importWizard.error')}
        message={state.error}
        actions={
          <>
            {closeButton}
            <Button onClick={back}>{t('bottles.importWizard.correct')}</Button>
          </>
        }
      >
        <p>{t('bottles.importWizard.refused')}</p>
      </WizardResult>
    );
  const { result } = state;
  return (
    <WizardResult
      variant="success"
      title={t('bottles.importWizard.successCount', { count: result.created.bottles })}
      actions={closeButton}
    >
      {result.duplicatesCreated > 0 && (
        <p className="text-sm text-warning">
          {t('bottles.importWizard.duplicatesCreatedRecap', {
            count: result.duplicatesCreated,
          })}
        </p>
      )}
      {result.skippedNoCategory > 0 && (
        <p className="text-sm text-fg-muted">
          {t('bottles.importWizard.skippedRecap', { count: result.skippedNoCategory })}
        </p>
      )}
    </WizardResult>
  );
}

export function BottleImportRecovery({
  state,
  preview,
  retry,
  closeButton,
}: {
  state: Extract<BottleImportState, { step: 'refreshing' | 'refreshFailed' | 'refreshed' }>;
  preview: (file: File) => void;
  retry: () => void;
  closeButton: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Alert tone="warning" role="alert" title={t('bottles.importWizard.uncertain')}>
        <p>{t('bottles.importWizard.uncertainWarning')}</p>
      </Alert>
      {state.step === 'refreshing' && <p role="status">{t('bottles.importWizard.refreshing')}</p>}
      {state.step === 'refreshFailed' && (
        <p role="status">{t('bottles.importWizard.refreshFailed')}</p>
      )}
      {state.step === 'refreshed' && (
        <>
          <div className="space-y-2 text-sm">
            <h3 className="font-semibold">{t('bottles.importWizard.refreshed')}</h3>
            {state.matches.length ? (
              <>
                <p className="text-fg-muted">{t('bottles.importWizard.matches')}</p>
                <ul className="max-h-[30vh] overflow-y-auto space-y-2">
                  {state.matches.map((match) => (
                    <li key={match.id} className="flex items-center justify-between gap-2">
                      <span className="wrap-anywhere">
                        {match.name} · {t('units.ml', { value: match.capacityMl })} ·{' '}
                        {match.category}
                      </span>
                      <span className="font-semibold tabular-nums">×{match.count}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{t('bottles.importWizard.noMatches')}</p>
            )}
          </div>
          <p className="text-sm">{t('bottles.importWizard.resetChoices')}</p>
        </>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {closeButton}
        {state.step === 'refreshFailed' && (
          <Button onClick={retry}>{t('bottles.importWizard.retryRefresh')}</Button>
        )}
        {state.step === 'refreshed' && (
          <Button onClick={() => preview(state.file)}>
            {t('bottles.importWizard.newPreview')}
          </Button>
        )}
      </div>
    </>
  );
}
