import { useCallback, useId, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import type { MenuDetail } from '../../../types';
import { listNames } from '../../../queries/deletionImpact';
import Alert from '../../ui/Alert';
import Button from '../../ui/Button';
import { compositionConflicts } from './compositionConflicts';
import type { CompositionGesture } from './compositionGestures';
import { useCompositionGesture } from './useCompositionGesture';

/** The gestures still to make on this menu, each one after the others, and the ones without effect. */
function splitGestures(menu: MenuDetail, gestures: readonly CompositionGesture[]) {
  const applicable: CompositionGesture[] = [];
  const obsolete: CompositionGesture[] = [];
  let current = menu;
  for (const gesture of gestures) {
    const changed = gesture.apply(current);
    (changed ? applicable : obsolete).push(gesture);
    current = changed ?? current;
  }
  return { applicable, obsolete };
}

interface MenuConflictAlertProps {
  menu: MenuDetail;
  /** Called when the admin answered: the buttons are gone, the focus must go somewhere. */
  onAnswered: () => void;
}

/**
 * Tells that the menu changed elsewhere (task C-76), names the gestures the server refused, and
 * offers to make them again on the state now shown. It stays in view until the admin chooses.
 */
export default function MenuConflictAlert({ menu, onAnswered }: MenuConflictAlertProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const queryClient = useQueryClient();
  const save = useCompositionGesture(menu.id);
  const conflict = useSyncExternalStore(
    useCallback(
      (listener) => compositionConflicts.subscribe(queryClient, menu.id, listener),
      [queryClient, menu.id],
    ),
    () => compositionConflicts.get(queryClient, menu.id),
  );
  if (!conflict) return null;

  const { gestures, refusedVersion } = conflict;
  const isCurrent = menu.compositionVersion !== refusedVersion;
  const { applicable, obsolete } = splitGestures(menu, gestures);
  const nameAll = (named: readonly CompositionGesture[]) =>
    listNames(
      t,
      named.map(({ label }) => t(label.key, label.values)),
    );

  const answer = (replayed: CompositionGesture[]) => {
    compositionConflicts.clear(queryClient, menu.id);
    // Queued like new clicks: one refused again comes back here, after the ones still refused
    for (const gesture of replayed) save.mutate(gesture);
    onAnswered();
  };

  return (
    // Opaque and above the list: the last click may be far from the top of the page
    <div className="sticky bottom-4 z-10 mt-6 rounded-control bg-surface shadow-lg">
      <Alert tone="warning" size="md" role="group" aria-labelledby={titleId}>
        <p id={titleId} role="alert" className="font-semibold">
          {t('menus.conflict.title')}
        </p>
        <p>{t('menus.conflict.refused', { count: gestures.length, actions: nameAll(gestures) })}</p>
        <p>{t(isCurrent ? 'menus.conflict.current' : 'menus.conflict.outdated')}</p>
        {isCurrent && obsolete.length > 0 && (
          <p>{t('menus.conflict.obsolete', { actions: nameAll(obsolete) })}</p>
        )}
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
