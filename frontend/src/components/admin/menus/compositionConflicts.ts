import type { QueryClient } from '@tanstack/react-query';
import type { CompositionGesture } from './compositionGestures';

/** The gestures the server refused because the menu changed elsewhere, in click order. */
export interface CompositionConflict {
  gestures: readonly CompositionGesture[];
  /** The outdated version they were sent with: the page is up to date once it shows another one. */
  refusedVersion: string;
}

interface MenuConflicts {
  conflicts: Map<number, CompositionConflict>;
  listeners: Map<number, Set<() => void>>;
}

// Outside React, like the queue of changes: a refusal can arrive after its page was left.
const stores = new WeakMap<QueryClient, MenuConflicts>();

function storeOf(queryClient: QueryClient): MenuConflicts {
  let store = stores.get(queryClient);
  if (!store) {
    store = { conflicts: new Map(), listeners: new Map() };
    stores.set(queryClient, store);
  }
  return store;
}

function notify(store: MenuConflicts, menuId: number) {
  store.listeners.get(menuId)?.forEach((listener) => listener());
}

/** Conflicts of the menus, by menu id. Every method takes the query client whose cache shows them. */
export const compositionConflicts = {
  get: (queryClient: QueryClient, menuId: number): CompositionConflict | undefined =>
    storeOf(queryClient).conflicts.get(menuId),

  /** Keeps a refused gesture after the earlier ones. False when no page shows this conflict now. */
  add(
    queryClient: QueryClient,
    menuId: number,
    gesture: CompositionGesture,
    refusedVersion: string,
  ): boolean {
    const store = storeOf(queryClient);
    const gestures = [...(store.conflicts.get(menuId)?.gestures ?? []), gesture];
    store.conflicts.set(menuId, { gestures, refusedVersion });
    notify(store, menuId);
    return (store.listeners.get(menuId)?.size ?? 0) > 0;
  },

  clear(queryClient: QueryClient, menuId: number) {
    const store = storeOf(queryClient);
    store.conflicts.delete(menuId);
    notify(store, menuId);
  },

  subscribe(queryClient: QueryClient, menuId: number, listener: () => void): () => void {
    const { listeners } = storeOf(queryClient);
    const menuListeners = listeners.get(menuId) ?? new Set();
    listeners.set(menuId, menuListeners.add(listener));
    return () => {
      menuListeners.delete(listener);
    };
  },
};
