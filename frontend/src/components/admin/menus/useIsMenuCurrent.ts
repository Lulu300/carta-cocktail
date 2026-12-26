import { useCallback, useSyncExternalStore } from 'react';
import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { qk } from '../../../queries/keys';

/**
 * Whether the page shows the menu as the server gave it after the last change: no change waits,
 * and the read that follows it succeeded. Until then a row can miss its id, or a change the
 * server saved without an answer can miss from the page.
 */
export function useIsMenuCurrent(menuId: number): boolean {
  const queryClient = useQueryClient();
  const isChanging = useIsMutating({ mutationKey: qk.menu(menuId) }) > 0;
  const isInvalidated = useSyncExternalStore(
    useCallback((listener) => queryClient.getQueryCache().subscribe(listener), [queryClient]),
    () => queryClient.getQueryState(qk.menu(menuId))?.isInvalidated,
  );
  return !isChanging && isInvalidated === false;
}
