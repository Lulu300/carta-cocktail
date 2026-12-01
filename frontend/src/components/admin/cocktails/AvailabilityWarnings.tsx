import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { CocktailAvailability, IngredientAvailability } from '../../../types';
import { cx } from '../../ui/classNames';
import { stockSourcePath } from './availabilityStatus';

type WarningTone = 'warning' | 'danger';

const TONE_CLASSES: Record<WarningTone, string> = {
  warning: 'bg-warning/10 border-warning/20 text-warning',
  danger: 'bg-danger/10 border-danger/20 text-danger',
};

/** One resource of a warning: its name, a link to where it is managed, and what is wrong. */
interface WarningItem {
  key: number | string;
  name: string;
  /** None for an orphan line: its source is gone. */
  path?: string;
  reason?: string;
}

interface WarningBoxProps {
  tone: WarningTone;
  title: string;
  items: WarningItem[];
  /** Lists only the first ones, then "+N more" (cards); all of them when omitted. */
  maxListed?: number;
}

function WarningBox({ tone, title, items, maxListed }: WarningBoxProps) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  const listed = items.slice(0, maxListed);
  const hidden = items.length - listed.length;
  return (
    <div className={cx('mb-2 p-2 border rounded-control text-xs', TONE_CLASSES[tone])}>
      <div className="font-medium mb-1">{title}</div>
      {/* Long names and reasons wrap: a cut reason would hide what to do. */}
      <ul className="space-y-0.5 break-words">
        {listed.map((item) => (
          <li key={item.key}>
            {item.path ? (
              <Link
                to={item.path}
                className="font-medium underline underline-offset-2 hover:no-underline rounded-control"
              >
                {item.name}
              </Link>
            ) : (
              <span className="font-medium">{item.name}</span>
            )}
            {item.reason && <span className="opacity-80"> — {item.reason}</span>}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <div className="opacity-60">{t('cocktails.moreMissing', { count: hidden })}</div>
      )}
    </div>
  );
}

interface AvailabilityWarningsProps {
  availability?: CocktailAvailability;
  loading: boolean;
  /** Lists only the first problems of each kind, as a card has little room. */
  maxListed?: number;
}

/**
 * Low stock, missing ingredients and category lines whose preferred bottles are
 * all empty: each names the resource, says why, and links to where to act.
 */
export default function AvailabilityWarnings({
  availability,
  loading,
  maxListed,
}: AvailabilityWarningsProps) {
  const { t } = useTranslation();
  const localizedName = useLocalizedName();
  if (!availability || loading) return null;

  const missingReason = (line: IngredientAvailability): string | undefined => {
    switch (line.missingReason) {
      case 'noBottle':
        return t('cocktails.missingReason.noBottle');
      case 'emptyBottles':
        return line.emptyBottleNames.length > 0
          ? t('cocktails.missingReason.emptyBottlesOf', {
              count: line.emptyBottleNames.length,
              bottles: line.emptyBottleNames.join(', '),
            })
          : t('cocktails.missingReason.emptyBottle');
      case 'unavailable':
        return t('cocktails.missingReason.unavailable');
      case 'notEnough':
        return t('cocktails.missingReason.notEnough');
      default:
        return undefined;
    }
  };
  const lineItem = (line: IngredientAvailability, reason?: string): WarningItem =>
    line.orphan || line.sourceId === null
      ? { key: line.cocktailIngredientId, name: t('cocktails.unknownSource') }
      : {
          key: line.cocktailIngredientId,
          name: localizedName(line),
          path: stockSourcePath(line.sourceType, line.sourceId),
          reason,
        };

  const lowStock = availability.lowStock.map((resource) => ({
    key: `${resource.sourceType}:${resource.sourceId}`,
    name: localizedName(resource),
    path: stockSourcePath(resource.sourceType, resource.sourceId),
    reason: t('cocktails.lowStockLeft', { count: resource.servings }),
  }));
  const missing = availability.ingredients
    .filter((line) => !line.isAvailable)
    .map((line) => lineItem(line, missingReason(line)));
  const withoutPreferred = availability.ingredients
    .filter((line) => line.preferredAvailable === false)
    .map((line) => lineItem(line));

  return (
    <>
      <WarningBox
        tone="warning"
        title={`⚠️ ${t('cocktails.lowStock')}`}
        items={lowStock}
        maxListed={maxListed}
      />
      <WarningBox
        tone="danger"
        title={`❌ ${t('cocktails.missing')}`}
        items={missing}
        maxListed={maxListed}
      />
      <WarningBox
        tone="warning"
        title={`⚠️ ${t('cocktails.noPreferredAvailable')}`}
        items={withoutPreferred}
        maxListed={maxListed}
      />
    </>
  );
}
