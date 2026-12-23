import { useTranslation } from 'react-i18next';
import type { ImportEntityRef } from '../../types';

interface PreferenceConflictNoticeProps {
  entityRef: ImportEntityRef;
  /** Whether the category chosen for the line holds a bottle to use instead. */
  hasOptions: boolean;
}

/** Why a preferred bottle contradicts its line, and what the admin can do about it. */
export default function PreferenceConflictNotice({
  entityRef,
  hasOptions,
}: PreferenceConflictNoticeProps) {
  const { t } = useTranslation();
  return (
    <div className="text-small text-fg-muted space-y-1 wrap-anywhere">
      <p>
        {t('cocktails.importWizard.preferenceConflict', {
          fileCategory: entityRef.conflictingCategoryName,
          category: entityRef.categoryName,
          row: (entityRef.line ?? 0) + 1,
        })}
      </p>
      <p>
        {t(
          hasOptions
            ? 'cocktails.importWizard.preferenceConflictChoice'
            : 'cocktails.importWizard.preferenceConflictNoBottle',
        )}
      </p>
    </div>
  );
}
