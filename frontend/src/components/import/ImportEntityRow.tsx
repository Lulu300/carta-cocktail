import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  EntityResolutionAction,
  ImportEntityRef,
  ImportEntityResolution,
  ImportMatchStatus,
} from '../../types';
import IconPicker from '../ui/IconPicker';
import Field from '../ui/Field';
import Input from '../ui/Input';
import Select from '../ui/Select';
import { cx } from '../ui/classNames';
import { caseInsensitiveKey } from '../../utils/invisibleCharacters';
import {
  UNIQUE_FIELD,
  defaultCreateData,
  existingRowFor,
  invalidCreateFields,
  parseNumberInput,
  referenceLabel,
  type CreateDataField,
  type ExistingRows,
  type ImportEntityType,
} from './importResolutions';
import { existingOptionLabel, type ExistingOption } from './useImportReferenceLists';
import { existingMatchMessages } from './existingMatchMessages';
import ChoiceButton from './ChoiceButton';
import CategoryTypeSelect from './CategoryTypeSelect';
import { AmbiguousMatches, MatchBadge, MatchDot } from './MatchStatus';

type ResolutionChoice = EntityResolutionAction['action'];

interface ImportEntityRowProps {
  entity: ImportEntityResolution;
  type: ImportEntityType;
  existingOptions: ExistingOption[];
  resolution: EntityResolutionAction | undefined;
  onChange: (resolution: EntityResolutionAction) => void;
  allowSkip?: boolean;
  reusable?: ImportEntityRef[];
  /** The category types, and the categories and units a new one must not duplicate. */
  existingRows?: ExistingRows;
}

const NO_EXISTING_ROWS: ExistingRows = { categoryTypes: [], categories: [], units: [] };

const STATUS_LABEL_KEYS: Record<ImportMatchStatus, string> = {
  matched: 'cocktails.importWizard.matched',
  missing: 'cocktails.importWizard.missing',
  ambiguous: 'importMatches.ambiguous',
};

const FIELD_ERROR_KEYS: Record<CreateDataField, string> = {
  name: 'cocktails.importWizard.fieldRequired',
  abbreviation: 'cocktails.importWizard.fieldRequired',
  type: 'categories.typeRequired',
  capacityMl: 'cocktails.importWizard.capacityInvalid',
  desiredStock: 'cocktails.importWizard.desiredStockInvalid',
};

/**
 * The entities the admin can pick. A bottle only maps to a bottle of the same category, compared
 * like the backend compares category names (`caseInsensitiveKey`). The backend's matches stay
 * listed while the lists are loading.
 */
function pickableOptions(
  entity: ImportEntityResolution,
  type: ImportEntityType,
  options: ExistingOption[],
): ExistingOption[] {
  const categoryKey = entity.ref.categoryName
    ? caseInsensitiveKey(entity.ref.categoryName)
    : undefined;
  const sameCategory =
    entity.targetCategoryId !== undefined
      ? options.filter((option) => option.categoryId === entity.targetCategoryId)
      : type === 'bottles' && categoryKey
        ? options.filter(
            (option) =>
              option.category?.name !== undefined &&
              caseInsensitiveKey(option.category.name) === categoryKey,
          )
        : options;
  const matches = entity.existingMatch ? [entity.existingMatch] : (entity.ambiguousMatches ?? []);
  const unlisted = matches.filter(
    (match) => !sameCategory.some((option) => option.id === match.id),
  );
  return [...unlisted, ...sameCategory];
}

