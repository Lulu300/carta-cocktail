import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { CocktailRef, EveningSimulation } from '../../../types';
import { formatQuantity } from '../../../utils/unitConverter';

interface EveningResultsProps {
  result: EveningSimulation;
  cocktails: CocktailRef[];
}

export default function EveningResults({ result, cocktails }: EveningResultsProps) {
  const { t, i18n } = useTranslation();
  const localize = useLocalizedName();
  const format = (quantity: number) => formatQuantity(quantity, i18n.language);
  const names = new Map(cocktails.map(({ id, name }) => [id, name]));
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
                    · {localize(check)} {format(check.quantity)} {check.unit}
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
                  ? t('cocktails.evening.BOTTLE', { name: localize(volume) })
                  : t('cocktails.evening.CATEGORY', { name: localize(volume) })}
              </p>
              <p>
                {t('cocktails.evening.volumes', {
                  required: format(volume.requiredMl),
                  available: format(volume.availableMl),
                })}
              </p>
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
