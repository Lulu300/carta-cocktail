import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import { useCategoryTypeName } from '../../../hooks/useCategoryTypeName';
import type { Shortage, ShortageBottle } from '../../../types';
import { getBadgeClasses } from '../../../utils/colors';
import Badge from '../../ui/Badge';
import { cx } from '../../ui/classNames';
import { RemainingBar } from '../bottles/BottleRow';
import { bottleEditPath, newBottlePath } from '../bottles/bottleLinks';

/**
 * The stock missing, in bottles, rounded up to a tenth: a deficit of 1% still asks for
 * something to buy, never "0 bottle".
 */
function missingBottles(deficitPercent: number): number {
  return Math.ceil(deficitPercent / 10) / 10;
}

function ShortageBottleItem({ bottle }: { bottle: ShortageBottle }) {
  const { t } = useTranslation();
  const isEmpty = bottle.remainingPercent === 0;
  const details = [
    t('units.ml', { value: bottle.capacityMl }),
    bottle.openedAt ? t('bottles.opened') : t('bottles.unopened'),
    bottle.location,
  ].filter(Boolean);

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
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

function StockRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-fg-muted">{label}</dt>
      <dd className={cx('font-semibold tabular-nums', strong ? 'text-danger' : 'text-fg')}>
        {value}
      </dd>
    </div>
  );
}

/** A category short of stock: what is missing, in words and in figures, and its bottles. */
export default function ShortageCard({ shortage }: { shortage: Shortage }) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const { categoryTypeLabel } = useCategoryTypeName();
  const titleId = useId();
  const { category, totalPercent, requiredPercent, totalUsable, bottles } = shortage;
  const deficit = requiredPercent - totalPercent;
  const fillPercent =
    requiredPercent > 0 ? Math.min(100, (totalPercent / requiredPercent) * 100) : 100;

  return (
    <article
      aria-labelledby={titleId}
      className="bg-surface border border-line rounded-card shadow-card p-6 flex flex-col gap-4"
    >
      <header className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="font-serif text-card font-semibold text-fg">
          {localize(category)}
        </h2>
        <span
          className={`shrink-0 px-2 py-1 rounded-full text-xs font-medium ${getBadgeClasses(category.categoryType?.color)}`}
        >
          {categoryTypeLabel(category.type, category.categoryType)}
        </span>
      </header>

      <div className="space-y-2">
        <p className="text-body text-fg-soft">
          {t('shortages.summary', {
            count: missingBottles(deficit),
            desired: t('shortages.bottleCount', { count: category.desiredStock }),
          })}
        </p>
        <p className="text-small text-fg-muted">
          {t('shortages.thresholdHint', {
            count: category.desiredStock - 1,
            required: requiredPercent,
            minimum: category.minimumPercent,
          })}
        </p>
      </div>

      {/* Stock left against stock needed: the figures below give both. */}
      <div aria-hidden="true" className="w-full h-2 bg-line-strong rounded-full overflow-hidden">
        <div
          className="h-full bg-danger rounded-full transition-all motion-reduce:transition-none"
          style={{ width: `${fillPercent}%` }}
        />
      </div>
      <dl className="space-y-2 text-sm">
        <StockRow label={t('shortages.currentStock')} value={`${totalPercent}%`} />
        <StockRow label={t('shortages.required')} value={`${requiredPercent}%`} />
        <StockRow label={t('shortages.deficit')} value={`-${deficit}%`} strong />
        <StockRow label={t('shortages.totalUsable')} value={String(totalUsable)} />
        <StockRow label={t('shortages.desired')} value={String(category.desiredStock)} />
        <StockRow label={t('shortages.threshold')} value={`${category.minimumPercent}%`} />
      </dl>

      <section aria-labelledby={`${titleId}-bottles`} className="border-t border-line pt-4">
        <h3 id={`${titleId}-bottles`} className="eyebrow">
          {t('shortages.bottlesTitle', { total: bottles.length })}
        </h3>
        <ShortageBottleList bottles={bottles} />
        <Link
          to={newBottlePath(category.id)}
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-fg underline-offset-4 hover:underline"
        >
          <span aria-hidden="true">+</span>
          {t('shortages.addBottle')}
        </Link>
      </section>
    </article>
  );
}
