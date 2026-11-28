import { useTranslation } from 'react-i18next';
import IconButton from '../../ui/IconButton';

interface ReorderButtonsProps {
  onUp: () => void;
  onDown: () => void;
  disableUp: boolean;
  disableDown: boolean;
  /** Name of the item, for the buttons' accessible names. */
  label: string;
}

/** Up and down buttons that move an item one place, side by side so that each is a full-size target. */
export default function ReorderButtons({
  onUp,
  onDown,
  disableUp,
  disableDown,
  label,
}: ReorderButtonsProps) {
  const { t } = useTranslation();

  return (
    <div className="flex shrink-0">
      <IconButton
        icon="chevron-up"
        variant="neutral"
        label={t('menus.moveUp', { name: label })}
        onClick={onUp}
        disabled={disableUp}
      />
      <IconButton
        icon="chevron-down"
        variant="neutral"
        label={t('menus.moveDown', { name: label })}
        onClick={onDown}
        disabled={disableDown}
      />
    </div>
  );
}
