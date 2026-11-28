import { useTranslation } from 'react-i18next';
import type { CocktailAvailability } from '../../../types';
import Badge from '../../ui/Badge';
import ServingsBadge from '../../ui/ServingsBadge';

interface AvailabilityBadgeProps {
  availability?: CocktailAvailability;
  /** True while the availability is (re)loading: the previous value may be outdated. */
  loading: boolean;
  /** Laid over the cocktail's photo (see Badge). */
  onMedia?: boolean;
}

/** How many servings the stock allows, or that the cocktail cannot be made. */
export default function AvailabilityBadge({
  availability,
  loading,
  onMedia,
}: AvailabilityBadgeProps) {
  const { t } = useTranslation();
  if (!availability || loading) return <Badge onMedia={onMedia}>...</Badge>;
  if (!availability.isAvailable) {
    return (
      <Badge tone="danger" onMedia={onMedia}>
        {t('cocktails.unavailable')}
      </Badge>
    );
  }
  return <ServingsBadge maxServings={availability.maxServings} onMedia={onMedia} />;
}
