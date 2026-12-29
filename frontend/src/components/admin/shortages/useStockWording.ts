import { useTranslation } from 'react-i18next';

/**
 * Stock level below which a category is short: `desiredStock - 1` full bottles, plus a last
 * one at `minimumPercent`. The rule of `GET /api/shortages`, repeated here so that the
 * category form can word it before the category is saved.
 */
export function requiredPercent(desiredStock: number, minimumPercent: number): number {
  return (desiredStock - 1) * 100 + minimumPercent;
}

/** Even empty stock equals this threshold, and the server only alerts strictly below it. */
export function hasUnreachableThreshold(desiredStock: number, minimumPercent: number): boolean {
  return desiredStock === 1 && minimumPercent === 0;
}

/**
 * Stock levels in words. The API sums the remaining percentages of the bottles (100 is one
 * full bottle): the admin reads them as bottles, "1.15 bottles" rather than "115%".
 */
export function useStockWording() {
  const { t } = useTranslation();

  const bottleAmount = (percent: number) => t('shortages.bottleAmount', { count: percent / 100 });

  const thresholdHint = (desiredStock: number, minimumPercent: number) => {
    if (desiredStock < 1 || hasUnreachableThreshold(desiredStock, minimumPercent)) {
      return t('categories.noAlert');
    }
    return t('shortages.thresholdHint', {
      count: desiredStock - 1,
      required: bottleAmount(requiredPercent(desiredStock, minimumPercent)),
      minimum: minimumPercent,
    });
  };

  return { bottleAmount, thresholdHint };
}
