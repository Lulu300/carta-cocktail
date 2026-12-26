import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import type { CompositionChange, MenuDetail } from '../../../types';
import { describeMutationError } from '../../../queries/deletionImpact';
import { compositionConflicts } from './compositionConflicts';
import type { CompositionGesture } from './compositionGestures';
import { isConfirmedRefusal, isStaleComposition } from './compositionVersion';
import { updateMenu, useMenuMutation } from './useMenuMutation';

/** The gestures one answer to a conflict makes again: the first one not saved stops the others. */
interface Replay {
  isStopped: boolean;
}

interface Attempt {
  gesture: CompositionGesture;
  /** Undefined for a click in the editor. */
  replay?: Replay;
}

class NotSentError extends Error {}

/** The menu with the gesture; as it is when a click before it, refused since, left it nothing to do. */
function withGesture(menu: MenuDetail, gesture: CompositionGesture): MenuDetail {
  const changed = gesture.apply(menu);
  return typeof changed === 'string' ? menu : changed;
}

interface CompositionGestures {
  /** Saves a click at once, in the queue of the menu. */
  save: (gesture: CompositionGesture) => void;
  /** Makes kept gestures again, in order, each one on the state the server confirmed before it. */
  replay: (gestures: CompositionGesture[]) => void;
}

/**
 * The gestures of one menu. The ones refused because the menu changed elsewhere are kept for
 * `MenuConflictAlert`, and so is a gesture made again until the server saved it, whatever the
 * failure. Nothing is sent again by itself.
 */
export function useCompositionGesture(menuId: number): CompositionGestures {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { mutate } = useMenuMutation<Attempt, { composition?: CompositionChange }>({
    menuId,
    mutationFn: async ({ gesture, replay }, { menu }) => {
      if (replay?.isStopped) throw new NotSentError();
      if (!menu) throw new Error(`Menu ${menuId} is not loaded`);
      const answer = await gesture.save(withGesture(menu, gesture));
      // Kept after the click that decided again: a replay sent before it stopped in the meantime.
      // Requests leave in click order, so what is kept on this subject by now is older.
      compositionConflicts.supersede(queryClient, menuId, gesture.subject);
      return answer;
    },
    applyOptimistic: (state, { gesture }) =>
      updateMenu(state, (menu) => withGesture(menu, gesture)),
    onFailure: (error, { gesture, replay }, { menu }) => {
      const isStale = isStaleComposition(error);
      if (!menu || !(isStale || replay)) return describeMutationError(error, t);
      if (replay) replay.isStopped = true;

      const isNotSent = error instanceof NotSentError;
      const isUnconfirmed = !isNotSent && !isConfirmedRefusal(error);
      const kept = { gesture, isUnconfirmed };
      if (!compositionConflicts.add(queryClient, menuId, kept)) {
        // The admin left: the page now open may be the one of another menu
        const { key, values } = gesture.label(menu);
        const names = { menu: menu.name, action: t(key, values) };
        return new Error(
          isUnconfirmed
            ? t('menus.conflict.leftUnconfirmed', names)
            : t('menus.conflict.leftRefused', names),
        );
      }
      return isStale || isNotSent ? undefined : describeMutationError(error, t);
    },
  });

  return {
    save: (gesture) => {
      compositionConflicts.supersede(queryClient, menuId, gesture.subject);
      mutate({ gesture });
    },
    replay: (gestures) => {
      const replay: Replay = { isStopped: false };
      for (const gesture of gestures) mutate({ gesture, replay });
    },
  };
}
