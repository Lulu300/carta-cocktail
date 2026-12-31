import type { UseQueryResult } from '@tanstack/react-query';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import Button from '../ui/Button';

interface LoadErrorProps {
  onRetry: React.MouseEventHandler<HTMLButtonElement>;
  hasData?: boolean;
  busy?: boolean;
  label?: string;
}

export default function LoadError({ onRetry, hasData, busy, label }: LoadErrorProps) {
  const { t } = useTranslation();
  const labelId = useId();

  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      {label && (
        <p id={labelId} className="font-semibold">
          {label}
        </p>
      )}
      <p className="text-danger">{t(hasData ? 'common.listRefreshError' : 'common.error')}</p>
      <Button
        aria-describedby={label ? labelId : undefined}
        variant="secondary"
        size="sm"
        loading={busy}
        onClick={onRetry}
      >
        {t('common.retry')}
      </Button>
    </div>
  );
}

interface QueryErrorProps {
  query: UseQueryResult;
  label?: string;
  onKeyboardRetry?: (retry: () => Promise<unknown>) => void;
}

/** Render alongside cached results, including an empty list, without replacing them. */
export function QueryError({ query, label, onKeyboardRetry }: QueryErrorProps) {
  if (!query.isError) return null;
  return (
    <div role="alert" aria-label={label}>
      <LoadError
        label={label}
        hasData={query.isRefetchError}
        busy={query.isFetching}
        onRetry={(event) => {
          const retry = () => query.refetch({ cancelRefetch: false });
          if (
            onKeyboardRetry &&
            event.detail === 0 &&
            document.activeElement === event.currentTarget
          )
            onKeyboardRetry(retry);
          else void retry();
        }}
      />
    </div>
  );
}
