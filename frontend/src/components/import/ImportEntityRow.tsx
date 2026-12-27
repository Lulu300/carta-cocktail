import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntityResolutionAction, ImportEntityRef, ImportEntityResolution } from '../../types';
import Field from '../ui/Field';
import Select from '../ui/Select';
import { cx } from '../ui/classNames';
import {
  defaultCreateData,
  existingRowFor,
  isConflictingPreference,
  referenceLabel,
  type ExistingRows,
  type ImportEntityType,
} from './importResolutions';
import { existingOptionLabel, type ExistingOption } from './useImportReferenceLists';
import {
  entitySelection,
  mergedConversionGap,
  statusLabelKey,
  type ResolutionChoice,
} from './entitySelection';
import ChoiceButton from './ChoiceButton';
import ImportCreateFields from './ImportCreateFields';
import PreferenceConflictNotice from './PreferenceConflictNotice';
import SpellingNotice from './SpellingNotice';
import { AmbiguousMatches, MatchBadge, MatchDot } from './MatchStatus';

interface ImportEntityRowProps {
  entity: ImportEntityResolution;
  type: ImportEntityType;
  existingOptions: ExistingOption[];
  /** Whether an empty list of bottles means that there is none (`areBottlesKnown`). */
  areOptionsKnown?: boolean;
  hasReadStockSincePreview?: boolean;
  substitute?: ExistingOption;
  resolution: EntityResolutionAction | undefined;
  onChange: (resolution: EntityResolutionAction) => void;
  allowSkip?: boolean;
  reusable?: ImportEntityRef[];
  /** The category types, and the categories and units a new one must not duplicate. */
  existingRows?: ExistingRows;
}

const NO_EXISTING_ROWS: ExistingRows = { categoryTypes: [], categories: [], units: [] };

export default function ImportEntityRow({
  entity,
  type,
  existingOptions,
  areOptionsKnown = false,
  hasReadStockSincePreview = false,
  substitute,
  resolution,
  onChange,
  allowSkip = false,
  reusable = [],
  existingRows = NO_EXISTING_ROWS,
}: ImportEntityRowProps) {
  const { t } = useTranslation();
  const isAmbiguous = entity.status === 'ambiguous';
  const isConflicting = isConflictingPreference(entity.ref);
  // Lines of the file that share this choice must not go unnoticed, even when a row matches
  const [expanded, setExpanded] = useState(
    entity.status !== 'matched' || entity.ref.merged !== undefined,
  );
  const selection = entitySelection(
    entity,
    type,
    existingOptions,
    resolution,
    hasReadStockSincePreview,
    substitute,
  );
  const { choice, options, suggestedId, selectedId } = selection;
  // The backend uses a stock row that holds the name asked for: no value of the file is imported.
  // Like the hint of the field, unknown until the lists are loaded. Several rows: not importable.
  const isCreated =
    choice === 'create' &&
    existingRowFor(type, resolution?.data ?? entity.ref, existingRows).status !== 'found';

  const choose = (next: ResolutionChoice) => {
    // The button is disabled when `options` is empty
    if (next === 'use_existing') {
      onChange({ action: 'use_existing', existingId: suggestedId });
    } else if (next === 'create') {
      onChange({ action: 'create', data: defaultCreateData(type, entity.ref) });
    } else {
      onChange({ action: 'skip' });
    }
  };

  return (
    <div className="border border-line rounded-control overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
      >
        <MatchDot status={entity.status} />
        <span className="flex-1 min-w-0 wrap-anywhere text-sm font-medium">
          {referenceLabel(type, entity.ref, t)}
        </span>
        <MatchBadge
          status={entity.status}
          label={t(statusLabelKey(type, entity.status, resolution))}
        />
        <svg
          aria-hidden="true"
          className={cx(
            'w-4 h-4 text-fg-muted transition-transform motion-reduce:transition-none',
            expanded && 'rotate-180',
          )}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-3 border-t border-line space-y-3">
          <SpellingNotice
            type={type}
            entityRef={entity.ref}
            isCreated={isCreated}
            conversionGap={mergedConversionGap(entity, type, resolution, selection, existingRows)}
          />
          {isConflicting ? (
            <PreferenceConflictNotice
              entityRef={entity.ref}
              hasOptions={options.length > 0}
              areOptionsKnown={areOptionsKnown}
            />
          ) : isAmbiguous && type === 'bottles' ? (
            <p className="text-small text-fg-muted">
              {t('cocktails.importWizard.ambiguousBottle')}
            </p>
          ) : (
            isAmbiguous && <AmbiguousMatches matches={entity.ambiguousMatches ?? []} />
          )}
          <div className="flex flex-wrap gap-2">
            <ChoiceButton
              selected={choice === 'use_existing'}
              disabled={options.length === 0}
              onClick={() => choose('use_existing')}
            >
              {t('cocktails.importWizard.useExisting')}
            </ChoiceButton>
            {!isConflicting && (
              <ChoiceButton selected={choice === 'create'} onClick={() => choose('create')}>
                {t('cocktails.importWizard.createNew')}
              </ChoiceButton>
            )}
            {reusable.map((ref) => (
              <ChoiceButton
                key={ref.key}
                selected={choice === 'reuse_created' && resolution?.createdKey === ref.key}
                onClick={() => onChange({ action: 'reuse_created', createdKey: ref.key })}
              >
                {t('cocktails.importWizard.reuseBottle', {
                  name: referenceLabel('bottles', ref, t),
                })}
              </ChoiceButton>
            ))}
            {allowSkip && (
              <ChoiceButton selected={choice === 'skip'} onClick={() => choose('skip')}>
                {t(
                  isConflicting
                    ? 'cocktails.importWizard.removePreference'
                    : 'cocktails.importWizard.skip',
                )}
              </ChoiceButton>
            )}
          </div>

          {choice === 'use_existing' && options.length > 0 && (
            <Field label={t('cocktails.importWizard.existingEntity')}>
              <Select
                value={selectedId}
                onChange={(e) =>
                  onChange({ action: 'use_existing', existingId: Number(e.target.value) })
                }
              >
                {selectedId === '' && (
                  <option value="" disabled>
                    {t('importMatches.pickMatch')}
                  </option>
                )}
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {existingOptionLabel(type, option)}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {choice === 'create' && (
            <ImportCreateFields
              type={type}
              data={resolution?.data ?? defaultCreateData(type, entity.ref)}
              existingRows={existingRows}
              onChange={(data) => onChange({ action: 'create', data })}
            />
          )}

          {choice === 'skip' && (
            <p className="text-xs text-fg-muted italic">
              {t(
                isConflicting
                  ? 'cocktails.importWizard.preferenceRemoved'
                  : 'cocktails.importWizard.skip',
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