export default function ImportEntityRow({
  entity,
  type,
  existingOptions,
  resolution,
  onChange,
  allowSkip = false,
  reusable = [],
  existingRows = NO_EXISTING_ROWS,
}: ImportEntityRowProps) {
  const { t } = useTranslation();
  const isMatched = entity.status === 'matched';
  const isAmbiguous = entity.status === 'ambiguous';
  const ambiguousBottle = type === 'bottles' && isAmbiguous;
  const chosen = resolution && (resolution.action !== 'use_existing' || resolution.existingId);
  const bottleStatus = chosen
    ? 'cocktails.importWizard.bottleChosen'
    : 'cocktails.importWizard.chooseBottle';
  const [expanded, setExpanded] = useState(!isMatched);

  // An ambiguous entity has no resolution until the admin picks one of its matches
  const choice: ResolutionChoice =
    resolution?.action ?? (isMatched || isAmbiguous ? 'use_existing' : 'create');
  const options = pickableOptions(entity, type, existingOptions);
  const needsSelection = isAmbiguous || (type === 'bottles' && !isMatched && options.length !== 1);
  const suggestedId = needsSelection ? undefined : (entity.existingMatch?.id ?? options[0]?.id);
  const createData =
    (resolution?.action === 'create' && resolution.data) || defaultCreateData(type, entity.ref);
  const invalidFields = invalidCreateFields(type, createData, existingRows);
  const uniqueField = UNIQUE_FIELD[type];
  const uniqueFieldMessages = existingMatchMessages(
    t,
    existingRowFor(type, createData, existingRows),
    (row) => existingOptionLabel(type, row),
  );
  const errorOf = (field: CreateDataField) => {
    if (!invalidFields.includes(field)) return undefined;
    return (field === uniqueField && uniqueFieldMessages.error) || t(FIELD_ERROR_KEYS[field]);
  };

  const choose = (next: ResolutionChoice) => {
    // The button is disabled when `options` is empty. Of several matches, none is picked for the admin.
    if (next === 'use_existing') {
      onChange({
        action: 'use_existing',
        existingId: suggestedId,
      });
    } else if (next === 'create') {
      onChange({ action: 'create', data: defaultCreateData(type, entity.ref) });
    } else {
      onChange({ action: 'skip' });
    }
  };

  const updateCreateData = (
    field: keyof ImportEntityRef,
    value: ImportEntityRef[keyof ImportEntityRef],
  ) => {
    onChange({ action: 'create', data: { ...createData, [field]: value } });
  };

  const textField = (field: 'name' | 'abbreviation', label: string) => (
    <Field
      label={label}
      hint={field === uniqueField ? uniqueFieldMessages.hint : undefined}
      error={errorOf(field)}
      required
    >
      <Input
        value={createData[field] ?? ''}
        onChange={(e) => updateCreateData(field, e.target.value)}
      />
    </Field>
  );

  const numberField = (
    field: 'capacityMl' | 'desiredStock',
    label: string,
    min: number,
    hint?: string,
  ) => (
    <Field label={label} hint={hint} error={errorOf(field)} required>
      <Input
        type="number"
        min={min}
        value={createData[field] ?? ''}
        onChange={(e) => updateCreateData(field, parseNumberInput(e.target.value))}
      />
    </Field>
  );

  // Empty until the admin picks one of several matches
  const selectedId = resolution?.existingId ?? suggestedId ?? '';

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
          label={t(ambiguousBottle ? bottleStatus : STATUS_LABEL_KEYS[entity.status])}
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
          {ambiguousBottle ? (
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
            <ChoiceButton selected={choice === 'create'} onClick={() => choose('create')}>
              {t('cocktails.importWizard.createNew')}
            </ChoiceButton>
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
                {t('cocktails.importWizard.skip')}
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
            <div className="space-y-2">
              {textField('name', t(`${type}.name`))}
              {type === 'units' && textField('abbreviation', t('units.abbreviation'))}
              {type === 'categories' && (
                <>
                  <Field label={t('categories.type')} error={errorOf('type')}>
                    <CategoryTypeSelect
                      value={createData.type ?? ''}
                      onChange={(categoryType) => updateCreateData('type', categoryType)}
                      categoryTypes={existingRows.categoryTypes}
                    />
                  </Field>
                  {numberField(
                    'desiredStock',
                    t('categories.desiredStock'),
                    0,
                    t('categories.desiredStockHint'),
                  )}
                </>
              )}
              {type === 'bottles' && numberField('capacityMl', t('bottles.capacityMl'), 1)}
              {type === 'ingredients' && (
                <IconPicker
                  value={createData.icon ?? ''}
                  onChange={(icon) => updateCreateData('icon', icon || null)}
                />
              )}
            </div>
          )}

          {choice === 'skip' && (
            <p className="text-xs text-fg-muted italic">{t('cocktails.importWizard.skip')}</p>
          )}
        </div>
      )}
    </div>
  );
}
