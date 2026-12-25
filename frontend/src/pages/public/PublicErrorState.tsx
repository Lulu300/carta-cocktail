import { useTranslation } from 'react-i18next';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import { useSiteSettings } from '../../contexts/SiteSettingsContext';

interface PublicErrorStateProps {
  loadErrorTitle: string;
  onRetry: () => void;
  isRetrying: boolean;
}

const ERROR_CLASSES = 'min-h-[60vh] justify-center';

/** Announce the load error as an alert, keeping the retry button out of it. */
export default function PublicErrorState({
  loadErrorTitle,
  onRetry,
  isRetrying,
}: PublicErrorStateProps) {
  const { t } = useTranslation();
  const { retryFailedLoad } = useSiteSettings();

  // What made the page fail (rate limit, network) often made the site settings fail too:
  // the retry also brings back the bar's name and icon.
  const retry = () => {
    retryFailedLoad();
    onRetry();
  };

  return (
    <EmptyState
      icon="⚠️"
      title={loadErrorTitle}
      description={t('public.loadErrorHint')}
      titleProps={{ role: 'alert' }}
      className={ERROR_CLASSES}
      action={
        <Button variant="secondary" loading={isRetrying} onClick={retry}>
          {t('common.retry')}
        </Button>
      }
    />
  );
}
