import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Button from '../ui/Button';
import { buttonClasses } from '../ui/buttonClasses';
import { cx } from '../ui/classNames';
import WizardResult from './WizardResult';
import {
  canGoBack,
  currentRecipe,
  hasNextRecipe,
  isBatch,
  type CocktailImportState,
  type ImportResult,
} from './importCocktailReducer';

const editLinkClasses = buttonClasses({});

export function BatchProgress({ state }: { state: CocktailImportState }) {
  const { t } = useTranslation();
  const total = state.recipes.length;
  return (
    <div className="pb-4">
      <div className="flex items-center justify-between text-xs text-fg-muted mb-1.5">
        <span>
          {t('cocktails.importWizard.batchProgress', {
            current: state.currentIndex + 1,
            total,
            name: currentRecipe(state)?.cocktail.name,
          })}
        </span>
        <span>
          {Object.keys(state.results).length}/{total}
        </span>
      </div>
      <div className="w-full h-1.5 bg-line rounded-full overflow-hidden">
        <div
          className="h-full bg-accent transition-all duration-300 motion-reduce:transition-none"
          style={{ width: `${(state.currentIndex / total) * 100}%` }}
        />
      </div>
    </div>
  );
}

export function ImportSuccess({
  result,
  onClose,
}: {
  result: ImportResult | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <WizardResult
      variant="success"
      title={t('cocktails.importWizard.success')}
      message={result?.name}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('cocktails.importWizard.close')}
          </Button>
          {result?.id !== undefined && (
            <Link
              to={`/admin/cocktails/${result.id}`}
              onClick={onClose}
              className={editLinkClasses}
            >
              {t('cocktails.importWizard.editImported')}
            </Link>
          )}
        </>
      }
    />
  );
}

interface ImportFailureProps {
  state: CocktailImportState;
  onBack: () => void;
  onSkip: () => void;
  onRetry: () => void;
  onRefresh: () => void;
  onClose: () => void;
}

/**
 * A failed preview or confirmation, with the rows its refusal names: the admin retries
 * (a failed confirmation goes back to the choices, kept), skips the recipe or stops.
 */
export function ImportFailure({
  state,
  onBack,
  onSkip,
  onRetry,
  onRefresh,
  onClose,
}: ImportFailureProps) {
  const { t } = useTranslation();
  const batch = isBatch(state);
  const title = batch
    ? t('cocktails.importWizard.batchItemError', { name: currentRecipe(state)?.cocktail.name })
    : t('cocktails.importWizard.error');
  return (
    <WizardResult
      variant="error"
      title={title}
      message={state.error ?? undefined}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('cocktails.importWizard.close')}
          </Button>
          {canGoBack(state) && (
            <Button variant="secondary" onClick={onBack}>
              {t('cocktails.importWizard.back')}
            </Button>
          )}
          {batch && (
            <Button variant="secondary" onClick={onSkip}>
              {hasNextRecipe(state)
                ? t('cocktails.importWizard.skipRecipe')
                : t('cocktails.importWizard.showSummary')}
            </Button>
          )}
          {state.failedRequest === 'confirm' && (
            <Button variant="secondary" onClick={onRefresh}>
              {t('cocktails.importWizard.refreshMatches')}
            </Button>
          )}
          <Button onClick={onRetry}>{t('cocktails.importWizard.tryAgain')}</Button>
        </>
      }
    >
      {state.errorDetails.length > 0 && (
        <ul className="text-left max-w-md mx-auto space-y-1 text-sm text-danger list-disc list-inside">
          {state.errorDetails.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </WizardResult>
  );
}

/** One line per recipe of the batch, imported or not. */
export function ImportBatchSummary({
  state,
  onClose,
}: {
  state: CocktailImportState;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const results = state.recipes.map(
    (recipe, index) => state.results[index] ?? { name: recipe.cocktail.name, success: false },
  );
  const successCount = results.filter((result) => result.success).length;
  return (
    <WizardResult
      variant="summary"
      title={t('cocktails.importWizard.batchComplete')}
      message={t('cocktails.importWizard.batchSummaryCount', {
        count: successCount,
        success: successCount,
        total: results.length,
      })}
      actions={<Button onClick={onClose}>{t('cocktails.importWizard.close')}</Button>}
    >
      <ul className="text-left max-w-md mx-auto space-y-2">
        {results.map((result, index) => (
          <li
            key={index}
            className={cx(
              'flex items-center gap-2 text-sm px-3 py-2 rounded-control',
              result.success ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger',
            )}
          >
            <span aria-hidden="true">{result.success ? '✓' : '✗'}</span>
            <span className="flex-1">{result.name}</span>
            <span className="sr-only">
              {result.success
                ? t('cocktails.importWizard.resultImported')
                : t('cocktails.importWizard.resultNotImported')}
            </span>
            {result.success && result.id !== undefined && (
              <Link
                to={`/admin/cocktails/${result.id}`}
                onClick={onClose}
                className="text-xs text-accent hover:underline"
              >
                {t('common.edit')}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </WizardResult>
  );
}
