import { useTranslation } from 'react-i18next';
import type { ImportEntityRef } from '../../types';

interface PreferenceConflictNoticeProps {
  entityRef: ImportEntityRef;
  /** Whether the category chosen for the line holds a bottle to use instead. */
  hasOptions: boolean;
  /** False while the bottles load or after they failed to: none listed does not mean none in stock. */
  areOptionsKnown: boolean;
}

/** Why a preferred bottle contradicts its line, and what the admin can do about it. */
export default function PreferenceConflictNotice({
  entityRef,
  hasOptions,
  areOptionsKnown,
}: PreferenceConflictNoticeProps) {
  const { t } = useTranslation();
  const advice = () => {
    if (hasOptions) return t('cocktails.importWizard.preferenceConflictChoice');
    if (areOptionsKnown) return t('cocktails.importWizard.preferenceConflictNoBottle');
    return t('cocktails.importWizard.preferenceConflictUnknownStock');
  };
  return (
    <div className="text-small text-fg-muted space-y-1 wrap-anywhere">
      <p>
        {t('cocktails.importWizard.preferenceConflict', {
          fileCategory: entityRef.conflictingCategoryName,
          category: entityRef.categoryName,
          row: (entityRef.line ?? 0) + 1,
        })}
      </p>
      <p>{advice()}</p>
    </div>
  );
}
