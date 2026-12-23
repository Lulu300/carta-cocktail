import { useTranslation } from 'react-i18next';
import type { ImportEntityRef } from '../../types';
import Alert from '../ui/Alert';
import type { ConversionGap } from './entitySelection';
import type { ImportEntityType } from './importResolutions';

type MergedField = NonNullable<ImportEntityRef['merged']>['differingFields'][number];

const FIELD_KEYS: Record<MergedField, string> = {
  name: 'cocktails.importWizard.mergedFields.name',
  type: 'cocktails.importWizard.mergedFields.type',
  desiredStock: 'cocktails.importWizard.mergedFields.desiredStock',
  nameTranslations: 'cocktails.importWizard.mergedFields.nameTranslations',
};

interface SpellingNoticeProps {
  type: ImportEntityType;
  entityRef: ImportEntityRef;
  /** The values of the file only matter for an entity really created, not for a row used as it is. */
  isCreated: boolean;
  conversionGap: ConversionGap | undefined;
}

/**
 * What the import does with names of the file that differ only by case: units and categories share
 * one choice, ingredients keep one each. Nothing for any other name.
 */
export default function SpellingNotice({
  type,
  entityRef,
  isCreated,
  conversionGap,
}: SpellingNoticeProps) {
  const { t } = useTranslation();
  const { merged, key } = entityRef;
  if (type === 'ingredients' && key !== undefined)
    return (
      <p className="text-small text-fg-muted">{t('cocktails.importWizard.spellingKeptApart')}</p>
    );
  if (!merged) return null;
  const conversion = (factor: number | null) =>
    factor === null
      ? t('cocktails.importWizard.noConversion')
      : t('cocktails.importWizard.conversionMl', { factor });
  const kept = type === 'units' ? entityRef.abbreviation : entityRef.name;
  const fields = merged.differingFields.map((field) => t(FIELD_KEYS[field]));
  return (
    <Alert tone="warning">
      {/* First: it changes the doses, and a phone may only show the top of the notice */}
      {conversionGap && (
        <p>
          {t('cocktails.importWizard.conversionDiffers', {
            unit: conversionGap.unit,
            inFile: conversion(conversionGap.inFile),
            inStock: conversion(conversionGap.inStock),
          })}
        </p>
      )}
      <p>{t('cocktails.importWizard.spellingsMerged', { names: merged.spellings.join(', ') })}</p>
      {isCreated && fields.length > 0 && (
        <p>
          {t('cocktails.importWizard.mergedValuesLost', { fields: fields.join(', '), name: kept })}
        </p>
      )}
    </Alert>
  );
}
