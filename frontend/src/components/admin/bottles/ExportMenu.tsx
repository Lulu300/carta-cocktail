import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
  /** The version of the stock `bottleIds` comes from: the server exports no other one. */
  stockVersion: string;
  /** Reads the stock again. False when it could not. */
  refreshStock: () => Promise<boolean>;
}

/**
 * Button that names how many bottles it exports, with its JSON / CSV choices. Unavailable without
 * a bottle, and while a refused export updates the list. It then stays focusable
 * (`aria-disabled`), as it can hold the focus at that time.
 */
export default function ExportMenu({ bottleIds, stockVersion, refreshStock }: ExportMenuProps) {
  const { t } = useTranslation();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const count = bottleIds.length;
  const isDisabled = count === 0 || isRefreshing;
  const {
    isOpen,
    close,
    closeAndFocusTrigger,
    panelId,
    containerRef,
    handleKeyDown,
    triggerProps,
  } = useDisclosure();
  // Closed for good, not hidden: the menu must not come back with the next bottle. This also undoes
  // a press on the unavailable button. The focus stays where it is, often in a filter.
  if (isDisabled && isOpen) close();

  // The stock changed since the list was read. The export is never sent again from here: the admin
  // checks the updated list first.
  const refreshAfterRefusal = async () => {
    setIsRefreshing(true);
    const isRefreshed = await refreshStock();
    setIsRefreshing(false);
    if (!isRefreshed) toast.error(new Error(t('bottles.exportRefreshFailed')));
  };

  const handleExport = async (format: ExportFormat) => {
    closeAndFocusTrigger();
    try {
      await bottlesApi.exportFile({ ids: bottleIds, stockVersion, format });
    } catch (error) {
      toast.error(error);
      if (error instanceof ApiError && error.status === 409) await refreshAfterRefusal();
    }
  };

  return (
    <div ref={containerRef} onKeyDown={handleKeyDown} className="relative">
      <Button
        variant="secondary"
        aria-disabled={isDisabled || undefined}
        className={isDisabled ? 'opacity-50 cursor-not-allowed' : undefined}
        {...triggerProps}
      >
        {count === 0 ? t('bottles.export') : t('bottles.exportCount', { count })}
      </Button>
      {isOpen && (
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
