import { useTranslation } from 'react-i18next';
import type { CocktailAvailability } from '../../../types';
import Badge from '../../ui/Badge';
import ServingsBadge from '../../ui/ServingsBadge';
import { availabilityStatus } from './availabilityStatus';

interface AvailabilityBadgeProps {
  availability?: CocktailAvailability;
  /** True while the availability is (re)loading: the previous value may be outdated. */
  loading: boolean;
  /** Laid over the cocktail's photo (see Badge). */
  onMedia?: boolean;
}

/**
 * What guests get of the cocktail: the servings the stock allows, or why there
 * are none. A cocktail switched off or without a recipe is neutral: nothing is
 * missing from the stock.
 */
export default function AvailabilityBadge({
  availability,
  loading,
  onMedia,
}: AvailabilityBadgeProps) {
  const { t } = useTranslation();
  if (!availability || loading) return <Badge onMedia={onMedia}>...</Badge>;
  switch (availabilityStatus(availability)) {
    case 'emptyRecipe':
      return <Badge onMedia={onMedia}>{t('cocktails.availability.emptyRecipe')}</Badge>;
    case 'withdrawn':
      return <Badge onMedia={onMedia}>{t('cocktails.availability.withdrawn')}</Badge>;
    case 'unavailable':
      return (
        <Badge tone="danger" onMedia={onMedia}>
          {t('cocktails.unavailable')}
        </Badge>
      );
    default:
      return (
        <ServingsBadge
          maxServings={availability.maxServings}
          unlimited={availability.unlimitedServings}
          onMedia={onMedia}
        />
      );
  }
}
