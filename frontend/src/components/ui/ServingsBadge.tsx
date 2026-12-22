import { useTranslation } from 'react-i18next';
import { describeServings } from '../../utils/servings';
import Badge from './Badge';

interface ServingsBadgeProps {
  maxServings: number;
  /** `unlimitedServings` of the availability, undefined in a response from before that field. */
  unlimited: boolean | undefined;
  /** Laid over a photo (see Badge). */
  onMedia?: boolean;
  /** A dot and the text, without a pill (see Badge). */
  bare?: boolean;
}

/** How many servings the stock allows, colored by how many are left. */
export default function ServingsBadge({
  maxServings,
  unlimited,
  onMedia,
  bare,
}: ServingsBadgeProps) {
  const { t } = useTranslation();
  const servings = describeServings(maxServings, unlimited);
  return (
    <Badge tone={servings.tone} onMedia={onMedia} bare={bare}>
      {servings.unlimited
        ? t('public.unlimitedServings')
        : t('public.servings', { count: servings.count, servings: String(servings.count) })}
    </Badge>
  );
}
