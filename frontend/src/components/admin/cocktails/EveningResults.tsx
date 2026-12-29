import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { CocktailRef, EveningSimulation } from '../../../types';
import { formatQuantity, unitAbbreviation } from '../../../utils/unitConverter';
import { eveningNames } from './eveningNames';

interface EveningResultsProps {
  result: EveningSimulation;
  cocktails: CocktailRef[];
}

function volumeLabels(volume: EveningSimulation['volumes'][number], language: string) {
  const required = formatQuantity(volume.requiredMl, language);
  const available = formatQuantity(volume.availableMl, language);
  if (!volume.missingMl || required !== available) return { required, available };
  // A real shortfall can be smaller than the usual rounding step.
  const precise = new Intl.NumberFormat(language, { maximumSignificantDigits: 12 });
  return {
    required: precise.format(volume.requiredMl),
    available: precise.format(volume.availableMl),
  };
}

function bottleLabels({ volumes, checks }: EveningSimulation) {
  const bottles = new Map<number, string>();
  for (const volume of volumes) {
    if (volume.sourceType === 'BOTTLE') bottles.set(volume.sourceId, volume.name);
  }
  for (const check of checks) {
    if ('bottleId' in check && check.bottleId) bottles.set(check.bottleId, check.name);
  }
  return eveningNames(bottles);
}

export default function EveningResults({ result, cocktails }: EveningResultsProps) {
  const { t, i18n } = useTranslation();
  const localize = useLocalizedName();
  const format = (quantity: number) => formatQuantity(quantity, i18n.language);
  const names = new Map(cocktails.map(({ id, name }) => [id, name]));
  const bottles = bottleLabels(result);
  const { volumes, checks, feasible } = result;
  const reasons = {
    emptyRecipe: t('cocktails.evening.reason.emptyRecipe'),
    unknownSource: t('cocktails.evening.reason.unknownSource'),
    unmeasured: t('cocktails.evening.reason.unmeasured'),
    noStock: t('cocktails.evening.reason.noStock'),
    ingredient: t('cocktails.evening.reason.ingredient'),
    unavailable: t('cocktails.evening.reason.unavailable'),
  };

  return (
    <div className="space-y-3 text-small">
      {feasible && <p className="font-semibold">{t('cocktails.evening.covered')}</p>}
      {volumes.some(({ missingMl }) => missingMl > 0) && (
        <p className="font-semibold text-danger">{t('cocktails.evening.short')}</p>
      )}
      {checks.length > 0 && (
        <>
          <p className="font-semibold text-warning">{t('cocktails.evening.warning')}</p>
          <ul className="list-disc space-y-1 ps-5">
            {checks.map((check) => (
              <li
                key={
                  check.reason === 'emptyRecipe'
                    ? `empty-${check.cocktailId}`
                    : check.cocktailIngredientId
                }
              >
                <strong>{names.get(check.cocktailId)}</strong>
                {check.reason !== 'emptyRecipe' && (
                  <>
                    {' '}
                    · {check.bottleId ? bottles.get(check.bottleId) : localize(check)}{' '}
                    {format(check.quantity)}{' '}
                    {unitAbbreviation(
                      {
                        abbreviation: check.unit,
                        abbreviationTranslations: check.abbreviationTranslations ?? null,
                      },
                      i18n.language,
                    )}
                  </>
                )}
                {' · '}
                {reasons[check.reason]}
              </li>
            ))}
          </ul>
        </>
      )}
      {volumes.some(({ sourceType }) => sourceType === 'CATEGORY') && (
        <p className="text-fg-muted">{t('cocktails.evening.categoryTotals')}</p>
      )}
      {volumes.length > 0 && (
        <ul className="divide-y divide-line">
          {volumes.map((volume) => (
            <li key={`${volume.sourceType}-${volume.sourceId}`} className="py-2 tabular-nums">
              <p className="font-semibold">
                {volume.sourceType === 'BOTTLE'
                  ? t('cocktails.evening.BOTTLE', { name: bottles.get(volume.sourceId) })
                  : t('cocktails.evening.CATEGORY', { name: localize(volume) })}
              </p>
              <p>{t('cocktails.evening.volumes', volumeLabels(volume, i18n.language))}</p>
              {volume.missingMl > 0 && (
                <p className="font-semibold text-danger">
                  {t('cocktails.evening.missing', { amount: format(volume.missingMl) })}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
