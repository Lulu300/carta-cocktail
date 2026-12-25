import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/classNames';
import type { Move, SectionGroup } from './groupBySection';
import type { RowMove } from './MenuItemRow';

interface MenuCompositionProps<T> {
  groups: SectionGroup<T>[];
  getKey: (item: T) => string;
  onMove: (item: T, neighbour: T, move: Move) => void;
  renderItem: (item: T, move: RowMove) => ReactNode;
}

/** The items of a menu under a heading per section; empty sections are left out. */
export default function MenuComposition<T>({
  groups,
  getKey,
  onMove,
  renderItem,
}: MenuCompositionProps<T>) {
  const { t } = useTranslation();

  const moveFor = (items: T[], index: number): RowMove => {
    const goPast = (neighbour: T | undefined, direction: Move['direction']) => () => {
      const item = items[index];
      if (item === undefined || neighbour === undefined) return;
      onMove(item, neighbour, { key: getKey(item), neighbour: getKey(neighbour), direction });
    };
    return {
      onUp: goPast(items[index - 1], 'up'),
      onDown: goPast(items[index + 1], 'down'),
      disableUp: index === 0,
      disableDown: index === items.length - 1,
    };
  };

  return (
    <div className="space-y-6">
      {groups.map(
        (group) =>
          group.items.length > 0 && (
            <section key={group.section?.id ?? 'none'}>
              <h3
                className={cx(
                  'text-sm font-semibold mb-2',
                  group.section ? 'text-fg' : 'text-fg-muted',
                )}
              >
                {group.section?.name ?? t('menus.sections.none')}
              </h3>
              <ul className="space-y-2">
                {group.items.map((item, index) => (
                  <Fragment key={getKey(item)}>
                    {renderItem(item, moveFor(group.items, index))}
                  </Fragment>
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  );
}
