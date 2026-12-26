import type { QueryClient } from '@tanstack/react-query';
import type { CompositionGesture } from './compositionGestures';

export interface KeptGesture {
  gesture: CompositionGesture;
  /** The server did not answer whether it saved it: only the menu read since tells. */
  isUnconfirmed: boolean;
}

/** The gestures not saved because the menu changed elsewhere, in click order. A new array each time. */
export type CompositionConflict = readonly KeptGesture[];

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

function write(queryClient: QueryClient, menuId: number, conflict: CompositionConflict) {
  const { conflicts, listeners } = storeOf(queryClient);
  if (conflict.length > 0) conflicts.set(menuId, conflict);
  else conflicts.delete(menuId);
  listeners.get(menuId)?.forEach((listener) => listener());
}

/** Conflicts of the menus, by menu id. Every method takes the query client whose cache shows them. */
export const compositionConflicts = {
  get: (queryClient: QueryClient, menuId: number): CompositionConflict | undefined =>
    storeOf(queryClient).conflicts.get(menuId),

  /**
   * Keeps a gesture after the earlier ones, in the place of the one it goes back on: hiding then
   * showing the same cocktail is one choice. False when no page shows this conflict now.
   */
  add(queryClient: QueryClient, menuId: number, kept: KeptGesture): boolean {
    compositionConflicts.supersede(queryClient, menuId, kept.gesture.subject);
    const { conflicts, listeners } = storeOf(queryClient);
    write(queryClient, menuId, [...(conflicts.get(menuId) ?? []), kept]);
    return (listeners.get(menuId)?.size ?? 0) > 0;
  },

  /** Forgets the gesture kept on this subject: a newer click decides on it, or was just saved. */
  supersede(queryClient: QueryClient, menuId: number, subject: string) {
    const conflict = compositionConflicts.get(queryClient, menuId);
    if (!conflict?.some(({ gesture }) => gesture.subject === subject)) return;
    const others = conflict.filter(({ gesture }) => gesture.subject !== subject);
    write(queryClient, menuId, others);
  },

  clear: (queryClient: QueryClient, menuId: number) => write(queryClient, menuId, []),

  subscribe(queryClient: QueryClient, menuId: number, listener: () => void): () => void {
    const { listeners } = storeOf(queryClient);
    const menuListeners = listeners.get(menuId) ?? new Set();
    listeners.set(menuId, menuListeners.add(listener));
    return () => {
      menuListeners.delete(listener);
    };
  },
};
