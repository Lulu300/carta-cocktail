import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import MissingSourcesList from '../components/admin/cocktails/MissingSourcesList';
import { toast } from '../components/ui/ToastStore';
import { useConfirm } from '../contexts/ConfirmContext';
import { ApiError } from '../services/api';

interface ExportFailureOptions {
  /** Several recipes were selected: the others can be exported without the blocked ones. */
  batch?: boolean;
}

/**
 * Reports a failed recipe export. When recipe lines have no usable source, a dialog names those
 * the refused request lists and opens the first recipe to repair; any other failure is a toast.
 * A ZIP of more than 500 recipes takes several requests and stops at the first one refused
 * (services/exportZip.ts): lines of later recipes only show on the next try.
 */
export function useExportFailure({ batch = false }: ExportFailureOptions = {}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const navigate = useNavigate();

  return async (error: unknown): Promise<void> => {
    const missing = error instanceof ApiError ? error.missingExportSources() : null;
    const first = missing?.cocktails[0];
    if (!missing || !first) {
      toast.error(error);
      return;
    }
    const edit = await confirm({
      title: t('cocktails.exportBlocked.title'),
      message: t(
        batch ? 'cocktails.exportBlocked.batchMessage' : 'cocktails.exportBlocked.message',
      ),
      details: <MissingSourcesList cocktails={missing.cocktails} />,
      confirmLabel: t('cocktails.exportBlocked.edit', { name: first.name }),
    });
    if (edit) void navigate(`/admin/cocktails/${first.id}`);
  };
}
