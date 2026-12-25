import { useTranslation } from 'react-i18next';
import AdminFeedback from '../admin/AdminFeedback';
import { cocktails as cocktailsApi, publicApi } from '../../services/api';
import IconButton from './IconButton';
import { useExportFailure } from '../../hooks/useExportFailure';
import { downloadBlob } from '../../utils/downloadBlob';

interface ExportCocktailButtonProps {
  cocktailId: number;
  isPublic?: boolean;
  className?: string;
}

function ExportCocktailAction({ cocktailId, isPublic, className }: ExportCocktailButtonProps) {
  const { t } = useTranslation();
  const reportFailure = useExportFailure();

  const handleExport = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      const { filename, data } = isPublic
        ? await publicApi.exportCocktail(cocktailId)
        : await cocktailsApi.exportRecipe(cocktailId);

      const json = JSON.stringify(data, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      downloadBlob(blob, filename);
    } catch (error) {
      await reportFailure(error);
    }
  };

  // Without a style of its own, the button is an icon among the other row actions.
  if (!className) {
    return <IconButton icon="download" label={t('cocktails.export')} onClick={handleExport} />;
  }

  return (
    <button onClick={handleExport} title={t('cocktails.export')} className={className}>
      <svg className="w-4 h-4 inline-block" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    </button>
  );
}

export default function ExportCocktailButton(props: ExportCocktailButtonProps) {
  return (
    <AdminFeedback>
      <ExportCocktailAction {...props} />
    </AdminFeedback>
  );
}
