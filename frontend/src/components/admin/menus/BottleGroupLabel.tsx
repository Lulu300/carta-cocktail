import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { Bottle } from '../../../types';
import Badge from '../../ui/Badge';
import { cx } from '../../ui/classNames';

/** Under this level a bottle will soon leave the menu: its level is colored. */
const LOW_LEVEL_PERCENT = 25;

interface BottleGroupLabelProps {
  /** The first bottle of the group, for its name and category. */
  bottle: Bottle;
  /** What is left in each bottle of the group, in percent. */
  levels: number[];
  isEmpty: boolean;
}

/** Name, count, stock level ("empty" badge once nothing is left) and category of a group of identical bottles. */
export default function BottleGroupLabel({ bottle, levels, isEmpty }: BottleGroupLabelProps) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const count = levels.length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{bottle.name}</span>
        {count > 1 && <Badge>{t('menus.bottles.count', { count })}</Badge>}
        {isEmpty && <Badge tone="warning">{t('menus.bottles.empty')}</Badge>}
      </div>
      {!isEmpty && <BottleLevels levels={levels} />}
      {bottle.category && <div className="text-xs text-fg-muted">{localize(bottle.category)}</div>}
    </>
  );
}

/** "Level: 100% · 8%", a level under 25% in the warning color. */
function BottleLevels({ levels }: { levels: number[] }) {
  const { t } = useTranslation();
  return (
    <div className="text-xs text-fg-muted tabular-nums">
      {`${t('menus.bottles.level')} `}
      {levels.map((level, index) => (
        <Fragment key={index}>
          {index > 0 && ' · '}
          <span className={cx(level < LOW_LEVEL_PERCENT && 'font-medium text-warning')}>
            {`${level}%`}
          </span>
        </Fragment>
      ))}
    </div>
  );
}
