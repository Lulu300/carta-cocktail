import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { UNSAFE_NavigationContext as NavigationContext, useLocation } from 'react-router-dom';
import { pageHistory } from './pageHistory';

type Action = () => void;

function createGuard(show: (open: boolean) => void) {
  let drafts = 0;
  let pending: Action | undefined;
  let leaving = false;
  let restoreEntry: Action | undefined;
  let afterRestore: Action | undefined;
  let replay: number | undefined;
  let preserving = false;
  let ended = false;

  function warnOnExit(event: BeforeUnloadEvent) {
    event.preventDefault();
    // Older browsers also need returnValue. The browser chooses the message.
    event.returnValue = true;
    // Back twice can interrupt a pending inverse traversal with a native
    // prompt. Retry if the browser keeps this document.
    restoreEntry?.();
  }

  function register() {
    drafts++;
    if (!ended) window.addEventListener('beforeunload', warnOnExit);
    pageHistory.dirty = true;
    return () => {
      drafts--;
      if (!drafts) {
        window.removeEventListener('beforeunload', warnOnExit);
        pageHistory.dirty = false;
      }
    };
  }

  function request(action: Action) {
    if (leaving) return;
    if (preserving || ended) return action();
    if (pending) return;
    if (!drafts) return action();
    pending = action;
    show(true);
  }

  function answer(leave: boolean) {
    const action = pending;
    pending = undefined;
    show(false);
    if (!leave || !action) return;
    leaving = true;
    if (restoreEntry) afterRestore = action;
    else action();
  }

  // BrowserRouter has no useBlocker. Its entries carry idx, and popstate arrives
  // *after* traversal. Hide the attempted traversal and its inverse from the
  // router, then replay only the first requested delta if the admin accepts.
  function watchHistory() {
    leaving = false;
    const origin = window.history.state?.idx;
    let timer: number | undefined;

    function restore() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const index = window.history.state?.idx;
        if (Number.isInteger(index) && index !== origin) window.history.go(origin - index);
      }, 0);
    }

    function pop(event: PopStateEvent) {
      const index = event.state?.idx;
      if (ended || !Number.isInteger(index) || !Number.isInteger(origin)) return;
      if (replay === index) {
        replay = undefined;
        return;
      }
      if (!drafts && !pending && !restoreEntry) return;
      event.stopImmediatePropagation();
      window.clearTimeout(timer);
      if (index === origin) {
        restoreEntry = undefined;
        const resume = afterRestore;
        afterRestore = undefined;
        resume?.();
        return;
      }
      restoreEntry = restore;
      // Coalesce rapid traversals. Another Back may already be queued and
      // cancel a history.go issued synchronously inside popstate.
      restore();
      request(() => {
        replay = index;
        window.history.go(index - origin);
      });
    }
    pageHistory.onPop = pop;
    return () => {
      window.clearTimeout(timer);
      restoreEntry = undefined;
      delete pageHistory.onPop;
    };
  }

  return {
    hasDrafts: () => drafts > 0 || !!pending || leaving,
    register,
    request,
    answer,
    watchHistory,
    // Creation can become editing without leaving the same keyed recipe form.
    preserveDraft(action: Action) {
      preserving = true;
      try {
        action();
      } finally {
        preserving = false;
      }
    },
    reload() {
      request(() => {
        window.removeEventListener('beforeunload', warnOnExit);
        window.location.reload();
      });
    },
    endSession() {
      ended = true;
      if (pending) answer(false);
      window.removeEventListener('beforeunload', warnOnExit);
    },
  };
}

export const UnsavedChangesContext = createContext<ReturnType<typeof createGuard> | null>(null);

/** Register only a dirty flag. Field values, especially passwords, stay with their form. */
export function useUnsavedChanges(dirty: boolean) {
  const guard = useContext(UnsavedChangesContext);
  useLayoutEffect(() => {
    if (dirty) return guard?.register();
  }, [dirty, guard]);
  return guard;
}

/** Scope the navigation adapter to the authenticated layout, leaving BrowserRouter intact. */
export function useAdminNavigation() {
  // A native close event from a dismissed dialog can arrive after reopening.
  const [question, setQuestion] = useState({ open: false, id: 0 });
  const [guard] = useState(() =>
    createGuard((open) => {
      setQuestion(({ id }) => ({ open, id: open ? id + 1 : id }));
    }),
  );
  const { key } = useLocation();
  const context = useContext(NavigationContext);
  useLayoutEffect(() => guard.watchHistory(), [guard, key]);
  const navigation = useMemo(() => {
    const { navigator } = context;
    return {
      ...context,
      navigator: {
        ...navigator,
        push: (...args: Parameters<typeof navigator.push>) =>
          guard.request(() => navigator.push(...args)),
        replace: (...args: Parameters<typeof navigator.replace>) =>
          guard.request(() => navigator.replace(...args)),
      },
    };
  }, [context, guard]);
  return { guard, navigation, question };
}
