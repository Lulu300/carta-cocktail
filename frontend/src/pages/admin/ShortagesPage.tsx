import { useTranslation } from 'react-i18next';
import { useShortages } from '../../queries/shortages';
import Alert from '../../components/ui/Alert';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';
import ShoppingList from '../../components/admin/shortages/ShoppingList';
import ShortageCard from '../../components/admin/shortages/ShortageCard';

export default function ShortagesPage() {
  const { t } = useTranslation();
  const { data: items, isPending, isError, refetch } = useShortages();

  // Never show the green "no shortages" banner unless the list really loaded.
  const renderContent = () => {
    if (isPending) {
      return (
        <div role="status" className="text-center py-12 text-fg-muted">
          {t('common.loading')}
        </div>
      );
    }
    if (isError) {
      return (
        <Alert tone="danger" size="banner">
          <p className="text-lg">{t('common.error')}</p>
          <button
            onClick={() => refetch()}
            className="border border-danger/40 hover:bg-danger/10 px-4 py-2 rounded-control transition-colors"
          >
            {t('common.retry')}
          </button>
        </Alert>
      );
    }
    if (items.length === 0) {
      return (
        <Alert tone="success" size="banner" className="text-lg">
          {t('shortages.noShortages')}
        </Alert>
      );
    }
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
        {items.map((item) => (
          <ShortageCard key={item.category.id} shortage={item} />
        ))}
      </div>
    );
  };

  return (
    <PageContainer width="list">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <PageTitle>{t('shortages.title')}</PageTitle>
        {/* Kept when a refresh fails: the list in progress must survive a network cut. */}
        {items && items.length > 0 && <ShoppingList shortages={items} />}
      </div>
      {renderContent()}
    </PageContainer>
  );
}
