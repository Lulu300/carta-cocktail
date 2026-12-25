import { useQueryClient } from '@tanstack/react-query';
import type { CompositionChange, MenuDetail } from '../../../types';
import { compositionConflicts } from './compositionConflicts';
import type { CompositionGesture } from './compositionGestures';
import { updateMenu, useMenuMutation, type MenuMutation } from './useMenuMutation';

/** The menu with the gesture; as it is when a click before it, refused since, left it nothing to do. */
function withGesture(menu: MenuDetail, gesture: CompositionGesture): MenuDetail {
  return gesture.apply(menu) ?? menu;
}

/**
 * Saves a gesture at once, in the queue of the menu. When the server refuses it because the menu
 * changed elsewhere, the gesture is kept for `MenuConflictAlert`: nothing is sent again by itself.
 */
export function useCompositionGesture(
  menuId: number,
): MenuMutation<CompositionGesture, { composition: CompositionChange }> {
  const queryClient = useQueryClient();
  return useMenuMutation<CompositionGesture, { composition: CompositionChange }>({
    menuId,
    mutationFn: async (gesture, { menu }) => {
      if (!menu) throw new Error(`Menu ${menuId} is not loaded`);
      return gesture.save(withGesture(menu, gesture));
    },
    applyOptimistic: (state, gesture) => updateMenu(state, (menu) => withGesture(menu, gesture)),
    onStale: (gesture, refusedVersion) =>
      compositionConflicts.add(queryClient, menuId, gesture, refusedVersion),
  });
}
