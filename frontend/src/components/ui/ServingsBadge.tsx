import { useTranslation } from 'react-i18next';
import { describeServings } from '../../utils/servings';
import Badge from './Badge';

interface ServingsBadgeProps {
  maxServings: number;
  /** Laid over a photo (see Badge). */
  onMedia?: boolean;
  /** A dot and the text, without a pill (see Badge). */
  bare?: boolean;
}

/** How many servings the stock allows, colored by how many are left. */
export default function ServingsBadge({ maxServings, onMedia, bare }: ServingsBadgeProps) {
  const { t } = useTranslation();
  const { tone, count, unlimited } = describeServings(maxServings);
  return (
    <Badge tone={tone} onMedia={onMedia} bare={bare}>
      {unlimited
        ? t('public.unlimitedServings')
        : t('public.servings', { count, servings: String(count) })}
    </Badge>
  );
}
