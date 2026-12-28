import { createContext, useContext, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImportEntityRef } from '../../types';
import IconPicker from '../ui/IconPicker';
import Field from '../ui/Field';
import Input from '../ui/Input';
import {
  UNIQUE_FIELD,
  existingRowFor,
  invalidCreateFields,
  parseNumberInput,
  type CreateDataField,
  type ExistingRows,
  type ImportEntityType,
} from './importResolutions';
import { existingOptionLabel } from './useImportReferenceLists';
import { existingMatchMessages } from './existingMatchMessages';
import CategoryTypeSelect from './CategoryTypeSelect';

export interface IconDraft {
  initialInput: string;
  onPending: (text: string) => void;
}

// Keep unsubmitted input outside resolutions, which go straight to the API.
const IconDraftContext = createContext<IconDraft | undefined>(undefined);
export function IngredientIconDraft({
  value,
  children,
}: {
  value: IconDraft;
  children: ReactNode;
}) {
  return <IconDraftContext.Provider value={value}>{children}</IconDraftContext.Provider>;
}

interface ImportCreateFieldsProps {
  type: ImportEntityType;
  data: ImportEntityRef;
  existingRows: ExistingRows;
  onChange: (data: ImportEntityRef) => void;
}

const FIELD_ERROR_KEYS: Record<CreateDataField, string> = {
  name: 'cocktails.importWizard.fieldRequired',
  abbreviation: 'cocktails.importWizard.fieldRequired',
  type: 'categories.typeRequired',
  capacityMl: 'cocktails.importWizard.capacityInvalid',
  desiredStock: 'cocktails.importWizard.desiredStockInvalid',
};

/** The data of an entity to create, with what the backend would refuse in it. */
export default function ImportCreateFields({
  type,
  data,
  existingRows,
  onChange,
}: ImportCreateFieldsProps) {
  const { t } = useTranslation();
  const iconDraft = useContext(IconDraftContext);
  const invalidFields = invalidCreateFields(type, data, existingRows);
  const uniqueField = UNIQUE_FIELD[type];
  const uniqueFieldMessages = existingMatchMessages(
    t,
    existingRowFor(type, data, existingRows),
    (row) => existingOptionLabel(type, row),
  );
  const errorOf = (field: CreateDataField) => {
    if (!invalidFields.includes(field)) return undefined;
    return (field === uniqueField && uniqueFieldMessages.error) || t(FIELD_ERROR_KEYS[field]);
  };

  const update = (field: keyof ImportEntityRef, value: ImportEntityRef[keyof ImportEntityRef]) => {
    onChange({ ...data, [field]: value });
  };

  const textField = (field: 'name' | 'abbreviation', label: string) => (
    <Field
      label={label}
      className={field === uniqueField ? 'wrap-anywhere' : undefined}
      hint={field === uniqueField ? uniqueFieldMessages.hint : undefined}
      error={errorOf(field)}
      required
    >
      <Input value={data[field] ?? ''} onChange={(e) => update(field, e.target.value)} />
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
        value={data[field] ?? ''}
        onChange={(e) => update(field, parseNumberInput(e.target.value))}
      />
    </Field>
  );

  return (
    <div className="space-y-2">
      {textField('name', t(`${type}.name`))}
      {type === 'units' && textField('abbreviation', t('units.abbreviation'))}
      {type === 'categories' && (
        <>
          <Field label={t('categories.type')} error={errorOf('type')}>
            <CategoryTypeSelect
              value={data.type ?? ''}
              onChange={(categoryType) => update('type', categoryType)}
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
          {...iconDraft}
          value={data.icon ?? ''}
          onChange={(icon) => update('icon', icon || null)}
        />
      )}
    </div>
  );
}
