import { useTranslation } from 'react-i18next';
import { describeServings } from '../../utils/servings';
import Badge from './Badge';

interface ServingsBadgeProps {
  maxServings: number;
  /** Laid over a photo (see Badge). */
  onMedia?: boolean;
}

/** How many servings the stock allows, colored by how many are left. */
export default function ServingsBadge({ maxServings, onMedia }: ServingsBadgeProps) {
  const { t } = useTranslation();
  const { tone, count, servings } = describeServings(maxServings);
  return (
    <Badge tone={tone} onMedia={onMedia}>
      {t('public.servings', { count, servings })}
    </Badge>
  );
}
