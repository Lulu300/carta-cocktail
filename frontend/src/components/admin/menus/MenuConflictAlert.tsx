import { useCallback, useId, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import type { MenuDetail } from '../../../types';
import Alert from '../../ui/Alert';
import Button from '../../ui/Button';
import { compositionConflicts, type CompositionConflict } from './compositionConflicts';
import type { CompositionGesture } from './compositionGestures';
import type { NothingToDo } from './groupBySection';
import { useCompositionGesture } from './useCompositionGesture';
import { useIsMenuCurrent } from './useIsMenuCurrent';

/** What each gesture would do on this menu, each one made after the others. */
function sortGestures(menu: MenuDetail, conflict: CompositionConflict) {
  const sorted: Record<'applicable' | NothingToDo, CompositionGesture[]> = {
    applicable: [],
    done: [],
    impossible: [],
  };
  let current = menu;
  for (const { gesture } of conflict) {
    const changed = gesture.apply(current);
    if (typeof changed === 'string') {
      sorted[changed].push(gesture);
    } else {
      sorted.applicable.push(gesture);
      current = changed;
    }
  }
  return sorted;
}

interface MenuConflictAlertProps {
  menu: MenuDetail;
  /** Called when the admin answered: the buttons are gone, the focus must go somewhere. */
  onAnswered: () => void;
}

/**
 * Tells that the menu changed elsewhere (task C-76), names the gestures not saved, and offers to
 * make them again on the state now shown. It stays in view until the admin chooses.
 */
export default function MenuConflictAlert({ menu, onAnswered }: MenuConflictAlertProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const queryClient = useQueryClient();
  const { replay } = useCompositionGesture(menu.id);
  const isCurrent = useIsMenuCurrent(menu.id);
  const conflict = useSyncExternalStore(
    useCallback(
      (listener) => compositionConflicts.subscribe(queryClient, menu.id, listener),
      [queryClient, menu.id],
    ),
    () => compositionConflicts.get(queryClient, menu.id),
  );
  if (!conflict) return null;

  const { applicable, done, impossible } = sortGestures(menu, conflict);
  const gesturesWhere = (isUnconfirmed: boolean) =>
    conflict.filter((kept) => kept.isUnconfirmed === isUnconfirmed).map(({ gesture }) => gesture);
  /** A line naming every one of the gestures: the admin agrees to all of them at once. */
  const line = (key: string, gestures: CompositionGesture[]) => {
    if (gestures.length === 0) return null;
    const names = gestures.map((gesture) => gesture.label(menu));
    const actions = names.map((label) => t(label.key, label.values)).join(', ');
    return <p>{t(key, { count: gestures.length, actions })}</p>;
  };

  const answer = (gestures: CompositionGesture[]) => {
    // Each answer is about the gestures it names: a second click finds them already answered
    if (compositionConflicts.get(queryClient, menu.id) !== conflict) return;
    compositionConflicts.clear(queryClient, menu.id);
    replay(gestures);
    onAnswered();
  };

  return (
    // Opaque and above the list: the last click may be far from the top of the page
    <div className="sticky bottom-4 z-10 mt-6 max-h-[60vh] overflow-y-auto rounded-control bg-surface shadow-lg">
      <Alert tone="warning" size="md" role="group" aria-labelledby={titleId}>
        <p id={titleId} role="alert" className="font-semibold">
          {t('menus.conflict.title')}
        </p>
        {/* Read again as a whole when it changes: a gesture more, or the current state now shown */}
        <div aria-live="polite" aria-atomic="true" className="space-y-1">
          {line('menus.conflict.refused', gesturesWhere(false))}
          {line('menus.conflict.unconfirmed', gesturesWhere(true))}
          <p>{t(isCurrent ? 'menus.conflict.current' : 'menus.conflict.outdated')}</p>
          {isCurrent && line('menus.conflict.done', done)}
          {isCurrent && line('menus.conflict.impossible', impossible)}
        </div>
        <div className="flex flex-wrap gap-2">
          {applicable.length > 0 && (
            <Button size="sm" disabled={!isCurrent} onClick={() => answer(applicable)}>
              {t('menus.conflict.apply', { count: applicable.length })}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => answer([])}>
            {t('menus.conflict.keep')}
          </Button>
        </div>
      </Alert>
    </div>
  );
}
