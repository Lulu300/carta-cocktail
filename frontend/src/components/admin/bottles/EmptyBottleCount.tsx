import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/classNames';

/**
 * "(2 empty)", next to a count of the bottles not empty: an empty bottle stays listed until
 * the admin deletes it, but it is no stock. Nothing for 0.
 */
export default function EmptyBottleCount({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  const { t } = useTranslation();
  if (count === 0) return null;
  return (
    <span className={cx('text-fg-muted font-normal', className)}>
      {t('bottles.emptyCount', { count })}
    </span>
  );
}
