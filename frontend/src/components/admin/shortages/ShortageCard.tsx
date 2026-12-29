import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import { useCategoryTypeName } from '../../../hooks/useCategoryTypeName';
import type { Shortage, ShortageBottle, ShortageCocktail } from '../../../types';
import { getBadgeClasses } from '../../../utils/colors';
import Badge from '../../ui/Badge';
import { RemainingBar } from '../bottles/BottleRow';
import { bottleEditPath, bottlesInCategoryPath, newBottlePath } from '../bottles/bottleLinks';
import { missingBottles } from './missingBottles';
import { useStockWording } from './useStockWording';

const LINK_CLASSES =
  'inline-flex min-h-11 print:min-h-0 items-center gap-1.5 text-small font-medium text-fg underline-offset-4 hover:underline';
const SECTION_HEADING_CLASSES = 'eyebrow print:break-inside-avoid print:break-after-avoid';

function ShortageBottleItem({ bottle }: { bottle: ShortageBottle }) {
  const { t } = useTranslation();
  const isEmpty = bottle.remainingPercent === 0;
  const details = [
    t('units.ml', { value: bottle.capacityMl }),
    bottle.openedAt ? t('bottles.opened') : t('bottles.unopened'),
    bottle.location,
  ].filter(Boolean);

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 print:break-inside-avoid">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={bottleEditPath(bottle.id)}
            className="font-medium text-fg underline-offset-4 hover:underline"
          >
            {bottle.name}
          </Link>
          {isEmpty && <Badge tone="danger">{t('shortages.emptyBottle')}</Badge>}
        </div>
        <p className="text-meta text-fg-muted">{details.join(' · ')}</p>
      </div>
      <RemainingBar percent={bottle.remainingPercent} label={`${bottle.remainingPercent}%`} />
    </li>
  );
}

function ShortageBottleList({ bottles }: { bottles: ShortageBottle[] }) {
  const { t } = useTranslation();
  if (bottles.length === 0) {
    return <p className="text-small text-fg-soft py-2.5">{t('shortages.noBottles')}</p>;
  }
  return (
    <ul className="divide-y divide-line">
      {bottles.map((bottle) => (
        <ShortageBottleItem key={bottle.id} bottle={bottle} />
      ))}
    </ul>
  );
}

/** The cocktails the shortage touches: the unavailable ones already cannot be made. */
function ShortageCocktailList({ cocktails }: { cocktails: ShortageCocktail[] }) {
  const { t } = useTranslation();
  if (cocktails.length === 0) {
    return <p className="text-small text-fg-soft py-2.5">{t('shortages.noCocktails')}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 py-2.5">
      {cocktails.map((cocktail) => (
        <li key={cocktail.id} className="flex items-center gap-2 print:break-inside-avoid">
          <Link
            to={`/admin/cocktails/${cocktail.id}`}
            className="font-medium text-fg underline-offset-4 hover:underline"
          >
            {cocktail.name}
          </Link>
          {!cocktail.isAvailable && (
            <Badge tone="danger" bare>
              {t('cocktails.unavailable')}
            </Badge>
          )}
        </li>
      ))}
    </ul>
  );
}

function StockRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="font-semibold tabular-nums text-fg">{value}</dd>
    </div>
  );
}

/** A category short of stock: what to buy, when the alert goes off, and its bottles. */
export default function ShortageCard({ shortage }: { shortage: Shortage }) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const { categoryTypeLabel } = useCategoryTypeName();
  const { bottleAmount, thresholdHint } = useStockWording();
  const titleId = useId();
  const { category, totalPercent, requiredPercent, totalUsable, bottles, cocktails } = shortage;
  const fillPercent =
    requiredPercent > 0 ? Math.min(100, (totalPercent / requiredPercent) * 100) : 100;

  return (
    <article
      aria-labelledby={titleId}
      className="bg-surface border border-line rounded-card shadow-card p-6 print:pb-2 flex flex-col gap-4 print:gap-2"
    >
      {/* The print stylesheet hides headers along with the app navigation. */}
      <div className="flex items-start justify-between gap-3">
        {/* Reverse the card colors so the ink stays dark even when backgrounds are omitted. */}
        <h2
          id={titleId}
          className="min-w-0 break-words font-serif text-card font-semibold text-fg print:bg-fg print:text-surface print:px-1"
        >
          {localize(category)}
        </h2>
        <span
          className={`shrink-0 max-w-1/2 break-words text-right px-2 py-1 rounded-card text-xs font-medium ${getBadgeClasses(category.categoryType?.color)}`}
        >
          {categoryTypeLabel(category.type, category.categoryType)}
        </span>
      </div>

      <div className="space-y-2">
        <p className="text-body text-fg-soft">
          {t('shortages.summary', {
            count: missingBottles(category.desiredStock, totalPercent),
            desired: category.desiredStock,
          })}
        </p>
        <p className="text-small text-fg-muted">
          {thresholdHint(category.desiredStock, category.minimumPercent)}
        </p>
      </div>

      {/* Named because a nearly full bar may still be far from the desired stock of the summary. */}
      <div className="space-y-1">
        <p className="text-meta text-fg-muted">{t('shortages.barCaption')}</p>
        <div aria-hidden="true" className="w-full h-2 bg-line-strong rounded-full overflow-hidden">
          <div
            className="h-full bg-danger rounded-full transition-all motion-reduce:transition-none"
            style={{ width: `${fillPercent}%` }}
          />
        </div>
      </div>
      <dl className="space-y-2 text-sm">
        <StockRow label={t('shortages.currentStock')} value={bottleAmount(totalPercent)} />
        <StockRow label={t('shortages.alertThreshold')} value={bottleAmount(requiredPercent)} />
        <StockRow label={t('shortages.totalUsable')} value={String(totalUsable)} />
        <StockRow label={t('categories.desiredStock')} value={String(category.desiredStock)} />
        <StockRow label={t('shortages.threshold')} value={`${category.minimumPercent}%`} />
      </dl>

      {/* Not regions: cards with the same totals, or the same translated name, would give
          landmarks the same name. The headings are enough to reach each part. */}
      <div className="border-t border-line pt-4">
        <h3 className={SECTION_HEADING_CLASSES}>
          {t('shortages.bottlesTitle', { total: bottles.length })}
        </h3>
        <ShortageBottleList bottles={bottles} />
        <div className="mt-1 flex flex-wrap gap-x-6">
          <Link to={newBottlePath(category.id)} className={LINK_CLASSES}>
            <span aria-hidden="true">+</span>
            {t('shortages.addBottle')}
          </Link>
          <Link to={bottlesInCategoryPath(category.id)} className={LINK_CLASSES}>
            {t('shortages.viewBottles')}
          </Link>
        </div>
      </div>

      <div className="border-t border-line pt-4">
        <h3 className={SECTION_HEADING_CLASSES}>
          {t('shortages.cocktailsTitle', { total: cocktails.length })}
        </h3>
        <ShortageCocktailList cocktails={cocktails} />
      </div>
    </article>
  );
}
