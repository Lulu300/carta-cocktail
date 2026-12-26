import { useTranslation } from 'react-i18next';
import { qk } from '../../../queries/keys';
import { useInvalidateQueries } from '../../../queries/invalidate';
import { ApiError, bottles as bottlesApi } from '../../../services/api';
import Button from '../../ui/Button';
import { toast } from '../../ui/ToastStore';
import { useDisclosure } from '../../ui/useDisclosure';

type ExportFormat = 'json' | 'csv';

const MENU_ITEM_CLASSES =
  'block w-full text-left px-4 py-2 text-sm text-fg-soft hover:bg-surface-2 hover:text-fg';

interface ExportMenuProps {
  /** The bottles to export, in the order of the file: one id per bottle, those of a group included. */
  bottleIds: number[];
}

/** Button that names how many bottles it exports, with its JSON / CSV choices. Disabled without any. */
export default function ExportMenu({ bottleIds }: ExportMenuProps) {
  const { t } = useTranslation();
  const invalidateQueries = useInvalidateQueries();
  const count = bottleIds.length;
  const { isOpen, closeAndFocusTrigger, panelId, containerRef, handleKeyDown, triggerProps } =
    useDisclosure();

  const handleExport = async (format: ExportFormat) => {
    closeAndFocusTrigger();
    try {
      await bottlesApi.exportFile(format, bottleIds);
    } catch (error) {
      // A bottle of the list was deleted elsewhere: the message asks to check the updated list
      if (error instanceof ApiError && error.status === 409) invalidateQueries([qk.bottles]);
      toast.error(error);
    }
  };

  return (
    <div ref={containerRef} onKeyDown={handleKeyDown} className="relative">
      <Button variant="secondary" disabled={count === 0} {...triggerProps}>
        {count === 0 ? t('bottles.export') : t('bottles.exportCount', { count })}
      </Button>
      {isOpen && count > 0 && (
        <div
          id={panelId}
          className="absolute right-0 mt-1 bg-surface border border-line-strong rounded-control shadow-lg z-20 min-w-36"
        >
          <button type="button" onClick={() => handleExport('json')} className={MENU_ITEM_CLASSES}>
            {t('bottles.exportJson')}
          </button>
          <button type="button" onClick={() => handleExport('csv')} className={MENU_ITEM_CLASSES}>
            {t('bottles.exportCsv')}
          </button>
        </div>
      )}
    </div>
  );
}
