import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { UnitListItem } from '../../../types';
import Modal from '../../ui/Modal';

/** Why the dialog opened: the admin asked which recipes use the unit, or tried to delete it. */
export type UnitUsageReason = 'usage' | 'deletion';

interface UnitUsageDialogProps {
  /** The unit whose recipes are listed; null keeps the dialog closed. */
  unit: UnitListItem | null;
  unitName: string;
  reason: UnitUsageReason;
  onClose: () => void;
}

/**
 * The recipes that use a unit, each a link to its editor. A unit in use cannot
 * be deleted: opened from the delete button, the dialog says what to change first.
 */
export default function UnitUsageDialog({ unit, unitName, reason, onClose }: UnitUsageDialogProps) {
  const { t } = useTranslation();
  const cocktails = unit?.cocktails ?? [];
  const isDeletion = reason === 'deletion';

  return (
    <Modal
      open={unit !== null}
      onClose={onClose}
      title={
        isDeletion
          ? t('units.cannotDeleteTitle', { name: unitName })
          : t('units.usageTitle', { name: unitName })
      }
    >
      <p className="mb-2">{t('units.usedBy', { count: cocktails.length })}</p>
      <ul className="list-disc pl-5 space-y-1">
        {cocktails.map((cocktail) => (
          <li key={cocktail.id}>
            <Link
              to={`/admin/cocktails/${cocktail.id}`}
              className="text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg"
            >
              {cocktail.name}
            </Link>
          </li>
        ))}
      </ul>
      {isDeletion && <p className="mt-4 text-small text-fg-muted">{t('units.inUseHint')}</p>}
    </Modal>
  );
}
