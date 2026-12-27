import { useTranslation } from 'react-i18next';
import type { EntityResolutionAction, ImportEntityRef, ImportPreviewResponse } from '../../types';
import { bottleDestinations } from './recipeBottleChoices';
import { sameContent } from './importCocktailReducer';
import Button from '../ui/Button';
import ImportEntityRow from './ImportEntityRow';
import { IngredientIconDraft, type IconDraft } from './ImportCreateFields';
import ImportQuantityCorrections from './ImportQuantityCorrections';
import { hasMergedConversionGap } from './entitySelection';
import { countUncorrected, type QuantityCorrections } from './quantityCorrections';
import {
  IMPORT_ENTITY_TYPES,
  countIncompleteResolutions,
  hasDuplicatePreferences,
  resolutionKey,
  type ImportEntityType,
  type ImportResolutions,
} from './importResolutions';
import type { ImportReferenceLists } from './useImportReferenceLists';
import Alert from '../ui/Alert';

interface ImportStepResolveProps {
  iconFor?: (key: string) => IconDraft;
  preview: ImportPreviewResponse;
  resolutions: ImportResolutions;
  reusable: Record<string, ImportEntityRef[]>;
  onChange: (resolutions: ImportResolutions) => void;
  corrections: QuantityCorrections;
  onCorrect: (line: number, value: string) => void;
  lists: ImportReferenceLists;
  canGoBack: boolean;
  onBack: () => void;
  onNext: () => void;
}

export default function ImportStepResolve({
  iconFor,
  preview,
  resolutions,
  reusable,
  onChange,
  corrections,
  onCorrect,
  lists,
  canGoBack,
  onBack,
  onNext,
}: ImportStepResolveProps) {
  const { t } = useTranslation();

  const updateResolution = (
    type: ImportEntityType,
    key: string,
    resolution: EntityResolutionAction,
  ) => {
    // Choosing the suggested bottle explicitly changes the preference even for the same id.
    const choice = type === 'bottles' ? { ...resolution, explicit: true } : resolution;
    if (sameContent(resolutions[type][key], choice)) return;
    const next = { ...resolutions, [type]: { ...resolutions[type], [key]: choice } };
    if (
      type === 'categories' &&
      bottleDestinations(preview, resolutions, lists).get(key) !==
        bottleDestinations(preview, next, lists).get(key)
    ) {
      // Choices made for the old destination no longer apply to this category.
      next.bottles = { ...resolutions.bottles };
      for (const { ref } of preview.bottles) {
        if (ref.categoryName.toLowerCase() === key) delete next.bottles[ref.key];
      }
    }
    if (type === 'bottles' && choice.action !== 'create') {
      for (const [otherKey, other] of Object.entries(next.bottles)) {
        if (other.action === 'reuse_created' && other.createdKey === key)
          delete next.bottles[otherKey];
      }
    }
    onChange(next);
  };

  const incompleteCount = countIncompleteResolutions(preview, resolutions, lists);
  const duplicate = hasDuplicatePreferences(preview, resolutions);
  const uncorrected = countUncorrected(preview, corrections);
  const totalEntities = IMPORT_ENTITY_TYPES.reduce(
    (total, type) => total + preview[type].length,
    0,
  );

  const renderSection = (type: ImportEntityType) => {
    const entities = preview[type];
    if (entities.length === 0) return null;
    return (
      <section key={type}>
        <h3 className="eyebrow mb-2">
          {t(`cocktails.importWizard.${type}`)} ({entities.length})
        </h3>
        <div className="space-y-2">
          {entities.map((entity) => {
            const key = resolutionKey(type, entity.ref);
            const row = (
              <ImportEntityRow
                key={key}
                entity={entity}
                type={type}
                existingOptions={lists[type]}
                substitute={type === 'bottles' ? lists.substitutes?.get(key) : undefined}
                areOptionsKnown={type === 'bottles' && lists.areBottlesKnown}
                hasReadStockSincePreview={lists.bottleRead === 'sincePreview'}
                resolution={resolutions[type][key]}
                onChange={(resolution) => updateResolution(type, key, resolution)}
                allowSkip={type === 'bottles'}
                reusable={type === 'bottles' ? reusable[key] : undefined}
                existingRows={lists}
              />
            );
            return type === 'ingredients' && iconFor ? (
              <IngredientIconDraft key={key} value={iconFor(key)}>
                {row}
              </IngredientIconDraft>
            ) : (
              row
            );
          })}
        </div>
      </section>
    );
  };

  // The quantities have their own warning: "all resolved" would contradict the disabled button
  const hideStatus = incompleteCount === 0 && uncorrected > 0;

  const renderStatus = () => {
    if (incompleteCount > 0)
      return (
        <Alert tone="warning">
          {t('cocktails.importWizard.unresolvedCount', { count: incompleteCount })}
        </Alert>
      );
    // The import can go on: the row that gives the two conversions may be out of view
    if (hasMergedConversionGap(preview.units, resolutions.units, lists))
      return <Alert tone="warning">{t('cocktails.importWizard.conversionsToCheck')}</Alert>;
    return (
      <Alert tone="success">
        {totalEntities === 0
          ? t('cocktails.importWizard.noDependencies')
          : t('cocktails.importWizard.allResolved')}
      </Alert>
    );
  };

  return (
    <div className="space-y-6">
      {preview.cocktail.alreadyExists && (
        <Alert tone="warning">{t('cocktails.importWizard.cocktailExists')}</Alert>
      )}

      {lists.hasError && <Alert tone="danger">{t('cocktails.importWizard.listsLoadError')}</Alert>}

      {duplicate ? (
        <Alert tone="danger">{t('cocktails.importWizard.duplicatePreference')}</Alert>
      ) : hideStatus ? null : (
        renderStatus()
      )}

      <div className="space-y-6 max-h-[50vh] overflow-y-auto pr-1">
        <ImportQuantityCorrections
          lines={preview.negativeQuantities}
          corrections={corrections}
          onCorrect={onCorrect}
        />
        {IMPORT_ENTITY_TYPES.map(renderSection)}
      </div>

      <div className="flex justify-between">
        {canGoBack ? (
          <Button variant="ghost" onClick={onBack}>
            {t('cocktails.importWizard.back')}
          </Button>
        ) : (
          <span />
        )}
        <Button onClick={onNext} disabled={incompleteCount > 0 || duplicate || uncorrected > 0}>
          {t('cocktails.importWizard.next')}
        </Button>
      </div>
    </div>
  );
}
