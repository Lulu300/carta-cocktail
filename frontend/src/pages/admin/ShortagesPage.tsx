import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import { useCategoryTypeName } from '../../hooks/useCategoryTypeName';
import { useShortages } from '../../queries/shortages';
import { getBadgeClasses } from '../../utils/colors';
import Alert from '../../components/ui/Alert';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';

export default function ShortagesPage() {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const { categoryTypeLabel } = useCategoryTypeName();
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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((item) => {
          const deficit = item.requiredPercent - item.totalPercent;
          const fillPercent =
            item.requiredPercent > 0
              ? Math.min(100, (item.totalPercent / item.requiredPercent) * 100)
              : 100;
          return (
            <div
              key={item.category.id}
              className="bg-surface border border-danger/30 rounded-card p-6"
            >
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-lg">{localize(item.category)}</h2>
                <span
                  className={`px-2 py-1 rounded-full text-xs font-medium ${getBadgeClasses(item.category.categoryType?.color)}`}
                >
                  {categoryTypeLabel(item.category.type, item.category.categoryType)}
                </span>
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-fg-muted">{t('shortages.currentStock')}</span>
                  <span className="text-fg">{item.totalPercent}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">{t('shortages.required')}</span>
                  <span className="text-fg">{item.requiredPercent}%</span>
                </div>
                <div className="w-full h-2 bg-line-strong rounded-full overflow-hidden">
                  <div
                    className="h-full bg-danger rounded-full transition-all motion-reduce:transition-none"
                    style={{ width: `${fillPercent}%` }}
                  />
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">{t('shortages.deficit')}</span>
                  <span className="text-danger font-bold">-{deficit}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">{t('shortages.totalUsable')}</span>
                  <span className="text-fg">{item.totalUsable}</span>
                </div>
                <div className="flex justify-between border-t border-line pt-2 mt-2">
                  <span className="text-fg-muted">{t('shortages.desired')}</span>
                  <span className="text-fg">{item.category.desiredStock}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">{t('shortages.threshold')}</span>
                  <span className="font-semibold tabular-nums text-fg">
                    {item.category.minimumPercent}%
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <PageContainer width="list">
      <PageTitle className="mb-6">{t('shortages.title')}</PageTitle>
      {renderContent()}
    </PageContainer>
  );
}
